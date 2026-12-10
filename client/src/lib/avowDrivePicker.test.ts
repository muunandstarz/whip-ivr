// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AVOW_DRIVE_MAX_BYTES,
  chooseDriveFile,
  disconnectDrive,
  downloadDriveFile,
  getDrivePickerToken,
  getDriveReadiness,
  loadDrivePicker,
  pickedDriveFileId,
  validatedDriveAuthorizationUrl,
  type DrivePickerApi,
} from "./avowDrivePicker";
import { AVOW_DRIVE_FILE_MIMES } from "@shared/avowWorkspaceDrive";

const token = {
  accessToken: "synthetic-private-token",
  apiKey: "synthetic_key",
  appId: "123456",
  expiresAt: Date.now() + 600000,
};
const constants = {
  DocsViewMode: { LIST: "list" },
  ViewId: { DOCS: "docs" },
  Action: { PICKED: "picked", CANCEL: "cancel" },
  Response: { ACTION: "action", DOCUMENTS: "docs" },
  Document: { ID: "id", NAME: "name" },
};
function fetchJSON(body: unknown, status = 200) {
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      })
    );
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
function binary(
  mime = "application/pdf",
  name = "Review.pdf",
  bytes = new Uint8Array([37, 80, 68, 70]),
  extra: Record<string, string> = {}
) {
  return new Response(bytes, {
    headers: {
      "Content-Type": mime,
      "X-Avow-Filename": encodeURIComponent(name),
      ...extra,
    },
  });
}
function sdk() {
  let callback: (data: unknown) => void = () => undefined;
  const methods = {
    setMode: vi.fn().mockReturnThis(),
    setMimeTypes: vi.fn().mockReturnThis(),
    setIncludeFolders: vi.fn().mockReturnThis(),
    setSelectFolderEnabled: vi.fn().mockReturnThis(),
  };
  const picker = { setVisible: vi.fn(), dispose: vi.fn() };
  const builder = {
    addView: vi.fn().mockReturnThis(),
    setOAuthToken: vi.fn().mockReturnThis(),
    setDeveloperKey: vi.fn().mockReturnThis(),
    setAppId: vi.fn().mockReturnThis(),
    setOrigin: vi.fn().mockReturnThis(),
    setCallback: vi.fn((fn: typeof callback) => {
      callback = fn;
      return builder;
    }),
    build: vi.fn(() => picker),
  };
  const api = {
    ...constants,
    DocsView: class {
      constructor() {
        return methods;
      }
    },
    PickerBuilder: class {
      constructor() {
        return builder;
      }
    },
  } as unknown as DrivePickerApi;
  Object.defineProperty(window, "google", {
    configurable: true,
    value: { picker: api },
  });
  return {
    api,
    methods,
    builder,
    picker,
    emit: (data: unknown) => callback(data),
  };
}
beforeEach(() => {
  const create = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation(
    (name: string, options?: ElementCreationOptions) => {
      const element = create(name, options);
      // Synthetic load/error events only; happy-dom must never fetch or evaluate the SDK.
      if (name === "script")
        (element as HTMLScriptElement).type = "application/x-avow-synthetic";
      return element;
    }
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(window, "google");
  Reflect.deleteProperty(window, "gapi");
  document.head
    .querySelectorAll('script[src="https://apis.google.com/js/api.js"]')
    .forEach(s => s.remove());
});

describe("Avow company Drive API", () => {
  it("uses the exact readiness route and private same-origin fetch options", async () => {
    const fetcher = fetchJSON({ configured: true, connected: true });
    const signal = new AbortController().signal;
    expect(await getDriveReadiness(signal)).toEqual({
      configured: true,
      connected: true,
    });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith("/api/avowprint/drive/readiness", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal,
      referrerPolicy: "origin",
      referrer: `${window.location.origin}/`,
    });
  });
  it.each([
    { configured: "yes", connected: false },
    { configured: false, connected: true },
    { connected: true },
    [],
  ])("rejects malformed readiness %j", async body => {
    fetchJSON(body);
    await expect(
      getDriveReadiness(new AbortController().signal)
    ).rejects.toThrow();
  });
  it("accepts only a fresh in-memory Picker token and POSTs an empty body", async () => {
    const fetcher = fetchJSON(token);
    expect(await getDrivePickerToken(new AbortController().signal)).toEqual(
      token
    );
    expect(fetcher.mock.calls[0][0]).toBe("/api/avowprint/drive/picker-token");
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      method: "POST",
      body: "{}",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    });
  });
  it.each([
    { ...token, expiresAt: 1 },
    { ...token, appId: "oauth-client-id" },
    { ...token, accessToken: "" },
    { ...token, apiKey: "invalid key" },
  ])("rejects invalid token configuration without leaking it", async body => {
    fetchJSON(body);
    await expect(
      getDrivePickerToken(new AbortController().signal)
    ).rejects.toThrow("Drive permission expired or is unavailable");
  });
  it.each([401, 403, 413, 415, 500])(
    "handles %i without exposing server error text",
    async status => {
      fetchJSON({ message: token.accessToken }, status);
      try {
        await getDriveReadiness(new AbortController().signal);
        throw new Error("expected rejection");
      } catch (error) {
        expect(String(error)).not.toContain(token.accessToken);
      }
    }
  );
  it("requires a confirmed disconnected response", async () => {
    const fetcher = fetchJSON({ connected: false });
    await disconnectDrive(new AbortController().signal);
    expect(fetcher.mock.calls[0]).toMatchObject([
      "/api/avowprint/drive/disconnect",
      { method: "POST", body: "{}" },
    ]);
    fetchJSON({ connected: true });
    await expect(disconnectDrive(new AbortController().signal)).rejects.toThrow(
      "Could not confirm"
    );
  });
  it("does not fetch after abandonment", async () => {
    const fetcher = fetchJSON({ configured: true, connected: true });
    const controller = new AbortController();
    controller.abort();
    await expect(getDriveReadiness(controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("Drive authorization URL validation", () => {
  it.each([
    "https://accounts.google.com/o/oauth2/v2/auth?state=synthetic",
    "https://accounts.google.com/o/oauth2/auth?state=synthetic",
  ])("accepts official HTTPS authorization %s", value => {
    expect(validatedDriveAuthorizationUrl(value)).toBe(value);
  });
  it.each([
    "http://accounts.google.com/o/oauth2/v2/auth",
    "https://accounts.google.com.evil.test/o/oauth2/v2/auth",
    "https://evil.test/o/oauth2/v2/auth",
    "https://accounts.google.com:8443/o/oauth2/v2/auth",
    "https://user@accounts.google.com/o/oauth2/v2/auth",
    "https://accounts.google.com/o/oauth2/v2/auth#secret",
    "https://accounts.google.com/o/oauth2/v2/auth?access_token=secret",
    "https://accounts.google.com/anything",
    "javascript:alert(1)",
    "/api/redirect",
    null,
  ])("rejects an unsafe URL %s", value => {
    expect(() => validatedDriveAuthorizationUrl(value)).toThrow();
  });
});

describe("selected Drive download", () => {
  it.each([
    ["application/pdf", "Review.pdf"],
    ["image/png", "Review.png"],
    ["image/jpeg", "Review.jpeg"],
    [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Review.docx",
    ],
  ])(
    "constructs a reviewable File for %s using only fileId",
    async (mime, name) => {
      const fetcher = vi.fn().mockResolvedValue(binary(mime, name));
      vi.stubGlobal("fetch", fetcher);
      const file = await downloadDriveFile(
        "synthetic-file_1",
        new AbortController().signal
      );
      expect(file).toBeInstanceOf(File);
      expect(file.name).toBe(name);
      expect(file.type).toBe(mime);
      expect(file.size).toBe(4);
      expect(fetcher.mock.calls[0][0]).toBe("/api/avowprint/drive/download");
      expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
        fileId: "synthetic-file_1",
      });
    }
  );
  it.each([
    "text/html",
    "application/zip",
    "application/vnd.google-apps.document",
    "",
  ])("rejects unsupported binary MIME %s", async mime => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(binary(mime)));
    await expect(
      downloadDriveFile("file_1", new AbortController().signal)
    ).rejects.toThrow("unsupported");
  });
  it.each([
    "../Review.pdf",
    "folder/Review.pdf",
    "Review\\name.pdf",
    "Review\n.pdf",
    "Review\u202e.pdf",
    "Review.exe",
    "",
  ])("rejects an unsafe or mismatched filename %j", async name => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(binary("application/pdf", name))
    );
    await expect(
      downloadDriveFile("file_1", new AbortController().signal)
    ).rejects.toThrow("invalid filename");
  });
  it("rejects malformed URI-encoded names", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          binary("application/pdf", "Review.pdf", undefined, {
            "X-Avow-Filename": "%broken",
          })
        )
    );
    await expect(
      downloadDriveFile("file_1", new AbortController().signal)
    ).rejects.toThrow("invalid filename");
  });
  it("rejects advertised oversize files before reading", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          binary("application/pdf", "Review.pdf", undefined, {
            "Content-Length": String(AVOW_DRIVE_MAX_BYTES + 1),
          })
        )
    );
    await expect(
      downloadDriveFile("file_1", new AbortController().signal)
    ).rejects.toThrow("50 MiB");
  });
  it("applies the native 20 MiB DOCX ceiling", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          binary(
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "Review.docx",
            undefined,
            { "Content-Length": String(20 * 1024 * 1024 + 1) }
          )
        )
    );
    await expect(
      downloadDriveFile("file_1", new AbortController().signal)
    ).rejects.toThrow("20 MiB");
  });
  it("bounds a stream even when content length is missing", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(AVOW_DRIVE_MAX_BYTES));
        c.enqueue(new Uint8Array(1));
      },
      cancel,
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(body, {
            headers: {
              "Content-Type": "application/pdf",
              "X-Avow-Filename": "Review.pdf",
            },
          })
        )
    );
    await expect(
      downloadDriveFile("file_1", new AbortController().signal)
    ).rejects.toThrow("50 MiB");
    expect(cancel).toHaveBeenCalledOnce();
  });
  it("rejects empty files", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          binary("application/pdf", "Review.pdf", new Uint8Array())
        )
    );
    await expect(
      downloadDriveFile("file_1", new AbortController().signal)
    ).rejects.toThrow("empty file");
  });
  it("cancels an in-progress stream on unmount/abort", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      pull() {
        /* deliberately pending */
      },
      cancel,
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(body, {
            headers: {
              "Content-Type": "application/pdf",
              "X-Avow-Filename": "Review.pdf",
            },
          })
        )
    );
    const controller = new AbortController();
    const promise = downloadDriveFile("file_1", controller.signal);
    await Promise.resolve();
    await Promise.resolve();
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe("official Google Picker", () => {
  it("uses DOCS list mode and exact MIME/origin/project options without write features", async () => {
    const { methods, builder, picker, emit } = sdk();
    const promise = chooseDriveFile(token, new AbortController().signal);
    await Promise.resolve();
    expect(methods.setMode).toHaveBeenCalledWith("list");
    expect(methods.setMimeTypes).toHaveBeenCalledWith(
      AVOW_DRIVE_FILE_MIMES.join(",")
    );
    expect(methods.setIncludeFolders).toHaveBeenCalledWith(false);
    expect(methods.setSelectFolderEnabled).toHaveBeenCalledWith(false);
    expect(builder.setOAuthToken).toHaveBeenCalledWith(token.accessToken);
    expect(builder.setDeveloperKey).toHaveBeenCalledWith(token.apiKey);
    expect(builder.setAppId).toHaveBeenCalledWith(token.appId);
    expect(builder.setOrigin).toHaveBeenCalledWith(window.location.origin);
    expect(picker.setVisible).toHaveBeenCalledWith(true);
    emit({
      action: "picked",
      docs: [
        { id: "synthetic-id", name: "Review.pdf", url: "https://evil.test" },
      ],
    });
    await expect(promise).resolves.toBe("synthetic-id");
    expect(picker.setVisible).toHaveBeenLastCalledWith(false);
    expect(picker.dispose).toHaveBeenCalledOnce();
  });
  it("resolves cancellation and ignores late callbacks", async () => {
    const { emit, picker } = sdk();
    const promise = chooseDriveFile(token, new AbortController().signal);
    await Promise.resolve();
    emit({ action: "cancel" });
    emit({ action: "picked", docs: [{ id: "late" }] });
    await expect(promise).resolves.toBeNull();
    expect(picker.dispose).toHaveBeenCalledOnce();
  });
  it("disposes Picker on abandonment and ignores a later selection", async () => {
    const { emit, picker } = sdk();
    const controller = new AbortController();
    const promise = chooseDriveFile(token, controller.signal);
    await Promise.resolve();
    controller.abort();
    emit({ action: "picked", docs: [{ id: "late" }] });
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(picker.dispose).toHaveBeenCalledOnce();
  });
  it.each([
    { action: "picked", docs: [] },
    { action: "picked", docs: [{ id: "a" }, { id: "b" }] },
    { action: "picked", docs: [{ id: "https://evil.test" }] },
    { action: "picked", docs: [{ id: "a", name: "../name" }] },
    null,
  ])("rejects untrusted callback data %j", data => {
    const { api } = sdk();
    expect(() => pickedDriveFileId(data, api)).toThrow();
  });
  it("ignores non-selection callback actions", () => {
    const { api } = sdk();
    expect(pickedDriveFileId({ action: "loaded" }, api)).toBeUndefined();
  });
  it("loads only the official SDK on demand and calls gapi.load('picker')", async () => {
    expect(document.head.querySelector("script")).toBeNull();
    const controller = new AbortController();
    const promise = loadDrivePicker(controller.signal);
    const script = document.head.querySelector<HTMLScriptElement>(
      'script[src="https://apis.google.com/js/api.js"]'
    )!;
    expect(script).not.toBeNull();
    expect(script.async).toBe(true);
    const load = vi.fn((_name, options) => {
      sdk();
      options.callback();
    });
    Object.defineProperty(window, "gapi", {
      configurable: true,
      value: { load },
    });
    script.dispatchEvent(new Event("load"));
    await expect(promise).resolves.toMatchObject(constants);
    expect(load.mock.calls[0][0]).toBe("picker");
  });
  it("reports SDK failure and removes its script for an explicit retry", async () => {
    const promise = loadDrivePicker(new AbortController().signal);
    document.head.querySelector("script")!.dispatchEvent(new Event("error"));
    await expect(promise).rejects.toThrow("could not load");
    expect(document.head.querySelector("script")).toBeNull();
  });
  it("removes an abandoned script and ignores its late load", async () => {
    const controller = new AbortController();
    const promise = loadDrivePicker(controller.signal);
    const script = document.head.querySelector("script")!;
    controller.abort();
    script.dispatchEvent(new Event("load"));
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(document.head.querySelector("script")).toBeNull();
  });
  it("ends an SDK load at its deadline rather than polling connection", async () => {
    vi.useFakeTimers();
    const promise = loadDrivePicker(new AbortController().signal);
    const rejected = expect(promise).rejects.toThrow("could not load");
    await vi.advanceTimersByTimeAsync(20000);
    await rejected;
  });
});

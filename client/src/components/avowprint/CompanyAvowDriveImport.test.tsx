// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CompanyAvowDriveImport,
  type CompanyAvowDriveImportProps,
} from "./CompanyAvowDriveImport";
import * as drive from "@/lib/avowDrivePicker";

vi.mock("@/lib/avowDrivePicker", async () => {
  const original = await vi.importActual<
    typeof import("@/lib/avowDrivePicker")
  >("@/lib/avowDrivePicker");
  return {
    ...original,
    getDriveReadiness: vi.fn(),
    startDriveConnection: vi.fn(),
    getDrivePickerToken: vi.fn(),
    chooseDriveFile: vi.fn(),
    downloadDriveFile: vi.fn(),
    disconnectDrive: vi.fn(),
  };
});
const connected = { configured: true, connected: true };
const token = {
  accessToken: "synthetic-token",
  apiKey: "synthetic_key",
  appId: "12345",
  expiresAt: Date.now() + 600000,
};
const roots: { root: Root; host: HTMLDivElement }[] = [];
function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function mount(overrides: Partial<CompanyAvowDriveImportProps> = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push({ root, host });
  const props: CompanyAvowDriveImportProps = {
    disabled: false,
    onUpload: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  await act(async () => {
    root.render(<CompanyAvowDriveImport {...props} />);
  });
  return {
    host,
    root,
    props,
    rerender: async (updates: Partial<CompanyAvowDriveImportProps>) => {
      Object.assign(props, updates);
      await act(async () => root.render(<CompanyAvowDriveImport {...props} />));
    },
  };
}
function button(host: HTMLDivElement, label: string) {
  const result = Array.from(host.querySelectorAll("button")).find(
    b => b.textContent === label
  );
  if (!result) throw new Error(`Missing button ${label}: ${host.textContent}`);
  return result;
}
async function click(host: HTMLDivElement, label: string) {
  await act(async () => {
    button(host, label).click();
  });
}
async function select(host: HTMLDivElement) {
  await click(host, "Import from Drive");
}
function fakePopup() {
  const popup = {
    opener: window as unknown,
    closed: false,
    close: vi.fn(),
    location: { replace: vi.fn() },
  };
  vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
  return popup;
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(drive.getDriveReadiness).mockResolvedValue(connected);
  vi.mocked(drive.getDrivePickerToken).mockResolvedValue(token);
  vi.mocked(drive.chooseDriveFile).mockResolvedValue("synthetic_file");
  vi.mocked(drive.downloadDriveFile).mockResolvedValue(
    new File(["%PDF-synthetic"], "Review.pdf", { type: "application/pdf" })
  );
  vi.mocked(drive.startDriveConnection).mockResolvedValue(
    "https://accounts.google.com/o/oauth2/v2/auth?state=synthetic"
  );
  vi.mocked(drive.disconnectDrive).mockResolvedValue(undefined);
});
afterEach(async () => {
  for (const { root, host } of roots.splice(0)) {
    await act(async () => root.unmount());
    host.remove();
  }
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("company Drive import readiness and permission", () => {
  it("checks readiness on mount without loading Picker, opening popups, or importing", async () => {
    const open = vi.spyOn(window, "open");
    const { host, props } = await mount();
    expect(drive.getDriveReadiness).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    expect(drive.getDrivePickerToken).not.toHaveBeenCalled();
    expect(drive.chooseDriveFile).not.toHaveBeenCalled();
    expect(
      document.querySelector('script[src="https://apis.google.com/js/api.js"]')
    ).toBeNull();
    expect(props.onUpload).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Drive connected");
  });
  it("shows honest setup-required status and disables connect", async () => {
    vi.mocked(drive.getDriveReadiness).mockResolvedValue({
      configured: false,
      connected: false,
    });
    const { host } = await mount();
    expect(host.textContent).toContain("Setup required");
    expect(button(host, "Connect Google Drive").disabled).toBe(true);
    await click(host, "Connect Google Drive");
    expect(drive.startDriveConnection).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Import selected file");
  });
  it("opens a synchronous blank permission window, severs opener, and requires manual check", async () => {
    vi.mocked(drive.getDriveReadiness).mockResolvedValue({
      configured: true,
      connected: false,
    });
    const pending = deferred<string>();
    vi.mocked(drive.startDriveConnection).mockReturnValue(pending.promise);
    const popup = fakePopup();
    const { host } = await mount();
    await click(host, "Connect Google Drive");
    expect(window.open).toHaveBeenCalledWith(
      "about:blank",
      "_blank",
      "popup,width=600,height=720"
    );
    expect(popup.opener).toBeNull();
    expect(popup.location.replace).not.toHaveBeenCalled();
    await act(async () =>
      pending.resolve(
        "https://accounts.google.com/o/oauth2/v2/auth?state=synthetic"
      )
    );
    expect(popup.location.replace).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("press Check connection");
    expect(drive.getDriveReadiness).toHaveBeenCalledOnce();
    vi.mocked(drive.getDriveReadiness).mockResolvedValue(connected);
    await click(host, "Check connection");
    expect(drive.getDriveReadiness).toHaveBeenCalledTimes(2);
    expect(button(host, "Import from Drive").disabled).toBe(false);
    expect(popup.close).toHaveBeenCalledOnce();
  });
  it("does not start authorization when popup is blocked", async () => {
    vi.mocked(drive.getDriveReadiness).mockResolvedValue({
      configured: true,
      connected: false,
    });
    vi.spyOn(window, "open").mockReturnValue(null);
    const { host } = await mount();
    await click(host, "Connect Google Drive");
    expect(drive.startDriveConnection).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "Allow popups"
    );
  });
  it("closes a failed permission popup and keeps connection unconfirmed", async () => {
    vi.mocked(drive.getDriveReadiness).mockResolvedValue({
      configured: true,
      connected: false,
    });
    vi.mocked(drive.startDriveConnection).mockRejectedValue(
      new drive.AvowDriveError("Google permission could not be opened.")
    );
    const popup = fakePopup();
    const { host } = await mount();
    await click(host, "Connect Google Drive");
    expect(popup.close).toHaveBeenCalledOnce();
    expect(popup.location.replace).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "could not be opened"
    );
  });
  it("handles denied connection without reading or exposing server error contents", async () => {
    vi.mocked(drive.getDriveReadiness).mockRejectedValue(
      new Error("synthetic-token secret server message")
    );
    const { host } = await mount();
    expect(host.textContent).not.toContain("synthetic-token");
    expect(button(host, "Connect Google Drive").disabled).toBe(true);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "Could not check"
    );
  });
  it("does no work while disabled and starts readiness when enabled", async () => {
    const { host, rerender } = await mount({ disabled: true });
    expect(drive.getDriveReadiness).not.toHaveBeenCalled();
    expect(
      Array.from(host.querySelectorAll("button")).every(b => b.disabled)
    ).toBe(true);
    await rerender({ disabled: false });
    expect(drive.getDriveReadiness).toHaveBeenCalledOnce();
  });
  it("checks readiness only on explicit manual recheck, with no polling", async () => {
    const { host } = await mount();
    await click(host, "Check connection");
    expect(drive.getDriveReadiness).toHaveBeenCalledTimes(2);
    expect(drive.chooseDriveFile).not.toHaveBeenCalled();
  });
  it("disconnects only on click and leaves uploaded files alone", async () => {
    const { host, props } = await mount();
    expect(drive.disconnectDrive).not.toHaveBeenCalled();
    await click(host, "Disconnect Drive");
    expect(drive.disconnectDrive).toHaveBeenCalledOnce();
    expect(host.textContent).toContain(
      "Existing workspace files are unchanged"
    );
    expect(props.onUpload).not.toHaveBeenCalled();
  });
});

describe("explicit selected-file review and upload", () => {
  it("downloads only the selected ID and awaits explicit review acceptance", async () => {
    const { host, props } = await mount();
    await select(host);
    expect(drive.getDrivePickerToken).toHaveBeenCalledOnce();
    expect(drive.chooseDriveFile).toHaveBeenCalledWith(
      token,
      expect.any(AbortSignal)
    );
    expect(drive.downloadDriveFile).toHaveBeenCalledWith(
      "synthetic_file",
      expect.any(AbortSignal)
    );
    expect(
      host.querySelector('[aria-label="Selected file review"]')?.textContent
    ).toContain("Review.pdf");
    expect(host.textContent).toContain("PDF");
    expect(host.textContent).toContain(
      `${new File(["%PDF-synthetic"], "Review.pdf").size} bytes`
    );
    expect(props.onUpload).not.toHaveBeenCalled();
    await click(host, "Import selected file");
    expect(props.onUpload).toHaveBeenCalledOnce();
    const files = vi.mocked(props.onUpload).mock.calls[0][0];
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe("Review.pdf");
    expect(host.textContent).toContain("Review it in the editor");
  });
  it("single-flights repeated import clicks and never automatically retries", async () => {
    const pending = deferred<void>();
    const upload = vi.fn(() => pending.promise);
    const { host } = await mount({ onUpload: upload });
    await select(host);
    const importButton = button(host, "Import selected file");
    await act(async () => {
      importButton.click();
      importButton.click();
      importButton.click();
    });
    expect(upload).toHaveBeenCalledOnce();
    expect(button(host, "Import from Drive").disabled).toBe(true);
    await act(async () => pending.resolve());
    expect(upload).toHaveBeenCalledOnce();
  });
  it("single-flights duplicate Picker clicks", async () => {
    const pending = deferred<string | null>();
    vi.mocked(drive.chooseDriveFile).mockReturnValue(pending.promise);
    const { host } = await mount();
    await act(async () => {
      button(host, "Import from Drive").click();
      button(host, "Import from Drive").click();
    });
    expect(drive.getDrivePickerToken).toHaveBeenCalledOnce();
    expect(drive.chooseDriveFile).toHaveBeenCalledOnce();
    await act(async () => pending.resolve(null));
  });
  it("keeps the current document unchanged on Picker cancel", async () => {
    vi.mocked(drive.chooseDriveFile).mockResolvedValue(null);
    const { host, props } = await mount();
    await select(host);
    expect(drive.downloadDriveFile).not.toHaveBeenCalled();
    expect(props.onUpload).not.toHaveBeenCalled();
    expect(host.textContent).toContain("selection cancelled");
    expect(host.textContent).toContain("current document is unchanged");
  });
  it("discards metadata without uploading", async () => {
    const { host, props } = await mount();
    await select(host);
    await click(host, "Discard selection");
    expect(
      host.querySelector('[aria-label="Selected file review"]')
    ).toBeNull();
    expect(props.onUpload).not.toHaveBeenCalled();
  });
  it.each([
    ["image/png", "Review.png", "PNG"],
    ["image/jpeg", "Review.jpg", "JPEG"],
    [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Review.docx",
      "DOCX",
    ],
  ])(
    "reviews the supported %s format without implicit upload",
    async (mime, name, format) => {
      vi.mocked(drive.downloadDriveFile).mockResolvedValue(
        new File(["synthetic"], name, { type: mime })
      );
      const { host, props } = await mount();
      await select(host);
      expect(host.textContent).toContain(name);
      expect(host.textContent).toContain(format);
      expect(props.onUpload).not.toHaveBeenCalled();
    }
  );
  it.each([
    "Choose a file no larger than 50 MiB.",
    "Choose a PDF, PNG, JPEG, DOCX, or Google Doc.",
    "Drive permission is unavailable.",
  ])("handles download rejection: %s", async message => {
    vi.mocked(drive.downloadDriveFile).mockRejectedValue(
      new drive.AvowDriveError(message)
    );
    const { host, props } = await mount();
    await select(host);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(message);
    expect(
      host.querySelector('[aria-label="Selected file review"]')
    ).toBeNull();
    expect(props.onUpload).not.toHaveBeenCalled();
  });
  it("fences an uncertain upload and void saved-file refresh cannot unlock retry", async () => {
    const upload = vi
      .fn()
      .mockRejectedValue(new Error("synthetic private secret"));
    const reload = vi.fn().mockResolvedValue(undefined);
    const { host } = await mount({ onUpload: upload, onReload: reload });
    await select(host);
    await click(host, "Import selected file");
    expect(host.textContent).toContain("may have been saved");
    expect(host.textContent).not.toContain("synthetic private secret");
    expect(button(host, "Import from Drive").disabled).toBe(true);
    expect(upload).toHaveBeenCalledOnce();
    await click(host, "Reload saved files");
    expect(reload).toHaveBeenCalledOnce();
    expect(button(host, "Import from Drive").disabled).toBe(true);
    expect(host.textContent).toContain("reload this workspace");
    expect(upload).toHaveBeenCalledOnce();
  });
  it("provides direct saved-file guidance without a reload callback", async () => {
    const { host } = await mount({
      onUpload: vi.fn().mockRejectedValue(new Error("uncertain")),
    });
    await select(host);
    await click(host, "Import selected file");
    expect(host.textContent).toContain(
      "Reload this workspace and check the saved file list"
    );
    expect(
      Array.from(host.querySelectorAll("button")).some(
        b => b.textContent === "Reload saved files"
      )
    ).toBe(false);
    expect(button(host, "Import from Drive").disabled).toBe(true);
  });
  it("retains recovery on failed reload", async () => {
    const { host } = await mount({
      onUpload: vi.fn().mockRejectedValue(new Error()),
      onReload: vi.fn().mockRejectedValue(new Error("secret")),
    });
    await select(host);
    await click(host, "Import selected file");
    await click(host, "Reload saved files");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "could not be reloaded"
    );
    expect(button(host, "Import from Drive").disabled).toBe(true);
  });
});

describe("abandoned work and accessible controls", () => {
  it("cancels pending Picker and ignores its later result", async () => {
    const pending = deferred<string | null>();
    vi.mocked(drive.chooseDriveFile).mockReturnValue(pending.promise);
    const { host, props } = await mount();
    await select(host);
    const signal = vi.mocked(drive.chooseDriveFile).mock.calls[0][1];
    await click(host, "Cancel selection");
    expect(signal.aborted).toBe(true);
    await act(async () => pending.resolve("late_id"));
    expect(drive.downloadDriveFile).not.toHaveBeenCalled();
    expect(props.onUpload).not.toHaveBeenCalled();
    expect(host.textContent).toContain("selection cancelled");
  });
  it("cancels pending download and ignores late bytes", async () => {
    const pending = deferred<File>();
    vi.mocked(drive.downloadDriveFile).mockReturnValue(pending.promise);
    const { host, props } = await mount();
    await select(host);
    const signal = vi.mocked(drive.downloadDriveFile).mock.calls[0][1];
    await click(host, "Cancel selection");
    expect(signal.aborted).toBe(true);
    await act(async () =>
      pending.resolve(
        new File(["late"], "Late.pdf", { type: "application/pdf" })
      )
    );
    expect(host.textContent).not.toContain("Late.pdf");
    expect(props.onUpload).not.toHaveBeenCalled();
  });
  it("abandons pending authorization before navigating on unmount", async () => {
    vi.mocked(drive.getDriveReadiness).mockResolvedValue({
      configured: true,
      connected: false,
    });
    const pending = deferred<string>();
    vi.mocked(drive.startDriveConnection).mockReturnValue(pending.promise);
    const popup = fakePopup();
    const { host, root } = await mount();
    await click(host, "Connect Google Drive");
    const signal = vi.mocked(drive.startDriveConnection).mock.calls[0][0];
    await act(async () => root.unmount());
    expect(signal.aborted).toBe(true);
    expect(popup.close).toHaveBeenCalledOnce();
    await act(async () =>
      pending.resolve("https://accounts.google.com/o/oauth2/v2/auth?state=late")
    );
    expect(popup.location.replace).not.toHaveBeenCalled();
  });
  it("abandons stale readiness after replacing the actor callback", async () => {
    const pending = deferred<typeof connected>();
    vi.mocked(drive.getDriveReadiness).mockReturnValueOnce(pending.promise);
    const { host, rerender } = await mount();
    const signal = vi.mocked(drive.getDriveReadiness).mock.calls[0][0];
    vi.mocked(drive.getDriveReadiness).mockResolvedValue({
      configured: false,
      connected: false,
    });
    await rerender({ onUpload: vi.fn().mockResolvedValue(undefined) });
    expect(signal.aborted).toBe(true);
    await act(async () => pending.resolve(connected));
    expect(host.textContent).toContain("Setup required");
    expect(host.textContent).not.toContain("Drive connected");
  });
  it("discards a selected file when disabled and never imports late results", async () => {
    const { host, rerender, props } = await mount();
    await select(host);
    await rerender({ disabled: true });
    expect(
      host.querySelector('[aria-label="Selected file review"]')
    ).toBeNull();
    expect(props.onUpload).not.toHaveBeenCalled();
    expect(
      Array.from(host.querySelectorAll("button")).every(b => b.disabled)
    ).toBe(true);
  });
  it("retains the uncertainty fence across an abandoned upload context", async () => {
    const pending = deferred<void>();
    const { host, rerender } = await mount({
      onUpload: vi.fn(() => pending.promise),
    });
    await select(host);
    await click(host, "Import selected file");
    await rerender({ onUpload: vi.fn().mockResolvedValue(undefined) });
    await act(async () => pending.resolve());
    expect(button(host, "Import from Drive").disabled).toBe(true);
    expect(host.textContent).toContain("previous upload may already be saved");
  });
  it("confirms exactly one successful upload across its parent busy true-to-false transition", async () => {
    const pending = deferred<void>();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    roots.push({ root, host });
    const upload = vi.fn();
    function Parent() {
      const [busy, setBusy] = React.useState(false);
      const onUpload = React.useCallback(async (files: File[]) => {
        upload(files);
        setBusy(true);
        try {
          await pending.promise;
        } finally {
          setBusy(false);
        }
      }, []);
      return <CompanyAvowDriveImport disabled={busy} onUpload={onUpload} />;
    }
    await act(async () => root.render(<Parent />));
    await select(host);
    await click(host, "Import selected file");
    expect(upload).toHaveBeenCalledOnce();
    expect(button(host, "Import from Drive").disabled).toBe(true);
    expect(host.textContent).toContain("Importing selected file");
    await act(async () => pending.resolve());
    expect(host.textContent).toContain(
      "File imported. Review it in the editor"
    );
    expect(host.textContent).not.toContain(
      "previous upload may already be saved"
    );
    expect(button(host, "Import from Drive").disabled).toBe(false);
    expect(upload).toHaveBeenCalledOnce();
    expect(drive.getDriveReadiness).toHaveBeenCalledOnce();
  });
  it("keeps an uncertain upload fenced across parent busy true-to-false transitions", async () => {
    const pending = deferred<void>();
    const upload = vi.fn(() => pending.promise);
    const { host, rerender } = await mount({ onUpload: upload });
    await select(host);
    await click(host, "Import selected file");
    await rerender({ disabled: true });
    await act(async () => pending.reject(new Error("uncertain")));
    await rerender({ disabled: false });
    expect(host.textContent).toContain("may have been saved");
    expect(button(host, "Import from Drive").disabled).toBe(true);
    expect(upload).toHaveBeenCalledOnce();
  });
  it("external busy state still aborts Picker and ignores the late selection", async () => {
    const pending = deferred<string | null>();
    vi.mocked(drive.chooseDriveFile).mockReturnValue(pending.promise);
    const { host, rerender } = await mount();
    await select(host);
    const signal = vi.mocked(drive.chooseDriveFile).mock.calls[0][1];
    await rerender({ disabled: true });
    expect(signal.aborted).toBe(true);
    await act(async () => pending.resolve("late_id"));
    expect(drive.downloadDriveFile).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Selected file review");
  });
  it("focusOnMount focuses only the section without authorizing, picking, or importing", async () => {
    const open = vi.spyOn(window, "open");
    const { host, props } = await mount({ focusOnMount: true });
    expect(document.activeElement).toBe(host.querySelector("section"));
    expect(open).not.toHaveBeenCalled();
    expect(drive.chooseDriveFile).not.toHaveBeenCalled();
    expect(props.onUpload).not.toHaveBeenCalled();
    expect(host.textContent).toContain("DOCX: up to 20 MiB");
    expect(host.textContent).toContain("PDF export up to 10 MiB");
  });
  it("uses labelled section, live status, native keyboard buttons and 44px wrap-safe dark controls", async () => {
    const { host } = await mount();
    const section = host.querySelector("section")!;
    expect(
      host.querySelector(
        `#${CSS.escape(section.getAttribute("aria-labelledby")!)}`
      )?.textContent
    ).toBe("Import from Google Drive");
    expect(
      host.querySelector('[role="status"]')?.getAttribute("aria-live")
    ).toBe("polite");
    for (const b of Array.from(host.querySelectorAll("button"))) {
      expect(b.type).toBe("button");
      expect(b.className).toContain("min-h-11");
      expect(b.className).toContain("min-w-11");
      expect(b.className).toContain("focus-visible:ring-2");
      expect(b.className).toContain("dark:");
      expect(b.className).toContain("whitespace-normal");
      expect(b.tabIndex).toBe(0);
    }
    expect(host.querySelector("input, iframe, a")).toBeNull();
    expect(host.querySelector(".flex-wrap")).not.toBeNull();
    expect(host.textContent).toContain("DOCX fonts and layout can change");
    expect(host.textContent).toContain(
      "Import does not sign, send, email, or notarize"
    );
  });
  it("escapes the server-verified file name as text", async () => {
    vi.mocked(drive.downloadDriveFile).mockResolvedValue(
      new File(["pdf"], "<script>alert(1)</script>.pdf", {
        type: "application/pdf",
      })
    );
    const { host } = await mount();
    await select(host);
    expect(host.querySelector("script")).toBeNull();
    expect(host.textContent).toContain("<script>alert(1)</script>.pdf");
  });
});

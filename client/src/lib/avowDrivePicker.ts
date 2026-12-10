import {
  avowDriveRoutes,
  AVOW_DRIVE_FILENAME_HEADER,
  AVOW_DRIVE_FILE_MIMES,
  type AvowDriveReadiness,
  type AvowDrivePickerToken,
} from "@shared/avowWorkspaceDrive";

export const AVOW_DRIVE_MAX_BYTES = 50 * 1024 * 1024;
const PICKER_SCRIPT = "https://apis.google.com/js/api.js";
const FILE_FORMATS: Readonly<
  Record<string, { label: string; extensions: readonly string[] }>
> = {
  "application/pdf": { label: "PDF", extensions: ["pdf"] },
  "image/png": { label: "PNG", extensions: ["png"] },
  "image/jpeg": { label: "JPEG", extensions: ["jpg", "jpeg"] },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
    label: "DOCX",
    extensions: ["docx"],
  },
};

export class AvowDriveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AvowDriveError";
  }
}

export function driveErrorMessage(error: unknown, fallback: string): string {
  // Server bodies, SDK errors and token-bearing objects never reach UI or logs.
  return error instanceof AvowDriveError ? error.message : fallback;
}

function aborted(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AvowDriveError(
      "Drive returned an invalid response. Check connection and try again."
    );
  }
  return value as Record<string, unknown>;
}

async function request(
  path: string,
  signal: AbortSignal,
  body?: object
): Promise<Response> {
  aborted(signal);
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal,
    // Readiness GET has no browser Origin header. Override the company's
    // no-referrer meta for this request only, sending no workspace path or query.
    ...(body === undefined
      ? {
          referrerPolicy: "origin" as const,
          referrer: `${window.location.origin}/`,
        }
      : {}),
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  aborted(signal);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new AvowDriveError(
        "Drive permission is unavailable. Check connection or reconnect with your work Google account."
      );
    }
    if (response.status === 413)
      throw new AvowDriveError("Choose a file no larger than 50 MiB.");
    if (response.status === 415)
      throw new AvowDriveError("Choose a PDF, PNG, JPEG, DOCX, or Google Doc.");
    throw new AvowDriveError(
      "Drive request failed. Check connection before trying again."
    );
  }
  return response;
}
async function json(
  path: string,
  signal: AbortSignal,
  body?: object
): Promise<Record<string, unknown>> {
  const response = await request(path, signal, body);
  const data: unknown = await response.json();
  aborted(signal);
  return object(data);
}

export async function getDriveReadiness(
  signal: AbortSignal
): Promise<AvowDriveReadiness> {
  const data = await json(avowDriveRoutes.readiness, signal);
  if (
    typeof data.configured !== "boolean" ||
    typeof data.connected !== "boolean" ||
    (data.connected && !data.configured)
  ) {
    throw new AvowDriveError(
      "Drive readiness is unavailable. Check connection again."
    );
  }
  return { configured: data.configured, connected: data.connected };
}

export function validatedDriveAuthorizationUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 8192) {
    throw new AvowDriveError(
      "Google permission could not be opened. Check connection and try again."
    );
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AvowDriveError(
      "Google permission could not be opened. Check connection and try again."
    );
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== "accounts.google.com" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    !/^\/o\/oauth2\/(?:v2\/)?auth$/.test(url.pathname) ||
    ["access_token", "id_token", "refresh_token", "token"].some(key =>
      url.searchParams.has(key)
    )
  ) {
    throw new AvowDriveError(
      "Google permission could not be opened. Check connection and try again."
    );
  }
  return url.href;
}

export async function startDriveConnection(
  signal: AbortSignal
): Promise<string> {
  const data = await json(avowDriveRoutes.start, signal, {});
  return validatedDriveAuthorizationUrl(data.authorizationUrl);
}

export async function getDrivePickerToken(
  signal: AbortSignal
): Promise<AvowDrivePickerToken> {
  const data = await json(avowDriveRoutes.pickerToken, signal, {});
  if (
    typeof data.accessToken !== "string" ||
    !data.accessToken ||
    data.accessToken.length > 8192 ||
    typeof data.apiKey !== "string" ||
    !/^[A-Za-z0-9_-]{1,256}$/.test(data.apiKey) ||
    typeof data.appId !== "string" ||
    !/^\d{1,30}$/.test(data.appId) ||
    typeof data.expiresAt !== "number" ||
    !Number.isFinite(data.expiresAt) ||
    data.expiresAt <= Date.now()
  ) {
    throw new AvowDriveError(
      "Drive permission expired or is unavailable. Check connection and choose the file again."
    );
  }
  return data as AvowDrivePickerToken;
}

export async function disconnectDrive(signal: AbortSignal): Promise<void> {
  const data = await json(avowDriveRoutes.disconnect, signal, {});
  if (data.connected !== false)
    throw new AvowDriveError(
      "Could not confirm disconnection. Check connection again."
    );
}

export function validDriveFilename(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= 255 &&
    value !== "." &&
    value !== ".." &&
    !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069/\\]/.test(value)
  );
}
export function driveFormat(mime: string): string {
  return FILE_FORMATS[mime]?.label ?? "Unsupported format";
}

export async function downloadDriveFile(
  fileId: string,
  signal: AbortSignal
): Promise<File> {
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(fileId))
    throw new AvowDriveError("Choose a valid Drive file again.");
  const response = await request(avowDriveRoutes.download, signal, { fileId });
  const mime =
    response.headers
      .get("Content-Type")
      ?.split(";", 1)[0]
      .trim()
      .toLowerCase() ?? "";
  const format = FILE_FORMATS[mime];
  const limit =
    mime ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      ? 20 * 1024 * 1024
      : AVOW_DRIVE_MAX_BYTES;
  const sizeError =
    limit === AVOW_DRIVE_MAX_BYTES
      ? "Choose a file no larger than 50 MiB."
      : "Choose a DOCX file no larger than 20 MiB.";
  const reject = async (message: string): Promise<never> => {
    await response.body?.cancel().catch(() => undefined);
    throw new AvowDriveError(message);
  };
  if (!format)
    return reject(
      "This file format is unsupported. Choose a PDF, PNG, JPEG, DOCX, or Google Doc."
    );
  let name: string;
  try {
    name = decodeURIComponent(
      response.headers.get(AVOW_DRIVE_FILENAME_HEADER) ?? ""
    );
  } catch {
    return reject("Drive returned an invalid filename. Choose the file again.");
  }
  if (
    !validDriveFilename(name) ||
    !format.extensions.includes(name.split(".").pop()?.toLowerCase() ?? "")
  ) {
    return reject(
      "Drive returned an invalid filename or format. Choose the file again."
    );
  }
  const length = response.headers.get("Content-Length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) {
    return reject(sizeError);
  }
  if (!response.body)
    throw new AvowDriveError(
      "Drive returned an empty file. Choose the file again."
    );
  const reader = response.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let size = 0;
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      aborted(signal);
      const { done, value } = await reader.read();
      aborted(signal);
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => undefined);
        throw new AvowDriveError(sizeError);
      }
      chunks.push(value.slice().buffer as ArrayBuffer);
    }
    if (!size)
      throw new AvowDriveError(
        "Drive returned an empty file. Choose the file again."
      );
    return new File(chunks, name, { type: mime });
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

// Deliberately local interfaces: no Google SDK dependency or ambient window declaration.
interface DriveDocsView {
  setMode(mode: string): DriveDocsView;
  setMimeTypes(mimes: string): DriveDocsView;
  setIncludeFolders(include: boolean): DriveDocsView;
  setSelectFolderEnabled(enabled: boolean): DriveDocsView;
}
interface DrivePicker {
  setVisible(visible: boolean): void;
  dispose?(): void;
}
interface DrivePickerBuilder {
  addView(view: DriveDocsView): DrivePickerBuilder;
  setOAuthToken(token: string): DrivePickerBuilder;
  setDeveloperKey(key: string): DrivePickerBuilder;
  setAppId(id: string): DrivePickerBuilder;
  setOrigin(origin: string): DrivePickerBuilder;
  setCallback(callback: (data: unknown) => void): DrivePickerBuilder;
  build(): DrivePicker;
}
export interface DrivePickerApi {
  DocsView: new (id: string) => DriveDocsView;
  PickerBuilder: new () => DrivePickerBuilder;
  DocsViewMode: { LIST: string };
  ViewId: { DOCS: string };
  Action: { PICKED: string; CANCEL: string };
  Response: { ACTION: string; DOCUMENTS: string };
  Document: { ID: string; NAME: string };
}
interface PickerWindow {
  google?: { picker?: DrivePickerApi };
  gapi?: {
    load(
      name: "picker",
      options: {
        callback: () => void;
        onerror: () => void;
        timeout: number;
        ontimeout: () => void;
      }
    ): void;
  };
}
function pickerWindow(): PickerWindow {
  return window as unknown as PickerWindow;
}

/** Called only after the user's Choose from Drive click. No mount-time SDK work. */
export async function loadDrivePicker(
  signal: AbortSignal
): Promise<DrivePickerApi> {
  aborted(signal);
  const ready = pickerWindow().google?.picker;
  if (ready) return ready;
  return new Promise((resolve, reject) => {
    let settled = false;
    let owned = false;
    let script: HTMLScriptElement | null = null;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      script?.removeEventListener("load", load);
      script?.removeEventListener("error", fail);
      if (error) {
        if (owned) script?.remove();
        reject(error);
      } else {
        const api = pickerWindow().google?.picker;
        if (api) resolve(api);
        else
          reject(
            new AvowDriveError(
              "Google Picker is unavailable. Choose from Drive again."
            )
          );
      }
    };
    const abort = () => finish(new DOMException("Cancelled", "AbortError"));
    const fail = () =>
      finish(
        new AvowDriveError(
          "Google Picker could not load. Check your connection and choose from Drive again."
        )
      );
    const load = () => {
      if (settled || signal.aborted) return;
      const gapi = pickerWindow().gapi;
      if (!gapi) return fail();
      try {
        gapi.load("picker", {
          callback: () => finish(),
          onerror: fail,
          timeout: 15000,
          ontimeout: fail,
        });
      } catch {
        fail();
      }
    };
    const timer = setTimeout(fail, 20000); // A load deadline, never connection polling.
    signal.addEventListener("abort", abort, { once: true });
    if (pickerWindow().gapi) load();
    else {
      script = document.querySelector<HTMLScriptElement>(
        `script[src="${PICKER_SCRIPT}"]`
      );
      if (!script) {
        script = document.createElement("script");
        script.src = PICKER_SCRIPT;
        script.async = true;
        script.defer = true;
        script.referrerPolicy = "no-referrer";
        owned = true;
      }
      script.addEventListener("load", load, { once: true });
      script.addEventListener("error", fail, { once: true });
      if (owned) document.head.append(script);
    }
  });
}

export function pickedDriveFileId(
  data: unknown,
  api: DrivePickerApi
): string | null | undefined {
  const response = object(data);
  if (response[api.Response.ACTION] === api.Action.CANCEL) return null;
  if (response[api.Response.ACTION] !== api.Action.PICKED) return undefined;
  const docs = response[api.Response.DOCUMENTS];
  if (!Array.isArray(docs) || docs.length !== 1)
    throw new AvowDriveError("Choose one supported Drive file.");
  const doc = object(docs[0]);
  const id = doc[api.Document.ID];
  const name = doc[api.Document.NAME];
  if (
    typeof id !== "string" ||
    !/^[A-Za-z0-9_-]{1,200}$/.test(id) ||
    (name !== undefined && !validDriveFilename(name))
  ) {
    throw new AvowDriveError(
      "The selected Drive file is invalid. Choose the file again."
    );
  }
  // No Picker URL, thumbnail, MIME, token or callback name is used in a request.
  return id;
}

export async function chooseDriveFile(
  token: AvowDrivePickerToken,
  signal: AbortSignal
): Promise<string | null> {
  const api = await loadDrivePicker(signal);
  aborted(signal);
  if (token.expiresAt <= Date.now())
    throw new AvowDriveError(
      "Drive permission expired. Check connection and choose the file again."
    );
  return new Promise((resolve, reject) => {
    let picker: DrivePicker | undefined;
    let settled = false;
    const hide = () => {
      try {
        picker?.setVisible(false);
        picker?.dispose?.();
      } catch {
        /* SDK cleanup is best effort. */
      }
    };
    const finish = (id: string | null, error?: unknown) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", abort);
      hide();
      if (error) reject(error);
      else resolve(id);
    };
    const abort = () =>
      finish(null, new DOMException("Cancelled", "AbortError"));
    signal.addEventListener("abort", abort, { once: true });
    try {
      const view = new api.DocsView(api.ViewId.DOCS)
        .setMode(api.DocsViewMode.LIST)
        .setMimeTypes(AVOW_DRIVE_FILE_MIMES.join(","))
        .setIncludeFolders(false)
        .setSelectFolderEnabled(false);
      picker = new api.PickerBuilder()
        .addView(view)
        .setOAuthToken(token.accessToken)
        .setDeveloperKey(token.apiKey)
        .setAppId(token.appId)
        .setOrigin(window.location.origin)
        .setCallback(data => {
          if (settled || signal.aborted) return;
          try {
            const id = pickedDriveFileId(data, api);
            if (id !== undefined) finish(id);
          } catch (error) {
            finish(null, error);
          }
        })
        .build();
      if (settled || signal.aborted) hide();
      else picker.setVisible(true);
    } catch {
      finish(
        null,
        new AvowDriveError(
          "Google Picker could not open. Choose from Drive again."
        )
      );
    }
  });
}

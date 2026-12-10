import React, { useEffect, useId, useRef, useState } from "react";
import {
  chooseDriveFile,
  disconnectDrive,
  downloadDriveFile,
  driveErrorMessage,
  driveFormat,
  getDrivePickerToken,
  getDriveReadiness,
  startDriveConnection,
} from "@/lib/avowDrivePicker";
import type { AvowDriveReadiness } from "@shared/avowWorkspaceDrive";

export type CompanyAvowDriveImportProps = {
  disabled: boolean;
  onUpload: (files: File[]) => Promise<void>;
  /** Refresh saved files for inspection. A void result cannot clear an uncertain-upload fence. */
  onReload?: () => Promise<void>;
  /** Focus this section on first mount only; never opens Google or imports a file. */
  focusOnMount?: boolean;
};

type Work =
  | "readiness"
  | "connect"
  | "picker"
  | "download"
  | "disconnect"
  | "upload"
  | "reload";
type Operation = { controller: AbortController; epoch: number; kind: Work };
const buttonClass =
  "min-h-11 min-w-11 max-w-full whitespace-normal rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 dark:focus-visible:ring-offset-slate-900";

/** Import only. The owning editor retains its source/workflow until onUpload succeeds. */
export function CompanyAvowDriveImport({
  disabled,
  onUpload,
  onReload,
  focusOnMount = false,
}: CompanyAvowDriveImportProps) {
  const id = useId();
  const [readiness, setReadiness] = useState<AvowDriveReadiness | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [selected, setSelected] = useState<File | null>(null);
  const [message, setMessage] = useState("Checking Drive connection…");
  const [error, setError] = useState<string | null>(null);
  const [recovery, setRecovery] = useState(false);
  const recoveryRef = useRef(false);
  const active = useRef<Operation | null>(null);
  const epoch = useRef(0);
  const mounted = useRef(false);
  const popup = useRef<Window | null>(null);
  const section = useRef<HTMLElement | null>(null);
  const initialFocus = useRef(focusOnMount);
  const current = useRef({ disabled, onUpload, onReload });
  current.current = { disabled, onUpload, onReload };

  function closePopup() {
    try {
      popup.current?.close();
    } catch {
      /* The user may already have closed it. */
    }
    popup.current = null;
  }
  function isCurrent(op: Operation) {
    return (
      mounted.current &&
      (op.kind === "upload" || !current.current.disabled) &&
      epoch.current === op.epoch &&
      active.current === op &&
      current.current.onUpload === onUpload &&
      current.current.onReload === onReload &&
      !op.controller.signal.aborted
    );
  }
  function begin(next: Work): Operation | null {
    if (!mounted.current || current.current.disabled || active.current)
      return null;
    const op = {
      controller: new AbortController(),
      epoch: epoch.current,
      kind: next,
    };
    active.current = op;
    setWork(next);
    setError(null);
    return op;
  }
  function finish(op: Operation) {
    if (!isCurrent(op)) return;
    active.current = null;
    setWork(null);
  }
  function report(op: Operation, reason: unknown, fallback: string) {
    if (isCurrent(op)) {
      setError(driveErrorMessage(reason, fallback));
      setMessage("");
    }
  }

  async function checkConnection() {
    const op = begin("readiness");
    if (!op) return;
    setMessage("Checking Drive connection…");
    try {
      const state = await getDriveReadiness(op.controller.signal);
      if (!isCurrent(op)) return;
      setReadiness(state);
      if (!state.connected) setSelected(null);
      setMessage(
        state.configured
          ? state.connected
            ? "Drive connected. Choose one file to review."
            : "Drive is not connected. Grant permission in Google to choose a file."
          : "Setup required. Ask your administrator to configure Google Drive import."
      );
      if (state.connected) closePopup();
    } catch (reason) {
      if (isCurrent(op)) setReadiness(null);
      report(
        op,
        reason,
        "Could not check Drive connection. Try Check connection again."
      );
    } finally {
      finish(op);
    }
  }

  // Actor replacement/unmount always invalidates work, including an owning upload.
  // No Picker script, authorization popup, timer or polling is started here.
  useEffect(() => {
    mounted.current = true;
    epoch.current += 1;
    setReadiness(null);
    setSelected(null);
    setWork(null);
    setError(null);
    setMessage(
      disabled
        ? "Drive import is unavailable while the workspace is busy."
        : "Checking Drive connection…"
    );
    if (!disabled) void checkConnection();
    return () => {
      mounted.current = false;
      epoch.current += 1;
      active.current?.controller.abort();
      active.current = null;
      closePopup();
    };
    // Callback identity marks a replaced actor context; stale completions must not mutate it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onUpload, onReload]);

  useEffect(() => {
    if (disabled) {
      // state.upload marks the parent busy while awaiting this exact operation.
      // Preserve its known result; external busy transitions still cancel other work.
      if (active.current?.kind === "upload") return;
      active.current?.controller.abort();
      active.current = null;
      epoch.current += 1;
      closePopup();
      setReadiness(null);
      setSelected(null);
      setWork(null);
      setError(null);
      setMessage("Drive import is unavailable while the workspace is busy.");
    } else if (!active.current && !readiness) {
      void checkConnection();
    }
    // Recheck only on an explicit busy-to-ready transition, not on state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled]);

  useEffect(() => {
    if (initialFocus.current) section.current?.focus();
  }, []);

  async function connect() {
    if (!readiness?.configured || readiness.connected || recoveryRef.current)
      return;
    const op = begin("connect");
    if (!op) return;
    // Keep a usable WindowProxy, then sever opener before any remote navigation.
    // Using the noopener feature would return null even for an opened popup in many browsers.
    let permissionWindow: Window | null = null;
    try {
      closePopup();
      permissionWindow = window.open(
        "about:blank",
        "_blank",
        "popup,width=600,height=720"
      );
      if (!permissionWindow) throw new Error("popup blocked");
      permissionWindow.opener = null;
      if (permissionWindow.opener !== null) throw new Error("unsafe popup");
      popup.current = permissionWindow;
    } catch {
      try {
        permissionWindow?.close();
      } catch {
        /* No navigation has occurred. */
      }
      report(
        op,
        null,
        "Allow popups for this site, then choose Connect Google Drive again."
      );
      finish(op);
      return;
    }
    setMessage("Opening Google permission…");
    try {
      const authorizationUrl = await startDriveConnection(op.controller.signal);
      if (!isCurrent(op)) return;
      if (permissionWindow.closed) throw new Error("popup closed");
      permissionWindow.location.replace(authorizationUrl);
      setMessage(
        "Complete Google permission in the new window. Return here and press Check connection. If you cancel or deny permission, no file is imported."
      );
    } catch (reason) {
      if (isCurrent(op)) closePopup();
      report(
        op,
        reason,
        "Google permission did not open. Return here and check connection before reconnecting."
      );
    } finally {
      finish(op);
    }
  }

  async function choose() {
    if (!readiness?.connected || recoveryRef.current) return;
    const op = begin("picker");
    if (!op) return;
    setSelected(null);
    setMessage("Opening Google Picker…");
    try {
      const token = await getDrivePickerToken(op.controller.signal);
      if (!isCurrent(op)) return;
      const fileId = await chooseDriveFile(token, op.controller.signal);
      if (!isCurrent(op)) return;
      if (fileId === null) {
        setMessage(
          "File selection cancelled. Your current document is unchanged."
        );
        return;
      }
      setWork("download");
      setMessage("Downloading the selected file for review…");
      const file = await downloadDriveFile(fileId, op.controller.signal);
      if (!isCurrent(op)) return;
      setSelected(file);
      setMessage(
        "Review the filename, format, and size below. Import only when you are ready."
      );
    } catch (reason) {
      report(
        op,
        reason,
        "Could not prepare the selected file. Check connection and choose the file again."
      );
    } finally {
      finish(op);
    }
  }

  function cancel() {
    if (work !== "picker" && work !== "download") return;
    active.current?.controller.abort();
    active.current = null;
    epoch.current += 1;
    setWork(null);
    setSelected(null);
    setError(null);
    setMessage("File selection cancelled. Your current document is unchanged.");
  }

  async function importSelected() {
    if (!selected || !readiness?.connected || recoveryRef.current) return;
    const op = begin("upload");
    if (!op) return;
    const file = selected;
    // An upload cannot be safely aborted once the owning editor starts it.
    // Lock retries before calling it, including during actor/disabled replacement.
    recoveryRef.current = true;
    setRecovery(true);
    setSelected(null);
    setMessage("Importing selected file…");
    try {
      await onUpload([file]);
      if (!isCurrent(op)) return;
      recoveryRef.current = false;
      setRecovery(false);
      setMessage("File imported. Review it in the editor before continuing.");
    } catch {
      if (isCurrent(op)) {
        setMessage("");
        setError(
          "Import could not be confirmed. It may have been saved. Reload saved files and check for it before another import; do not retry the same upload."
        );
      }
    } finally {
      finish(op);
    }
  }

  async function reloadSaved() {
    if (!onReload || !recoveryRef.current) return;
    const op = begin("reload");
    if (!op) return;
    setMessage("Reloading saved files…");
    try {
      await onReload();
      if (!isCurrent(op)) return;
      setSelected(null);
      setMessage(
        "Saved-file refresh requested. Check for the previous import, then reload this workspace before importing again."
      );
    } catch {
      report(
        op,
        null,
        "Saved files could not be reloaded. Reload the workspace and check saved files before another import."
      );
    } finally {
      finish(op);
    }
  }

  async function disconnect() {
    if (!readiness?.connected || recoveryRef.current) return;
    const op = begin("disconnect");
    if (!op) return;
    setMessage("Disconnecting Drive…");
    try {
      await disconnectDrive(op.controller.signal);
      if (!isCurrent(op)) return;
      setReadiness({ configured: true, connected: false });
      setSelected(null);
      closePopup();
      setMessage("Drive disconnected. Existing workspace files are unchanged.");
    } catch (reason) {
      report(
        op,
        reason,
        "Could not confirm disconnection. Check connection again."
      );
    } finally {
      finish(op);
    }
  }

  const blocked = disabled || work !== null;
  return (
    <section
      ref={section}
      tabIndex={-1}
      className="min-w-0 max-w-full space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-help`}
      aria-busy={work !== null}
    >
      <h3 id={`${id}-title`} className="text-sm font-semibold">
        Import from Google Drive
      </h3>
      <p
        id={`${id}-help`}
        className="text-sm text-slate-600 dark:text-slate-300"
      >
        Choose one PDF, PNG, JPEG, DOCX, or Google Doc. PDF and images: up to 50
        MiB. DOCX: up to 20 MiB. Google Docs: PDF export up to 10 MiB. Review
        the imported document in the editor; DOCX fonts and layout can change.
      </p>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Google permission lets AvowPrint read the file you choose. Import does
        not sign, send, email, or notarize a document.
      </p>
      {message && (
        <p role="status" aria-live="polite" className="break-words text-sm">
          {message}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="break-words text-sm text-red-700 dark:text-red-300"
        >
          {error}
        </p>
      )}
      <div className="flex min-w-0 flex-wrap gap-2">
        <button
          type="button"
          className={buttonClass}
          disabled={blocked}
          onClick={() => void checkConnection()}
        >
          Check connection
        </button>
        {!readiness?.connected && (
          <button
            type="button"
            className={buttonClass}
            disabled={blocked || !readiness?.configured || recovery}
            onClick={() => void connect()}
          >
            Connect Google Drive
          </button>
        )}
        {readiness?.connected && (
          <>
            <button
              type="button"
              className={buttonClass}
              disabled={blocked || recovery}
              onClick={() => void choose()}
            >
              Import from Drive
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={blocked || recovery}
              onClick={() => void disconnect()}
            >
              Disconnect Drive
            </button>
          </>
        )}
        {(work === "picker" || work === "download") && (
          <button
            type="button"
            className={buttonClass}
            disabled={disabled}
            onClick={cancel}
          >
            Cancel selection
          </button>
        )}
      </div>
      {selected && !recovery && (
        <div
          className="min-w-0 space-y-3 rounded-md border border-slate-300 bg-white p-3 dark:border-slate-600 dark:bg-slate-800"
          aria-label="Selected file review"
        >
          <dl className="min-w-0 space-y-1 text-sm">
            <div>
              <dt className="font-medium">Filename</dt>
              <dd className="break-all" dir="auto">
                {selected.name}
              </dd>
            </div>
            <div>
              <dt className="font-medium">Format</dt>
              <dd>{driveFormat(selected.type)}</dd>
            </div>
            <div>
              <dt className="font-medium">Size</dt>
              <dd>
                {selected.size.toLocaleString()} bytes (
                {(selected.size / (1024 * 1024)).toFixed(2)} MiB)
              </dd>
            </div>
          </dl>
          <div className="flex min-w-0 flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass}
              disabled={blocked}
              onClick={() => void importSelected()}
            >
              Import selected file
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={blocked}
              onClick={() => {
                setSelected(null);
                setMessage(
                  "Selected file discarded. Your current document is unchanged."
                );
              }}
            >
              Discard selection
            </button>
          </div>
        </div>
      )}
      {recovery && work !== "upload" && (
        <div className="space-y-2 text-sm" role="note">
          <p>
            Check saved files and reload this workspace before importing again.
            The previous upload may already be saved.
          </p>
          {onReload ? (
            <button
              type="button"
              className={buttonClass}
              disabled={blocked}
              onClick={() => void reloadSaved()}
            >
              Reload saved files
            </button>
          ) : (
            <p>
              Reload this workspace and check the saved file list before another
              import.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

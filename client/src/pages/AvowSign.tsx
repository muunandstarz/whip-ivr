import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Download,
  FileSignature,
  Loader2,
  LockKeyhole,
  RefreshCw,
} from "lucide-react";
import DocgenPdfPreview from "@/components/DocgenPdfPreview";
import { trpc } from "@/lib/trpc";
import type { AvowField } from "@shared/avowprint";
import {
  AVOW_CONSENT,
  nativeTokenSchema,
  type AvowNativeSubmission,
  type AvowPublicRequest,
} from "@shared/avowprintNative";

const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} bg-violet-700 text-white hover:bg-violet-800`;
const secondary = `${button} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;
const input =
  "mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:opacity-60";
type Values = Record<string, string | boolean>;
type Capability = { token: string; generation: number };
type PdfState = {
  status: "loading" | "unavailable" | "ready";
  url?: string;
  completed: boolean;
};

/** Tokens are accepted only from the fragment, never search params or persistent storage. */
export function takeSigningToken(
  location: Pick<Location, "hash" | "pathname" | "search">,
  history: Pick<History, "replaceState" | "state">
): string | null {
  const fragment = location.hash;
  // Remove the whole fragment, including malformed invitations, before any request.
  if (fragment)
    history.replaceState(
      history.state,
      "",
      `${location.pathname}${location.search}`
    );
  const match = /^#token=([A-Za-z0-9_-]{43})$/.exec(fragment);
  const parsed = nativeTokenSchema.safeParse({ token: match?.[1] });
  return parsed.success ? parsed.data.token : null;
}

export function assignedSigningFields(request: AvowPublicRequest): AvowField[] {
  if (
    request.recipient.status === "cc" ||
    request.recipient.status === "waiting" ||
    !request.canSign
  )
    return [];
  return request.fields.filter(
    field => field.recipientId === request.recipient.id
  );
}

export function validateSigningEntries(
  fields: AvowField[],
  values: Values,
  adopted: Record<string, boolean>
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    // These are supplied by the server, not a client-controlled date or name binding.
    if (field.type === "date" || field.type === "name") continue;
    const value = values[field.id];
    const filled =
      field.type === "checkbox"
        ? value === true
        : typeof value === "string" && value.trim().length > 0;
    if (field.required && !filled)
      errors[field.id] =
        field.type === "checkbox"
          ? "This required box must be checked."
          : "Complete this required field.";
    else if (field.type === "signature" && filled && !adopted[field.id])
      errors[field.id] =
        "Confirm that you adopt this typed name as your signature.";
  }
  return errors;
}

export function signingValues(fields: AvowField[], values: Values): Values {
  return Object.fromEntries(
    fields
      .filter(field => field.type !== "name" && field.type !== "date")
      .filter(
        field =>
          typeof values[field.id] === "string" ||
          typeof values[field.id] === "boolean"
      )
      .map(field => [field.id, values[field.id]])
  );
}

/** This endpoint returns the original binary, never a provider URL or reconstructed PDF. */
export async function fetchSigningPdf(
  token: string,
  completed: boolean,
  signal: AbortSignal
): Promise<Blob> {
  const response = await fetch("/api/avowprint/sign/document", {
    method: "POST",
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/pdf",
    },
    body: JSON.stringify({ completed }),
  });
  if (
    !response.ok ||
    response.headers
      .get("content-type")
      ?.split(";", 1)[0]
      .trim()
      .toLowerCase() !== "application/pdf"
  )
    throw new Error("Document unavailable");
  return response.blob();
}

/** Public entry point. A new fragment immediately retires all work for the old identity. */
export default function AvowSign() {
  const [capability, setCapability] = useState<Capability | null>(null);
  const [captured, setCaptured] = useState(false);
  const memory = useRef<Capability | null>(null);
  const generation = useRef(0);
  const mounted = useRef(false);
  useEffect(() => {
    const previous = Array.from(
      document.querySelectorAll<HTMLMetaElement>('meta[name="referrer"]')
    ).map(meta => ({ meta, content: meta.getAttribute("content") }));
    const owned = previous.length ? null : document.createElement("meta");
    if (owned) {
      owned.name = "referrer";
      owned.content = "no-referrer";
      document.head.append(owned);
    }
    previous.forEach(({ meta }) => {
      meta.content = "no-referrer";
    });
    return () => {
      owned?.remove();
      previous.forEach(({ meta, content }) => {
        if (content === null) meta.removeAttribute("content");
        else meta.setAttribute("content", content);
      });
    };
  }, []);
  useEffect(() => {
    mounted.current = true;
    let lastLocation = "";
    const capture = (initial = false) => {
      if (!initial && window.location.href === lastLocation) return;
      // React StrictMode may re-run this effect after our own replaceState.
      const token =
        initial && !window.location.hash && memory.current
          ? memory.current.token
          : takeSigningToken(window.location, window.history);
      const next = token ? { token, generation: ++generation.current } : null;
      if (!next) generation.current++;
      memory.current = next;
      lastLocation = window.location.href;
      setCapability(next);
      setCaptured(true);
    };
    const onLocation = () => capture();
    capture(true);
    window.addEventListener("hashchange", onLocation);
    window.addEventListener("popstate", onLocation);
    return () => {
      mounted.current = false;
      generation.current++;
      window.removeEventListener("hashchange", onLocation);
      window.removeEventListener("popstate", onLocation);
    };
  }, []);
  return (
    <div className="min-h-screen bg-white text-slate-900 [color-scheme:light]">
      <header className="border-b border-slate-100 bg-white px-4 py-5 sm:px-8">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-teal-50 p-2.5 text-teal-700">
              <FileSignature aria-hidden="true" className="h-6 w-6" />
            </span>
            <div>
              <p className="text-xl font-bold tracking-tight">
                AvowPrint{" "}
                <span className="text-sm font-normal text-slate-500">
                  by Whip
                </span>
              </p>
              <p className="text-xs text-slate-500">
                Native electronic signing
              </p>
            </div>
          </div>
          <span className="flex items-center gap-1.5 text-xs text-slate-500">
            <LockKeyhole aria-hidden="true" className="h-3.5 w-3.5" />
            Private invitation
          </span>
        </div>
      </header>
      {!captured ? (
        <main className="mx-auto max-w-3xl px-5 py-14">
          <p role="status">Opening invitation…</p>
        </main>
      ) : !capability ? (
        <main className="mx-auto max-w-3xl px-5 py-14">
          <p className="text-xs font-semibold uppercase tracking-widest text-teal-700">
            Your invitation
          </p>
          <h1 className="mt-3 text-3xl font-semibold">
            Open your original signing link
          </h1>
          <p className="mt-4 leading-relaxed text-slate-600">
            This page needs the private link from your invitation email. It may
            be missing or invalid. No Whip account is needed.
          </p>
          <p className="mt-3 text-sm text-slate-500">
            For privacy, links are removed from the address bar after opening
            and are not saved in this browser. After a reload, reopen the
            original invitation.
          </p>
        </main>
      ) : (
        <SignerSession
          key={capability.generation}
          capability={capability}
          isCurrent={() =>
            mounted.current && generation.current === capability.generation
          }
        />
      )}
      <footer className="mx-auto max-w-7xl px-5 py-8 text-xs leading-relaxed text-slate-500">
        AvowPrint by Whip · Your invitation grants access to this document only.
        Keep the original invitation private.
      </footer>
    </div>
  );
}

function SignerSession({
  capability,
  isCurrent,
}: {
  capability: Capability;
  isCurrent: () => boolean;
}) {
  // No query: opening an invitation is an intentional public POST mutation.
  const { mutateAsync: open } = trpc.avowprintSigning.open.useMutation({
    retry: false,
    gcTime: 0,
  });
  const { mutateAsync: submit } = trpc.avowprintSigning.submit.useMutation({
    retry: false,
    gcTime: 0,
  });
  const { mutateAsync: decline } = trpc.avowprintSigning.decline.useMutation({
    retry: false,
    gcTime: 0,
  });
  const [request, setRequest] = useState<AvowPublicRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [openAttempt, setOpenAttempt] = useState(0);
  const [openError, setOpenError] = useState(false);
  const [values, setValues] = useState<Values>({});
  const [adopted, setAdopted] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [review, setReview] = useState(false);
  const [consent, setConsent] = useState(false);
  const [intent, setIntent] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"sign" | "decline" | null>(null);
  const [actionError, setActionError] = useState("");
  const [pdf, setPdf] = useState<PdfState | null>(null);
  const [pdfAttempt, setPdfAttempt] = useState(0);
  const [renderedPdf, setRenderedPdf] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const [now, setNow] = useState(Date.now);
  const alive = useRef(true);
  const actionLock = useRef(false);
  const renderedPdfRef = useRef<string | null>(null);
  const downloadLock = useRef(false);
  const controllers = useRef(new Set<AbortController>());
  const urls = useRef(new Set<string>());
  const current = useRef(isCurrent);
  current.current = isCurrent;
  const live = useCallback(() => alive.current && current.current(), []);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      controllers.current.forEach(controller => controller.abort());
      controllers.current.clear();
      urls.current.forEach(url => URL.revokeObjectURL(url));
      urls.current.clear();
    };
  }, []);
  useEffect(() => {
    let retired = false;
    setLoading(true);
    setOpenError(false);
    void open({ token: capability.token })
      .then(result => {
        if (!retired && live()) {
          setRequest(result);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!retired && live()) {
          setOpenError(true);
          setLoading(false);
        }
      });
    return () => {
      retired = true;
    };
  }, [open, capability.token, openAttempt, live]);
  useEffect(() => {
    if (!request) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [request?.expiresAt]);
  const expired = !!request && request.expiresAt <= now;
  const terminal =
    request?.status === "voided" || request?.status === "declined";
  const completed =
    request?.completed === true && request.status === "completed";
  const documentAllowed = !!request && !expired && !terminal;
  useEffect(() => {
    renderedPdfRef.current = null;
    setRenderedPdf(null);
    if (!documentAllowed) {
      setPdf(null);
      return;
    }
    let retired = false;
    let owned: string | undefined;
    const controller = new AbortController();
    controllers.current.add(controller);
    setPdf({ status: "loading", completed });
    void fetchSigningPdf(capability.token, completed, controller.signal)
      .then(blob => {
        if (retired || !live() || controller.signal.aborted) return;
        owned = URL.createObjectURL(blob);
        urls.current.add(owned);
        setPdf({ status: "ready", url: owned, completed });
      })
      .catch(() => {
        if (!retired && live() && !controller.signal.aborted)
          setPdf({ status: "unavailable", completed });
      })
      .finally(() => controllers.current.delete(controller));
    return () => {
      retired = true;
      controller.abort();
      controllers.current.delete(controller);
      if (owned && urls.current.delete(owned)) URL.revokeObjectURL(owned);
    };
  }, [capability.token, completed, documentAllowed, pdfAttempt, live]);

  const assigned = request ? assignedSigningFields(request) : [];
  const signed = request?.recipient.status === "signed";
  const canSign =
    !!request &&
    request.status === "active" &&
    request.canSign &&
    !signed &&
    !expired &&
    !terminal &&
    request.recipient.status !== "cc" &&
    request.recipient.status !== "waiting";
  const consentMatches = request?.consentText === AVOW_CONSENT;
  const sourceReady =
    pdf?.status === "ready" && !pdf.completed && renderedPdf === pdf.url;
  const onFirstPageRendered = useCallback(() => {
    if (live() && pdf?.url) {
      renderedPdfRef.current = pdf.url;
      setRenderedPdf(pdf.url);
    }
  }, [live, pdf?.url]);
  const onPreviewError = useCallback(() => {
    if (!live()) return;
    renderedPdfRef.current = null;
    setRenderedPdf(null);
    setReview(false);
    setConsent(false);
    setIntent(false);
    setPdf(previous =>
      previous
        ? { status: "unavailable", completed: previous.completed }
        : previous
    );
  }, [live]);
  const update = (id: string, value: string | boolean) => {
    setValues(previous => ({ ...previous, [id]: value }));
    setAdopted(previous => ({ ...previous, [id]: false }));
    setErrors(previous => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    setActionError("");
  };
  const reviewEntries = (event: React.FormEvent) => {
    event.preventDefault();
    if (
      !live() ||
      actionLock.current ||
      loading ||
      !canSign ||
      !sourceReady ||
      renderedPdfRef.current !== pdf?.url
    )
      return;
    const next = validateSigningEntries(assigned, values, adopted);
    setErrors(next);
    if (Object.keys(next).length) return;
    setReview(true);
    setConsent(false);
    setIntent(false);
    setActionError("");
  };
  const applyResult = (
    result: AvowPublicRequest,
    original: AvowPublicRequest
  ) => {
    if (
      result.id !== original.id ||
      result.recipient.id !== original.recipient.id ||
      result.sourceSha256 !== original.sourceSha256
    )
      throw new Error("Invitation changed");
    setRequest(result);
    setReview(false);
    setDeclining(false);
    setConsent(false);
    setIntent(false);
  };
  const signDocument = async () => {
    if (
      !live() ||
      actionLock.current ||
      !request ||
      loading ||
      request.expiresAt <= Date.now() ||
      !canSign ||
      !review ||
      !consent ||
      !intent ||
      !consentMatches ||
      renderedPdfRef.current !== pdf?.url ||
      !sourceReady
    )
      return;
    const next = validateSigningEntries(assigned, values, adopted);
    setErrors(next);
    if (Object.keys(next).length) {
      setReview(false);
      return;
    }
    actionLock.current = true;
    setBusy("sign");
    setActionError("");
    try {
      const submission: AvowNativeSubmission = {
        token: capability.token,
        sourceSha256: request.sourceSha256,
        consent: true,
        values: signingValues(assigned, values),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
      const result = await submit(submission);
      if (live()) applyResult(result, request);
    } catch {
      if (live())
        setActionError(
          "Your signature was not confirmed. Your entries are still here. Check the request status before trying again; the server decides whether a signature was recorded."
        );
    } finally {
      if (live()) {
        actionLock.current = false;
        setBusy(null);
      }
    }
  };
  const declineDocument = async () => {
    if (
      !live() ||
      actionLock.current ||
      loading ||
      !request ||
      request.expiresAt <= Date.now() ||
      !canSign ||
      !declining ||
      !reason.trim()
    )
      return;
    actionLock.current = true;
    setBusy("decline");
    setActionError("");
    try {
      const result = await decline({
        token: capability.token,
        reason: reason.trim(),
      });
      if (live()) applyResult(result, request);
    } catch {
      if (live())
        setActionError(
          "Declining was not confirmed. Your entries and reason have been kept. You can check the request status or try again."
        );
    } finally {
      if (live()) {
        actionLock.current = false;
        setBusy(null);
      }
    }
  };
  const download = async () => {
    if (
      !live() ||
      downloadLock.current ||
      !request ||
      request.expiresAt <= Date.now() ||
      !documentAllowed
    )
      return;
    downloadLock.current = true;
    setDownloading(true);
    setDownloadError(false);
    const controller = new AbortController();
    controllers.current.add(controller);
    try {
      const blob = await fetchSigningPdf(
        capability.token,
        completed,
        controller.signal
      );
      if (!live() || controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      urls.current.add(url);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `AvowPrint-${request.avowId.replace(/[^A-Za-z0-9_-]/g, "_")}-${completed ? "completed" : "original"}.pdf`;
      anchor.rel = "noopener noreferrer";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      // Allow the browser to consume the exact bytes, then retire this local URL.
      window.setTimeout(() => {
        if (urls.current.delete(url)) URL.revokeObjectURL(url);
      }, 1000);
    } catch {
      if (live() && !controller.signal.aborted) setDownloadError(true);
    } finally {
      controllers.current.delete(controller);
      if (live()) {
        downloadLock.current = false;
        setDownloading(false);
      }
    }
  };
  if (loading && !request)
    return (
      <main className="mx-auto max-w-7xl px-5 py-14">
        <p role="status" className="flex items-center gap-2 text-slate-600">
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          Opening your invitation…
        </p>
      </main>
    );
  if (!request)
    return (
      <main className="mx-auto max-w-3xl px-5 py-14">
        <h1 className="text-3xl font-semibold">Invitation unavailable</h1>
        {openError && (
          <p role="alert" className="my-4 text-slate-600">
            This signing link could not be opened. It may be invalid, expired,
            or no longer available. Ask the sender for help if it continues.
          </p>
        )}
        <button
          className={secondary}
          onClick={() => setOpenAttempt(value => value + 1)}
          disabled={loading}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Try opening again
        </button>
      </main>
    );
  const signedAt = request.recipient.signedAt;
  const dateValue =
    signedAt !== undefined && Number.isFinite(signedAt)
      ? new Date(signedAt).toISOString().slice(0, 10)
      : "Set by server when you sign (UTC)";
  const displayedValue = (field: AvowField) =>
    field.type === "name"
      ? request.recipient.name
      : field.type === "date"
        ? dateValue
        : field.type === "checkbox"
          ? values[field.id] === true
            ? "Checked"
            : "Not checked"
          : String(values[field.id] ?? "") || "Not provided";
  return (
    <main className="mx-auto max-w-7xl px-4 py-7 sm:px-8 sm:py-10">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">
            {completed ? "Completed document" : "Your document, your decision"}
          </p>
          <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">
            {request.title}
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            AvowID{" "}
            <span className="font-mono text-slate-700">{request.avowId}</span>
          </p>
        </div>
        <p className="text-sm text-slate-500">
          For{" "}
          <span className="font-medium text-slate-800">
            {request.recipient.name}
          </span>
          <span className="mt-1 block break-all text-xs">
            {request.recipient.email}
          </span>
        </p>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,390px)]">
        <section
          aria-label="Document review"
          className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-700">
              {completed ? "Completed PDF" : "Original PDF"}
            </h2>
            {documentAllowed && (
              <button
                className={`${secondary} min-h-9 px-3 py-1.5 text-xs`}
                onClick={() => void download()}
                disabled={downloading}
              >
                <Download aria-hidden="true" className="h-3.5 w-3.5" />
                {downloading
                  ? "Downloading…"
                  : completed
                    ? "Download completed PDF"
                    : "Download original PDF"}
              </button>
            )}
          </div>
          {downloadError && (
            <p role="alert" className="mb-3 text-sm text-red-700">
              The document could not be downloaded. No replacement PDF was
              generated. Try again or contact the sender.
            </p>
          )}
          {!documentAllowed ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
              The PDF is not available through this{" "}
              {expired ? "expired" : "closed"} invitation.
            </div>
          ) : pdf?.status === "ready" &&
            pdf.url &&
            pdf.completed === completed ? (
            <DocgenPdfPreview
              src={pdf.url}
              title={
                completed
                  ? "Completed signing document"
                  : "Document to review before signing"
              }
              allowDownload={false}
              onFirstPageRendered={onFirstPageRendered}
              onPreviewError={onPreviewError}
              className="h-[65vh] min-h-[360px] bg-white text-slate-900 lg:h-[76vh]"
            />
          ) : pdf?.status === "unavailable" ? (
            <div
              role="alert"
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-7 text-sm"
            >
              <h3 className="font-semibold">Document unavailable</h3>
              <p className="text-slate-600">
                The actual PDF could not be loaded. No placeholder document is
                shown. Signing is unavailable until the original can be
                retrieved.
              </p>
              <button
                className={secondary}
                onClick={() => setPdfAttempt(value => value + 1)}
              >
                Retry PDF
              </button>
            </div>
          ) : (
            <p
              role="status"
              className="flex items-center gap-2 p-8 text-sm text-slate-600"
            >
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              Loading the actual PDF…
            </p>
          )}
          <details className="mt-4 text-xs text-slate-500">
            <summary className="cursor-pointer focus-visible:ring-2 focus-visible:ring-violet-500">
              Document fingerprint & signing information
            </summary>
            <p className="mt-2">Original SHA-256</p>
            <p className="mt-1 break-all font-mono">{request.sourceSha256}</p>
            <p className="mt-2">
              {request.trust === "self-issued"
                ? "The document seal uses a self-issued certificate; it is not independently trusted by default."
                : "The document seal uses an organization-configured certificate. Certificate trust depends on your PDF reader."}
            </p>
            <p className="mt-2">
              This invitation authenticates access to the addressed email link,
              not independent legal identity. No public audit log is exposed
              here.
            </p>
          </details>
        </section>
        <aside
          aria-label="Signing details"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
        >
          {request.status === "voided" ? (
            <Status title="This request was voided">
              The sender has cancelled this request. You cannot sign it.
            </Status>
          ) : request.status === "declined" ? (
            <Status title="This request was declined">
              This signing request is closed. No further signatures can be
              submitted.
            </Status>
          ) : expired ? (
            <Status title="This invitation has expired">
              Ask the sender for a new invitation. Signing and document access
              are no longer available through this link.
            </Status>
          ) : completed || signed ? (
            <Status
              title={
                completed ? "Document completed" : "Your signature is recorded"
              }
              success
            >
              {signed && (
                <>
                  <p className="font-medium text-teal-800">
                    Electronically signed via AvowPrint
                  </p>
                  {signedAt !== undefined && Number.isFinite(signedAt) && (
                    <p className="mt-2">
                      Signed at{" "}
                      <time dateTime={new Date(signedAt).toISOString()}>
                        {new Date(signedAt).toLocaleString()}
                      </time>{" "}
                      <span className="text-xs">
                        ({Intl.DateTimeFormat().resolvedOptions().timeZone})
                      </span>
                    </p>
                  )}
                </>
              )}
              <p className="mt-3">
                {completed
                  ? "The completed PDF is available using the secure download button."
                  : "Other recipients or final document processing may still be pending. The PDF shown is the original; a completed PDF is not yet available."}
              </p>
            </Status>
          ) : request.status === "completing" ? (
            <Status title="Finalizing document">
              The server is preparing the completed document. It is not
              available for download yet. Check the request status in a moment.
            </Status>
          ) : request.recipient.status === "cc" ? (
            <Status title="A copy for your records">
              You are a copy-only recipient. There are no fields to complete and
              no signature is requested. The completed copy will be available
              after signing finishes.
            </Status>
          ) : !canSign ? (
            <Status
              title={
                request.recipient.status === "waiting"
                  ? "Waiting for your turn"
                  : "Signing is not available"
              }
            >
              {request.waitingFor.length
                ? `Waiting for ${request.waitingFor.join(", ")} before you can sign.`
                : "This invitation is not currently ready for a signature. The sender controls routing and availability."}
            </Status>
          ) : (
            <>
              <p className="text-xs font-semibold uppercase tracking-widest text-violet-700">
                {review ? "02 / Review & confirm" : "01 / Your assigned fields"}
              </p>
              <h2 className="mt-2 text-xl font-semibold">
                {review
                  ? "Ready to make it official?"
                  : "Review. Complete. Sign."}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                {review
                  ? "Check your entries against the PDF. Nothing is submitted until you select Sign document."
                  : "Read the complete PDF, then fill in only the fields assigned to you. Name and date fields are set by the server."}
              </p>
              {!consentMatches && (
                <p
                  role="alert"
                  className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
                >
                  The consent terms could not be verified. Signing is
                  unavailable. Contact the sender.
                </p>
              )}
              {!review ? (
                <form onSubmit={reviewEntries} noValidate className="mt-6">
                  <fieldset disabled={!!busy} className="space-y-5">
                    {assigned.map((field, index) => (
                      <div key={field.id}>
                        <label
                          htmlFor={`avow-field-${index}`}
                          className="block text-sm font-medium text-slate-800"
                        >
                          {field.label ||
                            `${field.type[0].toUpperCase()}${field.type.slice(1)}`}{" "}
                          <span className="font-normal text-slate-500">
                            · page {field.page}{" "}
                            {field.required ? "· required" : "· optional"}
                          </span>
                        </label>
                        {field.type === "checkbox" ? (
                          <div className="mt-2 flex items-center gap-2">
                            <input
                              id={`avow-field-${index}`}
                              type="checkbox"
                              checked={values[field.id] === true}
                              onChange={event =>
                                update(field.id, event.target.checked)
                              }
                              aria-required={field.required}
                              aria-invalid={!!errors[field.id]}
                              aria-describedby={
                                errors[field.id]
                                  ? `avow-error-${index}`
                                  : undefined
                              }
                              className="h-5 w-5 accent-violet-700 focus-visible:ring-2 focus-visible:ring-violet-500"
                            />
                            <span className="text-sm text-slate-600">
                              Check to confirm this field
                            </span>
                          </div>
                        ) : (
                          <input
                            id={`avow-field-${index}`}
                            type="text"
                            value={
                              field.type === "name"
                                ? request.recipient.name
                                : field.type === "date"
                                  ? dateValue
                                  : String(values[field.id] ?? "")
                            }
                            readOnly={
                              field.type === "name" || field.type === "date"
                            }
                            aria-required={field.required}
                            aria-invalid={!!errors[field.id]}
                            aria-describedby={`avow-hint-${index}${errors[field.id] ? ` avow-error-${index}` : ""}`}
                            maxLength={field.type === "text" ? 10000 : 256}
                            autoComplete="off"
                            spellCheck={false}
                            onChange={event =>
                              update(field.id, event.target.value)
                            }
                            className={`${input} ${field.type === "signature" ? "font-serif text-xl italic" : ""} ${field.type === "date" || field.type === "name" ? "bg-slate-50 text-slate-500" : ""}`}
                          />
                        )}
                        <p
                          id={`avow-hint-${index}`}
                          className="mt-1.5 text-xs text-slate-500"
                        >
                          {field.type === "signature"
                            ? "Type the name you intend to use as your electronic signature."
                            : field.type === "date"
                              ? "The authoritative signing date is assigned by the server in UTC, not your device clock."
                              : field.type === "name"
                                ? "Your name is supplied by the invitation and confirmed by the server."
                                : field.type === "initials"
                                  ? "Type your initials."
                                  : "This entry belongs to your assigned field on the PDF."}
                        </p>
                        {field.type === "signature" && (
                          <label className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-slate-600">
                            <input
                              type="checkbox"
                              checked={adopted[field.id] === true}
                              onChange={event => {
                                setAdopted(previous => ({
                                  ...previous,
                                  [field.id]: event.target.checked,
                                }));
                                setErrors(previous => {
                                  const next = { ...previous };
                                  delete next[field.id];
                                  return next;
                                });
                              }}
                              className="mt-0.5 h-4 w-4 shrink-0 accent-violet-700 focus-visible:ring-2 focus-visible:ring-violet-500"
                            />
                            I adopt this typed name as my electronic signature
                            for this field.
                          </label>
                        )}
                        {errors[field.id] && (
                          <p
                            id={`avow-error-${index}`}
                            role="alert"
                            className="mt-2 text-sm text-red-700"
                          >
                            {errors[field.id]}
                          </p>
                        )}
                      </div>
                    ))}
                    {!assigned.length && (
                      <p role="alert" className="text-sm text-amber-800">
                        No signing fields are assigned to you. Contact the
                        sender before continuing.
                      </p>
                    )}
                    <button
                      className={`${primary} w-full`}
                      type="submit"
                      disabled={
                        loading ||
                        !!busy ||
                        !sourceReady ||
                        !consentMatches ||
                        !assigned.length
                      }
                    >
                      Review your entries
                    </button>
                  </fieldset>
                </form>
              ) : (
                <div className="mt-5">
                  <dl className="space-y-3 rounded-xl bg-slate-50 p-4">
                    {assigned.map(field => (
                      <div key={field.id}>
                        <dt className="text-xs text-slate-500">
                          {field.label || field.type} · page {field.page}
                        </dt>
                        <dd
                          className={`mt-1 break-words text-sm ${field.type === "signature" ? "font-serif text-lg italic" : ""}`}
                        >
                          {displayedValue(field)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <fieldset disabled={!!busy} className="mt-5 space-y-4">
                    <legend className="mb-3 text-sm font-semibold">
                      Electronic records & signature consent
                    </legend>
                    <label className="flex items-start gap-3 text-sm leading-relaxed text-slate-600">
                      <input
                        id="avow-consent"
                        type="checkbox"
                        checked={consent}
                        onChange={event => setConsent(event.target.checked)}
                        className="mt-1 h-5 w-5 shrink-0 accent-violet-700 focus-visible:ring-2 focus-visible:ring-violet-500"
                      />
                      {AVOW_CONSENT}
                    </label>
                    <label className="flex items-start gap-3 text-sm leading-relaxed text-slate-700">
                      <input
                        id="avow-intent"
                        type="checkbox"
                        checked={intent}
                        onChange={event => setIntent(event.target.checked)}
                        className="mt-1 h-5 w-5 shrink-0 accent-violet-700 focus-visible:ring-2 focus-visible:ring-violet-500"
                      />
                      I intend to electronically sign this document as{" "}
                      {request.recipient.name}.
                    </label>
                    <p className="text-xs leading-relaxed text-slate-500">
                      Selecting Sign document submits your signature for this
                      exact document fingerprint. The server records the signing
                      time and determines whether submission is accepted.
                    </p>
                    <button
                      className={`${primary} w-full`}
                      type="button"
                      disabled={
                        loading ||
                        !!busy ||
                        declining ||
                        !consent ||
                        !intent ||
                        !sourceReady ||
                        !consentMatches
                      }
                      onClick={() => void signDocument()}
                    >
                      {busy === "sign" ? (
                        <>
                          <Loader2
                            aria-hidden="true"
                            className="h-4 w-4 animate-spin"
                          />
                          Submitting signature…
                        </>
                      ) : (
                        <>
                          <FileSignature
                            aria-hidden="true"
                            className="h-4 w-4"
                          />
                          Sign document
                        </>
                      )}
                    </button>
                    <button
                      className={`${secondary} w-full`}
                      type="button"
                      onClick={() => {
                        setReview(false);
                        setConsent(false);
                        setIntent(false);
                      }}
                    >
                      Back to your entries
                    </button>
                  </fieldset>
                </div>
              )}
              <div className="mt-6 border-t border-slate-100 pt-4">
                {!declining ? (
                  <button
                    type="button"
                    className="min-h-10 text-sm text-slate-500 underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-violet-500 disabled:opacity-50"
                    disabled={!!busy}
                    onClick={() => {
                      setDeclining(true);
                      setActionError("");
                    }}
                  >
                    I do not want to sign
                  </button>
                ) : (
                  <fieldset disabled={!!busy} className="space-y-3">
                    <legend className="mb-2 text-sm font-semibold">
                      Decline this request?
                    </legend>
                    <p className="text-xs leading-relaxed text-slate-500">
                      This closes the signing request. No signature will be
                      submitted by this action.
                    </p>
                    <label
                      htmlFor="avow-decline-reason"
                      className="block text-sm"
                    >
                      Reason (required)
                    </label>
                    <textarea
                      id="avow-decline-reason"
                      value={reason}
                      onChange={event => setReason(event.target.value)}
                      maxLength={1000}
                      rows={3}
                      className={input}
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={`${button} bg-red-50 text-red-700`}
                        disabled={loading || !!busy || !reason.trim()}
                        onClick={() => void declineDocument()}
                      >
                        {busy === "decline" ? "Declining…" : "Decline document"}
                      </button>
                      <button
                        type="button"
                        className={secondary}
                        onClick={() => setDeclining(false)}
                      >
                        Keep reviewing
                      </button>
                    </div>
                  </fieldset>
                )}
              </div>
            </>
          )}
          {actionError && (
            <p
              role="alert"
              className="mt-5 rounded-lg bg-red-50 p-3 text-sm leading-relaxed text-red-800"
            >
              {actionError}
            </p>
          )}
          {openError && (
            <p role="alert" className="mt-4 text-sm text-red-700">
              The latest request status could not be checked. Your entries are
              unchanged.
            </p>
          )}
          <div className="mt-6 border-t border-slate-100 pt-4">
            <button
              type="button"
              className="inline-flex min-h-10 items-center gap-2 text-xs text-slate-600 focus-visible:ring-2 focus-visible:ring-violet-500 disabled:opacity-50"
              disabled={loading || !!busy}
              onClick={() => setOpenAttempt(value => value + 1)}
            >
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
              {loading ? "Checking status…" : "Check request status"}
            </button>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              No Whip account is required. After leaving or reloading, reopen
              the original email invitation to return.
            </p>
          </div>
        </aside>
      </div>
    </main>
  );
}

function Status({
  title,
  children,
  success = false,
}: {
  title: string;
  children: React.ReactNode;
  success?: boolean;
}) {
  return (
    <section aria-live="polite">
      <span
        className={`mb-4 inline-flex rounded-full p-2.5 ${success ? "bg-teal-50 text-teal-700" : "bg-slate-100 text-slate-500"}`}
      >
        {success ? (
          <Check aria-hidden="true" className="h-5 w-5" />
        ) : (
          <FileSignature aria-hidden="true" className="h-5 w-5" />
        )}
      </span>
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-3 text-sm leading-relaxed text-slate-600">
        {children}
      </div>
    </section>
  );
}

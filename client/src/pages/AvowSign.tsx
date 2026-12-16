import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Download,
  FileSignature,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { AvowBrand } from "@/components/avowprint/AvowBrand";
import { AvowThemeToggle } from "@/components/avowprint/AvowThemeToggle";
import "@/components/avowprint/AvowTheme.css";
import {
  AvowDrawnSignaturePreview,
  AvowSignatureInput,
} from "@/components/avowprint/AvowSignatureInput";
import {
  AvowSignatureSetup,
  ownSignatureFields,
  nextOwnSignatureField,
  signatureTemplateError,
  ownInitialsFields,
  initialsTemplateError,
} from "@/components/avowprint/AvowSignatureSetup";
import { AVOW_TYPED_SIGNATURE_FONT_FAMILY } from "@/components/avowprint/avowTypedSignature";
import {
  isAvowDrawnSignature,
  parseAvowDrawnSignature,
} from "@shared/avowprintSignature";
import DocgenPdfPreview from "@/components/DocgenPdfPreview";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AvowSigningTimeoutError,
  AVOW_SUBMISSION_RESPONSE_MS,
  AVOW_STATUS_RESPONSE_MS,
  AVOW_DOCUMENT_RESPONSE_MS,
  withAvowSigningDeadline,
} from "@/lib/avowSigningDeadline";
import {
  avowOpeningFailure,
  recoverAvowOpening,
  type AvowOpeningFailure,
} from "@/lib/avowSigningAvailability";
import {
  AvowSigningOverlay,
  avowFieldLabel,
} from "@/components/avowprint/AvowSigningOverlay";
import { trpc } from "@/lib/trpc";
import type { AvowField } from "@shared/avowprint";
import {
  AVOW_CONSENT,
  nativeTokenSchema,
  type AvowNativeSubmission,
  type AvowPublicRequest,
} from "@shared/avowprintNative";

const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2457eb] focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} border border-transparent bg-[#2457eb] text-white shadow-sm hover:bg-blue-800`;
const secondary = `${button} border border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50`;
const input =
  "mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 shadow-xs placeholder:text-slate-400 focus-visible:border-[#2457eb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2457eb]/20 disabled:opacity-60";
type Values = Record<string, string | boolean>;
type Capability = { token: string; generation: number };
type SignatureTemplate = {
  value: string;
  initials: string;
  adopted: boolean;
  saved: boolean;
};
const emptyTemplate = (): SignatureTemplate => ({
  value: "",
  initials: "",
  adopted: false,
  saved: false,
});
const invitationIdentity = (request: AvowPublicRequest) =>
  JSON.stringify([request.id, request.recipient.id, request.sourceSha256]);
const agreementIdentity = (request: AvowPublicRequest) =>
  JSON.stringify([
    invitationIdentity(request),
    request.recipient.name,
    request.recipient.email,
    request.title,
    request.expiresAt,
    request.consentText,
  ]);
const writableField = (field: AvowField) =>
  field.type !== "name" && field.type !== "date";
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
    else if (isAvowDrawnSignature(value)) {
      try {
        if (field.type !== "signature")
          throw new Error("Signature field required");
        parseAvowDrawnSignature(value);
        if (!adopted[field.id])
          errors[field.id] =
            "Confirm that you adopt this drawing as your signature.";
      } catch {
        errors[field.id] =
          "Clear and redraw a complete signature, or choose Type signature.";
      }
    } else if (field.type === "initials" && typeof value === "string") {
      const error = initialsTemplateError(value, field.required);
      if (error) errors[field.id] = error;
    } else if (field.type === "signature" && filled && !adopted[field.id])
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
  const controller = new AbortController();
  const retire = () => controller.abort();
  signal.addEventListener("abort", retire, { once: true });
  try {
    return await withAvowSigningDeadline(
      async () => {
        const response = await fetch("/api/avowprint/sign/document", {
          method: "POST",
          credentials: "omit",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          signal: controller.signal,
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
      },
      AVOW_DOCUMENT_RESPONSE_MS,
      { signal, onTimeout: retire }
    );
  } finally {
    signal.removeEventListener("abort", retire);
    controller.abort();
  }
}

const safeEntryErrors = new Set([
  "Values must match only this signer's assigned frozen fields.",
  "Automatic identity and UTC date fields cannot be changed.",
  "Checkbox values must be booleans.",
  "Every required checkbox must be checked.",
  "Text values must be valid plain text.",
  "Complete every required assigned field.",
  "Drawn signatures are only accepted in assigned signature fields.",
  "Draw a valid bounded signature in the signing pad.",
  "Enter a typed name or text; image and remote signature inputs are not accepted.",
  "Typed signature name must be at most 256 characters.",
  "These entries cannot fit the frozen signing fields or use unsupported characters. Shorten the text/signature, or ask the sender to void and correct the field layout. No signature was recorded.",
  "These entries cannot fit the frozen signing fields or use unsupported characters. Adopt a shorter supported signature mark, draw it, or ask the sender to void and provide a larger box. No signature was recorded.",
]);
function knownEntryFailure(error: unknown): boolean {
  const failure = error as {
    message?: unknown;
    data?: { code?: unknown };
  } | null;
  return (
    failure?.data?.code === "BAD_REQUEST" &&
    typeof failure.message === "string" &&
    safeEntryErrors.has(failure.message)
  );
}
export function signingSubmissionError(error: unknown): string {
  const failure = error as {
    message?: unknown;
    data?: { code?: unknown };
  } | null;
  if (knownEntryFailure(error))
    return `${failure!.message} Your entries are still here. Correct them before submitting again.`;
  return "Your signature was not confirmed. Your entries are still here. Check the request status before trying again; the server decides whether a signature was recorded.";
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
    <div className="avow-sign flex min-h-screen flex-col bg-white font-sans text-slate-900 antialiased [color-scheme:light] [--background:#fff] [--foreground:#0f172a] [--border:#e2e8f0] [--muted:#f1f5f9] [--muted-foreground:#64748b] [--ring:#2457eb]">
      <header className="border-b border-slate-200 bg-white px-4 py-5 sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <AvowBrand publicMode />
          <div className="avow-sign__header-actions">
            <AvowThemeToggle />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:flex-col sm:items-end sm:gap-y-1.5">
            <span className="font-medium text-slate-700">
              Private invitation
            </span>
            <span className="text-slate-500">Native electronic signing</span>
            </div>
          </div>
        </div>
      </header>
      <div className="bg-slate-50 px-4 py-2 sm:px-8">
        <p className="mx-auto max-w-7xl text-xs leading-relaxed text-slate-500">
          AvowPrint by Whip · Your invitation grants access to this document
          only. Keep the original invitation private.
        </p>
      </div>
      {!captured ? (
        <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-14 sm:py-20">
          <p role="status" className="text-sm text-slate-600">
            Opening invitation…
          </p>
        </main>
      ) : !capability ? (
        <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-14 sm:py-20">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-700">
            Your invitation
          </p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">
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
  const { mutateAsync: check } = trpc.avowprintSigning.check.useMutation({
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
  const [openingFailure, setOpeningFailure] =
    useState<AvowOpeningFailure>("temporary");
  const latestRequest = useRef<AvowPublicRequest | null>(null);
  const requestIdentity = useRef<string | null>(null);
  const acceptedIdentity = useRef<string | null>(null);
  const loadingRef = useRef(true);
  const [values, setValues] = useState<Values>({});
  const [adopted, setAdopted] = useState<Record<string, boolean>>({});
  const [template, setTemplate] = useState<SignatureTemplate>(emptyTemplate);
  const templateRef = useRef(template);
  const [templateError, setTemplateError] = useState("");
  const [reuseRevision, setReuseRevision] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const entryRevision = useRef(0);
  const renderedRevision = entryRevision.current;
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [uniqueFieldId, setUniqueFieldId] = useState<string | null>(null);
  const [pendingFieldId, setPendingFieldId] = useState<string | null>(null);
  const documentHost = useRef<HTMLDivElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const focusSubmitAfterApply = useRef(false);
  const submissionPrompted = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [consent, setConsent] = useState(false);
  const [intent, setIntent] = useState(false);
  const consentRef = useRef(false);
  const intentRef = useRef(false);
  const [declining, setDeclining] = useState(false);
  const decliningRef = useRef(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"sign" | "decline" | null>(null);
  const [confirmingSubmission, setConfirmingSubmission] = useState(false);
  const [actionError, setActionError] = useState("");
  const [uncertainSubmission, setUncertainSubmission] = useState(false);
  const uncertainSubmissionRef = useRef(false);
  const [pdf, setPdf] = useState<PdfState | null>(null);
  const [pdfAttempt, setPdfAttempt] = useState(0);
  const [renderedPdf, setRenderedPdf] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const [now, setNow] = useState(Date.now);
  const alive = useRef(true);
  const actionLock = useRef(false);
  const renderedPdfRef = useRef<string | null>(null);
  const activePdfUrl = useRef<string | null>(null);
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
    loadingRef.current = true;
    setLoading(true);
    setOpenError(false);
    const controller = new AbortController();
    controllers.current.add(controller);
    void withAvowSigningDeadline(
      () =>
        latestRequest.current
          ? open({ token: capability.token })
          : recoverAvowOpening(
              () => open({ token: capability.token }),
              () => check({ token: capability.token }),
              controller.signal
            ),
      AVOW_STATUS_RESPONSE_MS,
      { signal: controller.signal, onTimeout: () => controller.abort() }
    )
      .then(result => {
        if (!retired && live()) {
          const identity = invitationIdentity(result);
          if (requestIdentity.current !== identity) {
            requestIdentity.current = identity;
            setValues({});
            setAdopted({});
            setErrors({});
            setSelectedFieldId(null);
            setEditorOpen(false);
            setPendingFieldId(null);
            activePdfUrl.current = null;
            renderedPdfRef.current = null;
            setRenderedPdf(null);
          }
          // Retain explicit agreements only for the same invitation, source, signer and terms.
          if (acceptedIdentity.current !== agreementIdentity(result)) {
            acceptedIdentity.current = agreementIdentity(result);
            submissionPrompted.current = false;
            focusSubmitAfterApply.current = false;
            templateRef.current = emptyTemplate();
            setTemplate(templateRef.current);
            setTemplateError("");
            setAdopted({});
            clearAgreements();
          }
          latestRequest.current = result;
          uncertainSubmissionRef.current = false;
          setUncertainSubmission(false);
          setActionError("");
          entryRevision.current++;
          setRequest(result);
          loadingRef.current = false;
          setLoading(false);
        }
      })
      .catch(error => {
        if (!retired && live()) {
          setOpeningFailure(avowOpeningFailure(error));
          setOpenError(true);
          loadingRef.current = false;
          setLoading(false);
        }
      })
      .finally(() => controllers.current.delete(controller));
    return () => {
      retired = true;
      controller.abort();
      controllers.current.delete(controller);
    };
  }, [open, check, capability.token, openAttempt, live]);
  useEffect(() => {
    if (!request) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [request?.expiresAt]);
  const expired = !!request && request.expiresAt <= now;
  useEffect(() => {
    if (!expired) return;
    templateRef.current = emptyTemplate();
    setTemplate(templateRef.current);
    setAdopted({});
    clearAgreements();
  }, [expired]);
  const terminal =
    request?.status === "voided" || request?.status === "declined";
  const completed =
    request?.completed === true && request.status === "completed";
  const documentAllowed = !!request && !expired && !terminal;
  useEffect(() => {
    activePdfUrl.current = null;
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
        activePdfUrl.current = owned;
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
  }, [
    capability.token,
    request?.id,
    request?.recipient.id,
    request?.sourceSha256,
    completed,
    documentAllowed,
    pdfAttempt,
    live,
  ]);

  const assigned = request ? assignedSigningFields(request) : [];
  const writable = assigned.filter(writableField);
  const signatures = request
    ? ownSignatureFields(assigned, request.recipient.id)
    : [];
  const initials = request
    ? ownInitialsFields(assigned, request.recipient.id)
    : [];
  const signed = request?.recipient.status === "signed";
  const overlayFields =
    request &&
    request.recipient.status !== "cc" &&
    request.recipient.status !== "waiting"
      ? request.fields.filter(
          field => field.recipientId === request.recipient.id
        )
      : [];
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
  const canEdit = () => {
    const active = latestRequest.current;
    return (
      live() &&
      !actionLock.current &&
      !loading &&
      !loadingRef.current &&
      canSign &&
      sourceReady &&
      !declining &&
      !decliningRef.current &&
      !!active &&
      active.expiresAt > Date.now() &&
      active.status === "active" &&
      active.canSign &&
      active.recipient.status !== "signed" &&
      active.recipient.status !== "waiting" &&
      active.recipient.status !== "cc" &&
      !!request &&
      active === request &&
      invitationIdentity(active) === invitationIdentity(request) &&
      renderedPdfRef.current !== null &&
      renderedPdfRef.current === pdf?.url &&
      activePdfUrl.current === pdf?.url
    );
  };
  const reviseEntries = () => {
    entryRevision.current++;
  };
  const clearAgreements = () => {
    consentRef.current = false;
    intentRef.current = false;
    setConsent(false);
    setIntent(false);
  };
  const acceptAgreements = (checked: boolean) => {
    if (!canEdit() || !consentMatches) return;
    consentRef.current = checked;
    intentRef.current = checked;
    setConsent(checked);
    setIntent(checked);
  };
  const setSignatureTemplate = (next: SignatureTemplate) => {
    templateRef.current = next;
    setTemplate(next);
    setTemplateError("");
    reviseEntries();
    setActionError("");
  };
  const changeTemplate = (value: string) => {
    if (!canEdit()) return;
    clearAgreements();
    setSignatureTemplate({
      ...templateRef.current,
      value,
      adopted: false,
      saved: false,
    });
  };
  const changeInitialsTemplate = (initials: string) => {
    if (!canEdit()) return;
    clearAgreements();
    setSignatureTemplate({
      ...templateRef.current,
      initials,
      adopted: false,
      saved: false,
    });
  };
  const adoptTemplate = (adopted: boolean) => {
    if (!canEdit() || !consentMatches) return;
    acceptAgreements(adopted);
    setSignatureTemplate({ ...templateRef.current, adopted, saved: false });
  };
  const editTemplate = () => {
    if (!canEdit()) return false;
    clearAgreements();
    setEditorOpen(false);
    setPendingFieldId(null);
    setSignatureTemplate({
      ...templateRef.current,
      adopted: false,
      saved: false,
    });
    return true;
  };
  const certifyTemplate = () => {
    if (
      !canEdit() ||
      (!signatures.length && !initials.length) ||
      !consentMatches ||
      uncertainSubmissionRef.current
    )
      return false;
    const selected = templateRef.current;
    const error = templateValidationError(selected);
    setTemplateError(error);
    if (error || !consentRef.current || !intentRef.current) return false;
    setSignatureTemplate({ ...selected, saved: true });
    return true;
  };
  const templateValidationError = (selected: SignatureTemplate) => {
    const signatureError = signatures.length
      ? signatureTemplateError(selected.value, true)
      : "";
    const initialsError = initials.length
      ? initialsTemplateError(
          selected.initials,
          initials.some(field => field.required)
        )
      : "";
    return (
      signatureError ||
      initialsError ||
      (selected.adopted
        ? ""
        : "Confirm that you adopt this as your electronic signature.")
    );
  };
  const freshSavedTemplate = () => {
    const selected = templateRef.current;
    if (
      !canEdit() ||
      uncertainSubmissionRef.current ||
      renderedRevision !== entryRevision.current ||
      !consentRef.current ||
      !intentRef.current ||
      !consentMatches ||
      !request ||
      acceptedIdentity.current !== agreementIdentity(request) ||
      !selected.saved ||
      templateValidationError(selected)
    )
      return null;
    return selected;
  };
  const applySavedFields = (fields: AvowField[], replace: boolean) => {
    const selected = freshSavedTemplate();
    if (!selected) return false;
    const targets = fields.filter(
      field =>
        (field.type === "signature" ||
          (field.type === "initials" && !!selected.initials.trim())) &&
        (replace ||
          typeof values[field.id] !== "string" ||
          !String(values[field.id]).trim())
    );
    if (!targets.length) return false;
    reviseEntries();
    focusSubmitAfterApply.current = true;
    setValues(previous => ({
      ...previous,
      ...Object.fromEntries(
        targets.map(field => [
          field.id,
          field.type === "initials" ? selected.initials : selected.value,
        ])
      ),
    }));
    setAdopted(previous => ({
      ...previous,
      ...Object.fromEntries(targets.map(field => [field.id, true])),
    }));
    setErrors(previous => {
      const next = { ...previous };
      targets.forEach(field => delete next[field.id]);
      return next;
    });
    setEditorOpen(false);
    setPendingFieldId(null);
    return true;
  };
  // Legacy all-signature replacement remains explicit and displays its replacement count.
  const applyTemplate = () => applySavedFields(signatures, true);
  const applyInitialsTemplate = () => applySavedFields(initials, false);
  const applyCombinedTemplate = () =>
    applySavedFields([...signatures, ...initials], false);
  const useSavedMark = (field: AvowField) => {
    const own = [...signatures, ...initials].find(own => own.id === field.id);
    if (!own) return;
    if (applySavedFields([own], true)) {
      setReuseRevision(previous => previous + 1);
      setActionError("");
    }
  };
  const adoptField = (field: AvowField, checked: boolean) => {
    if (
      !canEdit() ||
      !consentMatches ||
      !signatures.some(own => own.id === field.id)
    )
      return;
    reviseEntries();
    acceptAgreements(checked);
    setAdopted(previous => ({ ...previous, [field.id]: checked }));
    setErrors(previous => {
      const next = { ...previous };
      delete next[field.id];
      return next;
    });
  };
  const onFirstPageRendered = useCallback(() => {
    if (live() && pdf?.url && activePdfUrl.current === pdf.url) {
      renderedPdfRef.current = pdf.url;
      setRenderedPdf(pdf.url);
    }
  }, [live, pdf?.url]);
  const onPreviewError = useCallback(() => {
    if (!live() || !pdf?.url || activePdfUrl.current !== pdf.url) return;
    activePdfUrl.current = null;
    renderedPdfRef.current = null;
    setRenderedPdf(null);
    setEditorOpen(false);
    setPendingFieldId(null);
    setPdf(previous =>
      previous
        ? { status: "unavailable", completed: previous.completed }
        : previous
    );
  }, [live, pdf?.url]);
  const update = (id: string, value: string | boolean) => {
    if (!canEdit() || !writable.some(field => field.id === id)) return;
    reviseEntries();
    if (
      signatures.some(field => field.id === id) ||
      initials.some(field => field.id === id)
    )
      clearAgreements();
    if (initials.some(field => field.id === id)) {
      setSignatureTemplate({
        ...templateRef.current,
        adopted: false,
        saved: false,
      });
    }
    setValues(previous => ({ ...previous, [id]: value }));
    setAdopted(previous => ({ ...previous, [id]: false }));
    setErrors(previous => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    setActionError("");
  };
  const selectField = (field: AvowField) => {
    if (!canEdit() || !writableField(field)) return;
    const page = Array.from(
      documentHost.current?.querySelectorAll<HTMLElement>(
        "[data-pdf-page-host]"
      ) ?? []
    ).find(node => node.dataset.pdfPageHost === String(field.page));
    if (
      !page ||
      !assigned.some(assignedField => assignedField.id === field.id)
    ) {
      setActionError(
        "This field's PDF page is unavailable. Contact the sender before signing."
      );
      return;
    }
    reviseEntries();
    setSelectedFieldId(field.id);
    setUniqueFieldId(null);
    setEditorOpen(false);
    setPendingFieldId(field.id);
    returnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setActionError("");
    page?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };
  const nextSignature = () => {
    if (!canEdit() || !request) return;
    const next = nextOwnSignatureField(
      assigned,
      request.recipient.id,
      values,
      adopted,
      selectedFieldId
    );
    if (next) selectField(next);
  };
  useEffect(() => {
    if (
      !pendingFieldId ||
      !sourceReady ||
      !canSign ||
      loading ||
      busy ||
      declining
    )
      return;
    const node = documentHost.current;
    if (!node) return;
    const openWhenRendered = () => {
      if (!canEdit()) return false;
      const target = Array.from(
        node.querySelectorAll<HTMLElement>("[data-avow-field-target]")
      ).find(element => element.dataset.avowFieldTarget === pendingFieldId);
      if (!target) return false;
      target.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      returnFocus.current = target;
      setPendingFieldId(null);
      setEditorOpen(true);
      return true;
    };
    if (openWhenRendered()) return;
    const observer = new MutationObserver(() => {
      if (openWhenRendered()) observer.disconnect();
    });
    observer.observe(node, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [pendingFieldId, sourceReady, canSign, loading, busy, declining]);
  useEffect(() => {
    if (!canSign || loading || !sourceReady || declining) {
      setEditorOpen(false);
      setPendingFieldId(null);
    }
  }, [canSign, loading, sourceReady, declining]);
  const applyField = () => {
    const selected = writable.find(field => field.id === selectedFieldId);
    if (!selected || !canEdit()) return;
    reviseEntries();
    const next = validateSigningEntries([selected], values, adopted);
    setErrors(previous => {
      const remaining = { ...previous };
      delete remaining[selected.id];
      return { ...remaining, ...next };
    });
    if (!Object.keys(next).length) {
      focusSubmitAfterApply.current = true;
      setEditorOpen(false);
    }
  };
  useEffect(() => {
    if (
      !focusSubmitAfterApply.current ||
      submissionPrompted.current ||
      editorOpen ||
      !canSign ||
      !sourceReady ||
      !consent ||
      !intent ||
      Object.keys(validateSigningEntries(assigned, values, adopted)).length
    )
      return;
    focusSubmitAfterApply.current = false;
    submissionPrompted.current = true;
    submitButton.current?.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
    });
  }, [values, adopted, consent, intent, editorOpen, canSign, sourceReady]);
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
    latestRequest.current = result;
    setRequest(result);
    entryRevision.current++;
    clearAgreements();
    setEditorOpen(false);
    setPendingFieldId(null);
    decliningRef.current = false;
    setDeclining(false);
    setConsent(false);
    setIntent(false);
  };
  const signDocument = async () => {
    if (
      !canEdit() ||
      uncertainSubmissionRef.current ||
      !request ||
      loading ||
      request.expiresAt <= Date.now() ||
      !canSign ||
      renderedRevision !== entryRevision.current ||
      !consent ||
      !intent ||
      !consentRef.current ||
      !intentRef.current ||
      acceptedIdentity.current !== agreementIdentity(request) ||
      !consentMatches ||
      renderedPdfRef.current !== pdf?.url ||
      !sourceReady
    )
      return;
    const next = validateSigningEntries(assigned, values, adopted);
    setErrors(next);
    if (Object.keys(next).length) {
      const first = assigned.find(field => next[field.id]);
      if (first) selectField(first);
      return;
    }
    actionLock.current = true;
    setBusy("sign");
    setConfirmingSubmission(false);
    setActionError("");
    const controller = new AbortController();
    controllers.current.add(controller);
    try {
      const submission: AvowNativeSubmission = {
        token: capability.token,
        sourceSha256: request.sourceSha256,
        consent: true,
        values: signingValues(assigned, values),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
      const result = await withAvowSigningDeadline(
        () => submit(submission),
        AVOW_SUBMISSION_RESPONSE_MS,
        { signal: controller.signal }
      );
      if (live()) applyResult(result, request);
    } catch (error) {
      if (live()) {
        uncertainSubmissionRef.current = !knownEntryFailure(error);
        setUncertainSubmission(uncertainSubmissionRef.current);
        if (uncertainSubmissionRef.current && initials.length) {
          templateRef.current = {
            ...templateRef.current,
            adopted: false,
            saved: false,
          };
          setTemplate(templateRef.current);
        }
        if (error instanceof AvowSigningTimeoutError) {
          setConfirmingSubmission(true);
          try {
            const recorded = await withAvowSigningDeadline(
              () => open({ token: capability.token }),
              AVOW_STATUS_RESPONSE_MS,
              { signal: controller.signal }
            );
            if (live() && recorded.recipient.status === "signed") {
              applyResult(recorded, request);
              uncertainSubmissionRef.current = false;
              setUncertainSubmission(false);
              return;
            }
          } catch {
            // Status is inconclusive. Keep the replay lock and all entered values.
          }
        }
        if (live()) setActionError(signingSubmissionError(error));
      }
    } finally {
      controllers.current.delete(controller);
      if (live()) {
        actionLock.current = false;
        setConfirmingSubmission(false);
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
      <main className="mx-auto w-full max-w-7xl flex-1 px-5 py-14 sm:px-8">
        <p role="status" className="flex items-center gap-2 text-slate-600">
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          Opening your invitation…
        </p>
      </main>
    );
  if (!request)
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-14 sm:py-20">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {openingFailure === "invitation"
            ? "Invitation unavailable"
            : "Could not open your invitation"}
        </h1>
        {openError && (
          <p role="alert" className="my-5 leading-relaxed text-slate-600">
            {openingFailure === "invitation"
              ? "This private invitation is invalid, expired or revoked. Reopen the original email invitation; ask the sender for help if it continues."
              : openingFailure === "rate_limited"
                ? "AvowPrint has received too many status checks. Wait a minute, then try opening again. This does not mean your document was deleted."
                : "AvowPrint could not finish opening your document. The connection or service may have been interrupted; this does not mean the invitation expired or the document was deleted. Try opening again, or reopen the original email invitation."}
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
      : "Date at final signing";
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-7 sm:px-8 sm:py-10">
      <div
        data-avow-signing-heading
        className="mb-4 border-b border-slate-200 pb-4"
      >
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-700">
            {completed ? "Completed document" : "Your document"}
          </p>
          {canSign && (
            <button
              ref={submitButton}
              className={`${primary} shrink-0 px-3 text-xs sm:text-sm`}
              type="button"
              disabled={
                uncertainSubmission ||
                loading ||
                !!busy ||
                declining ||
                !sourceReady ||
                !consentMatches ||
                !consent ||
                !intent
              }
              onClick={() => void signDocument()}
            >
              {busy === "sign" ? (
                <>
                  <Loader2
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin"
                  />
                  {confirmingSubmission
                    ? "Checking signature status…"
                    : "Submitting signature…"}
                </>
              ) : (
                "Submit signature"
              )}
            </button>
          )}
        </div>
        <h1 className="mt-2 break-words text-xl font-semibold leading-tight tracking-tight text-slate-950 sm:text-3xl">
          {request.title}
        </h1>
        <p className="mt-2 min-w-0 text-xs text-slate-500">
          For{" "}
          <span className="break-words font-medium text-slate-800">
            {request.recipient.name}
          </span>
          <span className="ml-2 break-all text-xs">
            {request.recipient.email}
          </span>
        </p>
      </div>
      {canSign && (signatures.length > 0 || initials.length > 0) && (
        <AvowSignatureSetup
          key={agreementIdentity(request)}
          signerName={request.recipient.name}
          documentTitle={request.title}
          consentText={request.consentText}
          value={template.value}
          initials={template.initials}
          initialsFields={initials}
          adopted={template.adopted}
          saved={template.saved}
          count={signatures.length}
          remaining={
            !!nextOwnSignatureField(
              assigned,
              request.recipient.id,
              values,
              adopted,
              selectedFieldId
            )
          }
          replacing={
            signatures.filter(
              field =>
                typeof values[field.id] === "string" &&
                String(values[field.id]).trim()
            ).length
          }
          disabled={
            loading ||
            !!busy ||
            !sourceReady ||
            declining ||
            !canSign ||
            !consentMatches ||
            (initials.length > 0 && uncertainSubmission)
          }
          error={templateError}
          onChange={changeTemplate}
          onInitialsChange={changeInitialsTemplate}
          onAdopt={adoptTemplate}
          onEdit={editTemplate}
          onCertify={certifyTemplate}
          onApply={applyTemplate}
          onApplyInitials={applyInitialsTemplate}
          onApplyCombined={applyCombinedTemplate}
          onNext={nextSignature}
        />
      )}
      <div
        data-avow-document-grid
        className="flex flex-col gap-5 [&>section]:w-full"
      >
        <section aria-label="Signing details" className="min-w-0 space-y-3">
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
                signed ? "Your signature is recorded" : "Document completed"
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
              {uncertainSubmission && (
                <p className="mt-2 text-xs font-medium text-amber-800">
                  Submission outcome unconfirmed. Check request status before
                  trying again.
                </p>
              )}
              {(signatures.length === 0 ||
                (initials.length > 0 &&
                  !editorOpen &&
                  (!consent || !intent))) && (
                <fieldset
                  disabled={
                    loading ||
                    !!busy ||
                    !sourceReady ||
                    declining ||
                    !consentMatches
                  }
                  className="mt-3 space-y-2"
                >
                  <legend className="text-sm font-semibold">
                    Electronic records & signature consent
                  </legend>
                  <p
                    id="avow-records-disclosure"
                    className="text-xs leading-relaxed text-slate-700"
                  >
                    {AVOW_CONSENT}
                  </p>
                  <label className="flex items-start gap-2 text-sm text-slate-700">
                    <input
                      id="avow-consent"
                      type="checkbox"
                      checked={consent && intent}
                      onChange={event => acceptAgreements(event.target.checked)}
                      aria-describedby="avow-records-disclosure"
                      className="mt-0.5 h-4 w-4 shrink-0 accent-blue-700"
                    />
                    I agree to the electronic records disclosure above and
                    intend to electronically sign “{request.title}” as{" "}
                    {request.recipient.name} by submitting my assigned entries.
                  </label>
                </fieldset>
              )}
              {!consentMatches && (
                <p
                  role="alert"
                  className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
                >
                  The consent terms could not be verified. Signing is
                  unavailable. Contact the sender.
                </p>
              )}
              <details data-avow-signing-options>
                <summary className="min-h-11 cursor-pointer rounded py-3 text-xs font-medium text-slate-600 focus-visible:ring-2 focus-visible:ring-blue-700">
                  More options
                </summary>
                <div className="space-y-3">
                  <details className="mt-3">
                    <summary className="min-h-11 cursor-pointer rounded py-3 text-xs font-semibold text-slate-700 focus-visible:ring-2 focus-visible:ring-blue-700">
                      Your assigned fields
                    </summary>
                    <nav
                      aria-label="Your assigned fields"
                      className="mt-3 max-h-48 space-y-1 overflow-auto"
                    >
                      {writable.map(field => (
                        <button
                          key={field.id}
                          type="button"
                          aria-label={`Go to ${avowFieldLabel(field)} on page ${field.page}`}
                          disabled={
                            loading || !!busy || !sourceReady || declining
                          }
                          onClick={() => selectField(field)}
                          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-left text-xs text-slate-700 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:opacity-50"
                        >
                          <span className="min-w-0 break-words">
                            {avowFieldLabel(field)} · page {field.page}
                          </span>
                          <span
                            className={
                              errors[field.id]
                                ? "text-red-700"
                                : "shrink-0 text-slate-500"
                            }
                          >
                            {errors[field.id]
                              ? "Needs attention"
                              : field.type === "name" || field.type === "date"
                                ? "Automatic"
                                : validateSigningEntries(
                                      [field],
                                      values,
                                      adopted
                                    )[field.id]
                                  ? "Required"
                                  : values[field.id]
                                    ? "Ready"
                                    : "Optional"}
                          </span>
                        </button>
                      ))}
                    </nav>
                  </details>

                  <div className="border-t border-slate-200 pt-3">
                    {!declining ? (
                      <button
                        type="button"
                        className="min-h-10 rounded text-xs font-medium text-slate-600 underline decoration-slate-300 underline-offset-4 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2457eb] focus-visible:ring-offset-2 disabled:opacity-50"
                        disabled={!!busy}
                        onClick={() => {
                          if (
                            !live() ||
                            actionLock.current ||
                            loadingRef.current ||
                            !canSign ||
                            request.expiresAt <= Date.now()
                          )
                            return;
                          reviseEntries();
                          decliningRef.current = true;
                          if (initials.length) {
                            clearAgreements();
                            setSignatureTemplate({
                              ...templateRef.current,
                              adopted: false,
                              saved: false,
                            });
                          }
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
                            {busy === "decline"
                              ? "Declining…"
                              : "Decline document"}
                          </button>
                          <button
                            type="button"
                            className={secondary}
                            onClick={() => {
                              if (
                                !live() ||
                                actionLock.current ||
                                loadingRef.current ||
                                !canSign ||
                                request.expiresAt <= Date.now()
                              )
                                return;
                              decliningRef.current = false;
                              setDeclining(false);
                            }}
                          >
                            Keep reviewing
                          </button>
                        </div>
                      </fieldset>
                    )}
                  </div>
                  {!uncertainSubmission && !openError && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="inline-flex min-h-10 items-center gap-2 rounded text-xs font-medium text-slate-700 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2457eb] focus-visible:ring-offset-2 disabled:opacity-50"
                        disabled={loading || !!busy}
                        onClick={() => {
                          if (
                            !live() ||
                            actionLock.current ||
                            loadingRef.current
                          )
                            return;
                          loadingRef.current = true;
                          reviseEntries();
                          setOpenAttempt(value => value + 1);
                        }}
                      >
                        <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                        {loading ? "Checking status…" : "Check request status"}
                      </button>
                    </div>
                  )}
                </div>
              </details>
              <Dialog.Root
                open={
                  editorOpen && canSign && sourceReady && !loading && !declining
                }
                onOpenChange={setEditorOpen}
              >
                <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/40" />
                <Dialog.Content
                  className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl sm:p-6 [color-scheme:light]"
                  onCloseAutoFocus={event => {
                    event.preventDefault();
                    if (returnFocus.current?.isConnected)
                      returnFocus.current.focus({ preventScroll: true });
                  }}
                >
                  <Dialog.Title className="text-lg font-semibold">
                    {assigned.find(field => field.id === selectedFieldId)
                      ?.label || "Your assigned field"}
                  </Dialog.Title>
                  <Dialog.Description className="mt-2 text-sm text-slate-600">
                    Apply this field to see it on the PDF. Nothing is submitted
                    until you select Submit signature above the document.
                  </Dialog.Description>
                  <fieldset
                    disabled={
                      !!busy || !canSign || !sourceReady || loading || declining
                    }
                    className="mt-4 space-y-4"
                  >
                    {assigned.map((field, index) =>
                      writableField(field) && field.id === selectedFieldId ? (
                        <div key={field.id}>
                          <label
                            htmlFor={`avow-field-${index}`}
                            className="block break-words text-sm font-semibold leading-relaxed text-slate-800"
                          >
                            {field.label ||
                              `${field.type[0].toUpperCase()}${field.type.slice(1)}`}{" "}
                            <span className="text-xs font-normal text-slate-500">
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
                                className="h-5 w-5 shrink-0 accent-[#2457eb] focus-visible:ring-2 focus-visible:ring-[#2457eb] focus-visible:ring-offset-2"
                              />
                              <span className="text-sm text-slate-600">
                                Check to confirm this field
                              </span>
                            </div>
                          ) : field.type === "signature" ? (
                            <>
                              {template.saved &&
                                template.adopted &&
                                uniqueFieldId !== field.id && (
                                  <div className="mt-3 space-y-3">
                                    <p className="text-xs font-medium text-teal-800">
                                      Your certified signature
                                    </p>
                                    <div className="w-40 max-w-full overflow-hidden">
                                      {isAvowDrawnSignature(template.value) ? (
                                        <AvowDrawnSignaturePreview
                                          value={template.value}
                                        />
                                      ) : (
                                        <p
                                          className="break-words text-2xl"
                                          style={{
                                            fontFamily:
                                              AVOW_TYPED_SIGNATURE_FONT_FAMILY,
                                          }}
                                        >
                                          {template.value}
                                        </p>
                                      )}
                                    </div>
                                    {typeof values[field.id] === "string" &&
                                      !!String(values[field.id]).trim() &&
                                      values[field.id] !== template.value && (
                                        <p className="text-xs text-slate-600">
                                          Apply signature replaces the 1 entered
                                          value in this field only.
                                        </p>
                                      )}
                                    <button
                                      type="button"
                                      className={primary}
                                      onClick={() => useSavedMark(field)}
                                    >
                                      Apply signature
                                    </button>
                                    <button
                                      type="button"
                                      className={secondary}
                                      onClick={() => {
                                        if (canEdit())
                                          setUniqueFieldId(field.id);
                                      }}
                                    >
                                      Use a different signature
                                    </button>
                                  </div>
                                )}
                              {(!template.saved ||
                                !template.adopted ||
                                uniqueFieldId === field.id) && (
                                <AvowSignatureInput
                                  key={`${field.id}-${reuseRevision}`}
                                  id={`avow-field-${index}`}
                                  value={String(values[field.id] ?? "")}
                                  onChange={value => update(field.id, value)}
                                  required={field.required}
                                  invalid={!!errors[field.id]}
                                  describedBy={`avow-hint-${index}${errors[field.id] ? ` avow-error-${index}` : ""}`}
                                  disabled={
                                    !!busy ||
                                    !canSign ||
                                    !sourceReady ||
                                    loading ||
                                    declining
                                  }
                                />
                              )}
                            </>
                          ) : field.type === "initials" &&
                            template.saved &&
                            template.adopted &&
                            !!template.initials.trim() &&
                            uniqueFieldId !== field.id ? (
                            <div className="mt-3 space-y-3">
                              <p className="text-xs font-medium text-teal-800">
                                Your certified initials
                              </p>
                              <p
                                className="break-words text-3xl"
                                style={{
                                  fontFamily: AVOW_TYPED_SIGNATURE_FONT_FAMILY,
                                }}
                              >
                                {template.initials}
                              </p>
                              {typeof values[field.id] === "string" &&
                                !!String(values[field.id]).trim() &&
                                values[field.id] !== template.initials && (
                                  <p className="text-xs text-slate-600">
                                    Apply initials replaces the 1 entered value
                                    in this field only.
                                  </p>
                                )}
                              <button
                                type="button"
                                className={primary}
                                onClick={() => useSavedMark(field)}
                              >
                                Apply initials
                              </button>
                              <button
                                type="button"
                                className={secondary}
                                onClick={() => {
                                  if (canEdit()) setUniqueFieldId(field.id);
                                }}
                              >
                                Use different initials
                              </button>
                            </div>
                          ) : (
                            <input
                              id={`avow-field-${index}`}
                              type="text"
                              value={String(values[field.id] ?? "")}
                              aria-required={field.required}
                              aria-invalid={!!errors[field.id]}
                              aria-describedby={`avow-hint-${index}${errors[field.id] ? ` avow-error-${index}` : ""}`}
                              maxLength={field.type === "text" ? 10000 : 256}
                              autoComplete="off"
                              spellCheck={false}
                              onChange={event =>
                                update(field.id, event.target.value)
                              }
                              className={input}
                              style={
                                field.type === "initials"
                                  ? {
                                      fontFamily:
                                        AVOW_TYPED_SIGNATURE_FONT_FAMILY,
                                    }
                                  : undefined
                              }
                            />
                          )}
                          {!(
                            field.type === "signature" &&
                            template.saved &&
                            template.adopted &&
                            uniqueFieldId !== field.id
                          ) && (
                            <p
                              id={`avow-hint-${index}`}
                              className="mt-2 text-xs leading-relaxed text-slate-500"
                            >
                              {field.type === "signature"
                                ? "Type your name or draw the signature you intend to adopt. Your invitation identity is retained in either case."
                                : field.type === "date"
                                  ? "The authoritative signing date is assigned by the server in UTC, not your device clock."
                                  : field.type === "name"
                                    ? "Your name is supplied by the invitation and confirmed by the server."
                                    : field.type === "initials"
                                      ? "Type your initials."
                                      : "This entry belongs to your assigned field on the PDF."}
                            </p>
                          )}
                          {field.type === "signature" &&
                            (!template.saved ||
                              !template.adopted ||
                              uniqueFieldId === field.id) && (
                              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                                <p
                                  id={`avow-disclosure-${index}`}
                                  className="text-xs leading-relaxed text-slate-700"
                                >
                                  {AVOW_CONSENT}
                                </p>
                                <label className="mt-3 flex items-start gap-2.5 text-xs leading-relaxed text-slate-700">
                                  <input
                                    type="checkbox"
                                    checked={
                                      adopted[field.id] === true &&
                                      consent &&
                                      intent
                                    }
                                    onChange={event =>
                                      adoptField(field, event.target.checked)
                                    }
                                    aria-describedby={`avow-disclosure-${index}`}
                                    disabled={!consentMatches}
                                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#2457eb]"
                                  />
                                  <span>
                                    I agree to the electronic records disclosure
                                    above. I adopt this{" "}
                                    {isAvowDrawnSignature(values[field.id])
                                      ? "drawing"
                                      : "typed name"}{" "}
                                    as my electronic signature for this field
                                    and intend to electronically sign “
                                    {request.title}” as {request.recipient.name}
                                    .
                                  </span>
                                </label>
                              </div>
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
                      ) : null
                    )}
                    <div className="flex flex-wrap gap-2">
                      {!(
                        (assigned.find(field => field.id === selectedFieldId)
                          ?.type === "signature" ||
                          (assigned.find(field => field.id === selectedFieldId)
                            ?.type === "initials" &&
                            !!template.initials.trim())) &&
                        template.saved &&
                        template.adopted &&
                        uniqueFieldId !== selectedFieldId
                      ) && (
                        <button
                          type="button"
                          className={primary}
                          onClick={applyField}
                        >
                          Apply field
                        </button>
                      )}
                      <button
                        type="button"
                        className={secondary}
                        disabled={
                          !writable.some(
                            field => field.id === selectedFieldId
                          ) ||
                          writable.findIndex(
                            field => field.id === selectedFieldId
                          ) ===
                            writable.length - 1
                        }
                        onClick={() => {
                          const index = writable.findIndex(
                            field => field.id === selectedFieldId
                          );
                          const next = writable[index + 1];
                          if (next) selectField(next);
                        }}
                      >
                        Next field
                      </button>
                      <Dialog.Close asChild>
                        <button type="button" className={secondary}>
                          Back to document
                        </button>
                      </Dialog.Close>
                    </div>
                  </fieldset>
                </Dialog.Content>
              </Dialog.Root>
            </>
          )}
          {pendingFieldId && (
            <p role="status" className="mt-3 text-sm text-blue-800">
              Loading the selected PDF page before opening its field…
            </p>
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
          {(!canSign || uncertainSubmission || openError) && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="inline-flex min-h-10 items-center gap-2 rounded text-xs font-medium text-slate-700 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2457eb] focus-visible:ring-offset-2 disabled:opacity-50"
                disabled={loading || !!busy}
                onClick={() => {
                  if (!live() || actionLock.current || loadingRef.current)
                    return;
                  loadingRef.current = true;
                  reviseEntries();
                  setOpenAttempt(value => value + 1);
                }}
              >
                <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                {loading ? "Checking status…" : "Check request status"}
              </button>
            </div>
          )}
        </section>
        <section
          aria-label="Document review"
          className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <FileSignature
                aria-hidden="true"
                className="h-4 w-4 text-slate-500"
              />
              {completed ? "Completed PDF" : "Original PDF"}
            </h2>
            {documentAllowed && (
              <button
                className={`${secondary} min-h-10 px-3 py-2 text-xs`}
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
          <details className="mb-4 border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-500">
            <summary className="cursor-pointer rounded font-medium text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2457eb]">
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
          {!documentAllowed ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
              The PDF is not available through this{" "}
              {expired ? "expired" : "closed"} invitation.
            </div>
          ) : pdf?.status === "ready" &&
            pdf.url &&
            pdf.completed === completed ? (
            <div ref={documentHost} className="avow-sign__document">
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
                renderPageOverlay={
                  !completed
                    ? page => (
                        <AvowSigningOverlay
                          page={page}
                          fields={overlayFields}
                          recipientId={request.recipient.id}
                          values={values}
                          name={request.recipient.name}
                          date={dateValue}
                          interactive={
                            canSign &&
                            sourceReady &&
                            !loading &&
                            !busy &&
                            !declining
                          }
                          selectedFieldId={selectedFieldId}
                          errors={errors}
                          onSelectField={selectField}
                        />
                      )
                    : undefined
                }
                className="h-[65vh] min-h-[360px] rounded-lg border-slate-200 bg-slate-100 text-slate-900 lg:h-[76vh]"
              />
            </div>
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
        </section>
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
        className={`mb-4 inline-flex rounded-lg border p-2.5 ${success ? "border-teal-200 bg-teal-50 text-teal-700" : "border-slate-200 bg-slate-50 text-slate-500"}`}
      >
        {success ? (
          <Check aria-hidden="true" className="h-5 w-5" />
        ) : (
          <FileSignature aria-hidden="true" className="h-5 w-5" />
        )}
      </span>
      <h2 className="text-xl font-semibold tracking-tight text-slate-950">
        {title}
      </h2>
      <div className="mt-3 text-sm leading-relaxed text-slate-600">
        {children}
      </div>
    </section>
  );
}

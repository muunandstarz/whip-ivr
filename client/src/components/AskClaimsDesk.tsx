import { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Loader2, MessageCircle, Send } from "lucide-react";
import {
  CLAIMS_DESK_ASK_MAX_QUESTION,
  CLAIMS_DESK_ASK_STATES,
  claimsDeskAskInputSchema,
  type ClaimsDeskAskCitation,
  type ClaimsDeskAskInput,
  type ClaimsDeskAskResponse,
} from "@shared/claimsDeskAsk";

export type AskClaimsDeskProps = {
  triggerClassName?: string;
  compact?: boolean;
  iconOnly?: boolean;
  onOpen?: () => void;
};
type Scope = Pick<
  ClaimsDeskAskResponse["provenance"]["scope"],
  "kind" | "handlerId"
>;
const focus =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const field = `min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base text-foreground ${focus}`;
const internalPaths = new Set([
  "/reference-hub",
  "/kb/total-recon",
  "/kb/markets",
  "/kb/liability-guide",
  "/kb/denied-escalation",
  "/kb/reference-hub",
  "/kb/resources",
  "/call-tracking",
]);

/** Never turn model-authored text into links. Only known, server-expanded citations. */
export function safeClaimsDeskCitationHref(
  source: ClaimsDeskAskCitation
): string | null {
  if (!source.url || /[\u0000-\u0020\\]/.test(source.url)) return null;
  if (source.kind === "app_metrics" || source.kind === "internal_resource") {
    if (!source.url.startsWith("/") || source.url.startsWith("//")) return null;
    try {
      const parsed = new URL(source.url, "https://claims-desk.invalid");
      return parsed.origin === "https://claims-desk.invalid" &&
        internalPaths.has(parsed.pathname)
        ? source.url
        : null;
    } catch {
      return null;
    }
  }
  if (
    source.kind !== "verified_reference" ||
    !source.verifiedAt ||
    Number.isNaN(Date.parse(source.verifiedAt))
  )
    return null;
  try {
    const parsed = new URL(source.url);
    return ["http:", "https:"].includes(parsed.protocol) &&
      !parsed.username &&
      !parsed.password &&
      /(^|\.)gov$/i.test(parsed.hostname)
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

export function hasVerifiedClaimsDeskAnswer(
  result: ClaimsDeskAskResponse,
  scope: Scope
): boolean {
  const p = result?.provenance;
  const authorizedIds = p?.scope?.sourceHandlerIds;
  // The server owns alias resolution. Never infer it from names, shared Aircall IDs,
  // client input or a response's canonical ID alone; keep the keyed raw-scope boundary.
  const scopeMatches =
    p?.scope?.kind === scope.kind &&
    Array.isArray(authorizedIds) &&
    authorizedIds.every(id => Number.isSafeInteger(id) && id > 0) &&
    new Set(authorizedIds).size === authorizedIds.length &&
    (scope.kind === "all"
      ? scope.handlerId === null &&
        p.scope.handlerId === null &&
        authorizedIds.length === 0
      : Number.isSafeInteger(scope.handlerId) &&
        scope.handlerId! > 0 &&
        Number.isSafeInteger(p.scope.handlerId) &&
        p.scope.handlerId! > 0 &&
        authorizedIds.includes(p.scope.handlerId!) &&
        authorizedIds.includes(scope.handlerId!));
  return (
    !!result?.answer?.trim() &&
    p?.provider === "anthropic" &&
    /^claude-/.test(p.model) &&
    !!p.sourceBasis?.trim() &&
    p.humanReviewRequired === true &&
    !Number.isNaN(Date.parse(p.runAt)) &&
    !Number.isNaN(Date.parse(p.snapshotAt)) &&
    /^\d{4}-\d{2}-\d{2}$/.test(p.referenceDate) &&
    !Number.isNaN(Date.parse(p.referenceDate)) &&
    ["verified", "partial", "unavailable"].includes(p.referenceStatus) &&
    scopeMatches &&
    Array.isArray(result.citations) &&
    Array.isArray(result.uncertainty) &&
    Array.isArray(result.limitations)
  );
}

function currentCalendar() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find(part => part.type === "year")!.value;
  return {
    year,
    month: `${year}-${parts.find(part => part.type === "month")!.value}`,
  };
}

/** Keyed boundary prevents even one render of native-admin answers in a handler preview. */
export default function AskClaimsDesk(props: AskClaimsDeskProps) {
  const { user, loading } = useAuth();
  const { impersonating } = useImpersonation();
  const scope: Scope =
    user?.role === "admin" && !impersonating
      ? { kind: "all", handlerId: null }
      : {
          kind: "handler",
          handlerId: impersonating?.id ?? user?.handlerProfileId ?? null,
        };
  const scopeKey = `${user?.id ?? "signed-out"}:${user?.role ?? "none"}:${user?.handlerProfileId ?? "unlinked"}:${impersonating?.id ?? "native"}`;
  const scopeLabel = impersonating
    ? `Handler preview · ${impersonating.name}`
    : scope.kind === "all"
      ? "Admin view · all authorized records"
      : "Your handler view · authorized records only";
  return (
    <ScopedAskClaimsDesk
      key={scopeKey}
      {...props}
      scope={scope}
      scopeLabel={scopeLabel}
      canAsk={!!user && !loading}
    />
  );
}

function ScopedAskClaimsDesk({
  triggerClassName,
  compact = false,
  iconOnly = false,
  onOpen,
  scope,
  scopeLabel,
  canAsk,
}: AskClaimsDeskProps & { scope: Scope; scopeLabel: string; canAsk: boolean }) {
  // Scope is server-derived from authentication and the existing preview header.
  // The strict contract intentionally accepts no client handler ID, records or history.
  const mutation = trpc.claimsDeskAsk.ask.useMutation({
    retry: false,
    gcTime: 0,
  });
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [state, setState] = useState("");
  const [period, setPeriod] =
    useState<NonNullable<ClaimsDeskAskInput["period"]>>("month");
  const [calendar, setCalendar] = useState(currentCalendar);
  const [result, setResult] = useState<ClaimsDeskAskResponse | null>(null);
  const [phase, setPhase] = useState<"idle" | "running" | "success" | "error">(
    "idle"
  );
  const [message, setMessage] = useState("");
  const [answeredQuestion, setAnsweredQuestion] = useState("");
  const generation = useRef(0);
  const busy = useRef(false);
  const mounted = useRef(true);
  const openRef = useRef(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const request = {
    question: question.trim(),
    ...(state ? { state } : {}),
    period,
    ...(period === "month"
      ? { month: calendar.month }
      : ["q1", "q2", "q3", "q4", "h1", "h2", "ytd"].includes(period)
        ? { year: Number(calendar.year) }
        : {}),
  };
  const fingerprint = JSON.stringify(request);
  const currentFingerprint = useRef(fingerprint);
  currentFingerprint.current = fingerprint;
  const valid = claimsDeskAskInputSchema.safeParse(request).success;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current += 1;
      busy.current = false;
      mutation.reset();
    };
    // Cleanup only on this scope-bound component's unmount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function invalidate() {
    generation.current += 1;
    busy.current = false;
    setResult(null);
    setAnsweredQuestion("");
    setPhase("idle");
    setMessage("");
    mutation.reset();
  }
  function reset() {
    invalidate();
    setQuestion("");
    setState("");
    setPeriod("month");
    setCalendar(currentCalendar());
  }
  function changeOpen(next: boolean) {
    openRef.current = next;
    if (!next) reset();
    setOpen(next);
    if (next) onOpen?.();
  }
  function draft(text: string, selectedState?: string) {
    invalidate();
    setQuestion(text);
    if (selectedState !== undefined) setState(selectedState);
    textarea.current?.focus();
  }
  async function ask() {
    if (busy.current || !openRef.current || !canAsk || !valid) return;
    busy.current = true;
    const token = ++generation.current;
    const startedFingerprint = fingerprint;
    const startedQuestion = question.trim();
    const isCurrent = () =>
      mounted.current &&
      openRef.current &&
      token === generation.current &&
      currentFingerprint.current === startedFingerprint;
    setResult(null);
    setAnsweredQuestion("");
    setPhase("running");
    setMessage("Asking Claude… Waiting for a verified response.");
    try {
      const response = await mutation.mutateAsync(
        claimsDeskAskInputSchema.parse(request)
      );
      if (!isCurrent()) return;
      if (!hasVerifiedClaimsDeskAnswer(response, scope))
        throw new Error(
          "Claude provenance or the active record scope could not be verified."
        );
      setResult(response);
      setAnsweredQuestion(startedQuestion);
      setPhase("success");
      setMessage(
        "Claude response received. Review the sources and limitations before using it."
      );
    } catch (error) {
      if (!isCurrent()) return;
      const detail =
        error instanceof Error
          ? error.message
          : "The request could not be completed.";
      setResult(null);
      setPhase("error");
      setMessage(
        `${detail} No substitute answer was generated. Your draft is unchanged; retry explicitly or open the sources manually.`
      );
    } finally {
      if (isCurrent()) busy.current = false;
    }
  }
  const periodLabel =
    period === "month"
      ? `Month ${calendar.month || "not selected"}`
      : ["q1", "q2", "q3", "q4", "h1", "h2", "ytd"].includes(period)
        ? `${period.toUpperCase()} ${calendar.year || "not selected"}`
        : (
            {
              today: "Today",
              week: "Current week",
              "7d": "Last 7 days",
              "30d": "Last 30 days",
              all: "All retained history",
            } as Record<string, string>
          )[period];
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label="Ask Claims Desk"
          title={iconOnly ? "Ask Claims Desk" : undefined}
          className={cn(
            "min-h-11 w-full justify-start border-border bg-background px-3 text-foreground hover:bg-accent hover:text-accent-foreground",
            iconOnly && "min-w-11 justify-center px-0",
            focus,
            triggerClassName
          )}
        >
          <MessageCircle className="size-4" aria-hidden="true" />
          <span className={iconOnly ? "sr-only" : undefined}>{compact ? "Ask" : "Ask Claims Desk"}</span>
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden p-0 text-foreground sm:max-w-2xl"
        onOpenAutoFocus={event => {
          event.preventDefault();
          textarea.current?.focus();
        }}
      >
        <DialogHeader className="shrink-0 border-b border-border p-4 text-left">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle>Ask Claims Desk</DialogTitle>
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                className={`min-h-11 shrink-0 px-3 ${focus}`}
              >
                Close
              </Button>
            </DialogClose>
          </div>
          <DialogDescription>
            Ask Claude about authorized app data and supplied references.
            Nothing runs until you choose Ask Claude. Do not enter
            customer-identifying information.
          </DialogDescription>
        </DialogHeader>
        <div
          className="min-h-0 overflow-y-auto overscroll-contain p-4"
          data-ask-desk-scroll
        >
          <form
            onSubmit={event => {
              event.preventDefault();
              void ask();
            }}
            className="min-w-0 space-y-4"
          >
            <section
              aria-label="Question context"
              className="rounded-lg border border-border bg-muted p-3 text-muted-foreground"
            >
              <p className="text-sm font-medium text-foreground">
                {scopeLabel}
              </p>
              <p className="mt-1 text-xs leading-5">
                Public reference questions are available in handler view; hidden
                operational records are not. Each question is independent: no
                prior conversation is sent.
              </p>
              <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
                <label className="min-w-0 text-sm text-foreground">
                  State (optional)
                  <select
                    className={`${field} mt-1`}
                    value={state}
                    onChange={event => {
                      invalidate();
                      setState(event.target.value);
                    }}
                  >
                    <option value="">Not selected / unknown</option>
                    {CLAIMS_DESK_ASK_STATES.map(code => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-0 text-sm text-foreground">
                  Data period
                  <select
                    className={`${field} mt-1`}
                    value={period}
                    onChange={event => {
                      invalidate();
                      setPeriod(event.target.value as typeof period);
                    }}
                  >
                    {(
                      [
                        ["today", "Today"],
                        ["week", "Current week"],
                        ["7d", "Last 7 days"],
                        ["30d", "Last 30 days"],
                        ["month", "Calendar month"],
                        ["q1", "Q1"],
                        ["q2", "Q2"],
                        ["q3", "Q3"],
                        ["q4", "Q4"],
                        ["h1", "H1"],
                        ["h2", "H2"],
                        ["ytd", "Year to date"],
                        ["all", "All retained history"],
                      ] as const
                    ).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {period === "month" && (
                  <label className="min-w-0 text-sm text-foreground">
                    Calendar month
                    <input
                      type="month"
                      className={`${field} mt-1`}
                      min="1900-01"
                      max="9998-12"
                      value={calendar.month}
                      onChange={event => {
                        invalidate();
                        setCalendar(previous => ({
                          ...previous,
                          month: event.target.value,
                        }));
                      }}
                    />
                  </label>
                )}
                {["q1", "q2", "q3", "q4", "h1", "h2", "ytd"].includes(
                  period
                ) && (
                  <label className="min-w-0 text-sm text-foreground">
                    Calendar year
                    <input
                      type="number"
                      className={`${field} mt-1`}
                      min={1900}
                      max={9998}
                      step={1}
                      value={calendar.year}
                      onChange={event => {
                        invalidate();
                        setCalendar(previous => ({
                          ...previous,
                          year: event.target.value,
                        }));
                      }}
                    />
                  </label>
                )}
              </div>
              <p
                className="mt-3 break-words text-xs leading-5"
                id={`${id}-context`}
              >
                Before asking: state {state || "unknown"} · {periodLabel} ·
                calendar boundaries use America/New_York. Reference
                applicability and as-of dates are reported with the answer, not
                assumed from the data period.
              </p>
            </section>
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Suggested questions · fill the draft only
              </p>
              <div className="mt-2 flex flex-col gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className={`min-h-11 justify-start whitespace-normal text-left text-foreground ${focus}`}
                  onClick={() =>
                    draft("What's the TL tax percentage for GA?", "GA")
                  }
                >
                  What's the TL tax percentage for GA?
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className={`min-h-11 justify-start whitespace-normal text-left text-foreground ${focus}`}
                  onClick={() =>
                    draft(
                      "How many recorded inbound calls were unanswered in the selected period?"
                    )
                  }
                >
                  Unanswered calls in the selected period
                </Button>
              </div>
            </div>
            <label
              htmlFor={`${id}-question`}
              className="block text-sm font-medium"
            >
              Your question
            </label>
            <Textarea
              id={`${id}-question`}
              ref={textarea}
              value={question}
              maxLength={CLAIMS_DESK_ASK_MAX_QUESTION}
              rows={3}
              className="min-h-24 max-h-48 resize-y"
              aria-describedby={`${id}-context ${id}-help`}
              onChange={event => draft(event.target.value)}
              onKeyDown={event => {
                if (
                  event.key === "Enter" &&
                  (event.ctrlKey || event.metaKey) &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  void ask();
                }
              }}
              placeholder="Ask a data or reference question…"
            />
            <p
              id={`${id}-help`}
              className="text-xs leading-5 text-muted-foreground"
            >
              3–{CLAIMS_DESK_ASK_MAX_QUESTION.toLocaleString()} characters.
              Enter adds a line; Ctrl/⌘ + Enter asks. Editing context clears the
              previous answer. Answers are not saved to browser storage or a
              claim.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                disabled={!canAsk || !valid || phase === "running"}
                className={`min-h-11 ${focus}`}
              >
                {phase === "running" ? (
                  <Loader2
                    aria-hidden="true"
                    className="size-4 motion-safe:animate-spin"
                  />
                ) : (
                  <Send aria-hidden="true" className="size-4" />
                )}
                {phase === "running"
                  ? "Asking Claude…"
                  : phase === "error"
                    ? "Retry Ask Claude"
                    : "Ask Claude"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className={`min-h-11 text-foreground ${focus}`}
                onClick={() => {
                  reset();
                  textarea.current?.focus();
                }}
              >
                Reset
              </Button>
            </div>
          </form>
          <p
            role={phase === "error" ? "alert" : "status"}
            aria-live="polite"
            aria-atomic="true"
            className="mt-4 break-words text-sm leading-6"
          >
            {!canAsk
              ? "Sign in and wait for your current view to load before asking."
              : message ||
                "No answer yet. Choose a suggestion or write a question, confirm the context, then ask."}
          </p>
          {result && (
            <section
              aria-label="Claude answer"
              className="mt-4 min-w-0 select-text rounded-lg border border-border bg-card p-3 text-card-foreground"
            >
              <h3 className="font-semibold">
                Claude answer · human review required
              </h3>
              <p className="mt-2 break-words text-sm font-medium">
                Question: {answeredQuestion}
              </p>
              <div className="mt-3 whitespace-pre-wrap break-words text-sm leading-7">
                {result.answer}
              </div>
              <dl className="mt-4 space-y-2 break-words text-xs leading-5">
                <div>
                  <dt className="font-semibold">Provider / exact model</dt>
                  <dd>
                    {result.provenance.provider} · {result.provenance.model}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">Generated at</dt>
                  <dd>
                    <time dateTime={result.provenance.runAt}>
                      {result.provenance.runAt}
                    </time>
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">Data as of</dt>
                  <dd>
                    <time dateTime={result.provenance.snapshotAt}>
                      {result.provenance.snapshotAt}
                    </time>
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">
                    Reference date / status / state
                  </dt>
                  <dd>
                    {result.provenance.referenceDate} ·{" "}
                    {result.provenance.referenceStatus} ·{" "}
                    {result.provenance.state || "unknown"}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">Source basis</dt>
                  <dd>{result.provenance.sourceBasis}</dd>
                </div>
              </dl>
              {result.provenance.referenceStatus === "partial" && (
                <p className="mt-3 text-sm leading-6">
                  Partial reference audit as of{" "}
                  {result.provenance.referenceDate}; not complete certification
                  or live current-law verification. Verify transaction/loss-date
                  applicability and qualifications separately from the
                  operational data date.
                </p>
              )}
              {result.provenance.referenceStatus === "unavailable" && (
                <p className="mt-3 text-sm leading-6">
                  Verified reference evidence is unavailable for this context.
                  Do not treat an unknown state or missing source as a verified
                  tax percentage.
                </p>
              )}
              <h4 className="mt-4 text-sm font-semibold">Sources</h4>
              {result.citations.length ? (
                <ul className="mt-2 space-y-3 text-sm">
                  {result.citations.map((source, index) => {
                    const href = safeClaimsDeskCitationHref(source);
                    const external = !!href && /^https?:/.test(href);
                    return (
                      <li
                        key={`${source.sourceId}:${index}`}
                        className="min-w-0 break-words"
                      >
                        {href ? (
                          <a
                            href={href}
                            target={external ? "_blank" : undefined}
                            rel={external ? "noopener noreferrer" : undefined}
                            className={`inline-block min-h-11 py-2 text-primary underline underline-offset-4 ${focus}`}
                          >
                            {source.title}
                            {external ? " (opens in new tab)" : ""}
                          </a>
                        ) : (
                          <span>
                            {source.title} · source link unavailable or
                            unverified
                          </span>
                        )}
                        <p className="text-xs text-muted-foreground">
                          {source.sourceId} · {source.kind}
                          {source.verifiedAt
                            ? ` · verified ${source.verifiedAt}`
                            : ""}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  No verified citations were supplied. Verify manually; do not
                  infer a reference link.
                </p>
              )}
              <h4 className="mt-4 text-sm font-semibold">Uncertainty</h4>
              {result.uncertainty.length ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6">
                  {result.uncertainty.map((text, i) => (
                    <li key={i}>{text}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  No additional uncertainty was supplied; this is not a
                  guarantee of accuracy.
                </p>
              )}
              <h4 className="mt-4 text-sm font-semibold">Limitations</h4>
              {result.limitations.length ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6">
                  {result.limitations.map((text, i) => (
                    <li key={i}>{text}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  No additional limitations were supplied. Human verification is
                  still required.
                </p>
              )}
            </section>
          )}
          <nav
            aria-label="Manual source access"
            className="mt-4 border-t border-border pt-3"
          >
            <p className="text-xs leading-5 text-muted-foreground">
              Open app sources manually · these are navigation links, not an AI
              answer or verification of reference facts.
            </p>
            <div className="mt-1 flex flex-wrap gap-x-4">
              {[
                ["/reference-hub", "Reference Hub"],
                ["/kb/total-recon", "Total Recon references"],
                ["/call-tracking", "Call Tracking"],
              ].map(([href, label]) => (
                <a
                  key={href}
                  href={href}
                  className={`inline-flex min-h-11 items-center text-sm text-primary underline underline-offset-4 ${focus}`}
                >
                  {label}
                </a>
              ))}
            </div>
          </nav>
        </div>
      </DialogContent>
    </Dialog>
  );
}

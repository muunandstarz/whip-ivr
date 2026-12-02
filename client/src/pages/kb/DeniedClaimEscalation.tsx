import { useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Scale,
} from "lucide-react";
import { Link } from "wouter";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import DeniedEscalationAdvicePanel from "./DeniedEscalationAdvicePanel";
import {
  ATTORNEYS,
  CHECKLIST_REQUIRED,
  CHECKLIST_OBTAIN,
  CHECKLIST_OPTIONAL,
  DECISION_ROWS,
  DOI_LINKS,
  EMPTY_CONTEXT,
  EMPTY_MATRIX,
  resolveSourceMatrix,
  buildMatrixReview,
  buildSituationChecklist,
  type MatrixConditions,
  MARKETS,
  SITUATIONS,
  TEMPLATE_REFERENCES,
  buildAttorneyContact,
  buildReviewNotes,
  checklistReadiness,
  copyLocalText,
  filterAttorneys,
  matchesSearch,
  type ReviewContext,
} from "./deniedEscalationWorkflow";

const focusClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const buttonClass = `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground disabled:cursor-wait disabled:opacity-60 ${focusClass}`;
const fieldClass = `w-full min-w-0 min-h-11 rounded-lg border border-input bg-background px-3 py-2 text-base text-foreground ${focusClass}`;
const sectionClass =
  "min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5";

const GUIDANCE = [
  {
    id: "gates",
    title: "Threshold Gates",
    text: "Auto-Close Under $3,000 Cost of legal pursuit exceeds recovery. Close the file and absorb the loss. Weigh Recovery Odds $3,000 – $10,000 Escalation appropriate. Full checklist + roundtable required before any action. Full Escalation Eligible $10,000+ Legal involvement clearly justified including total loss claims. Proceed through full pathway.",
  },
  {
    id: "matrix",
    title: "Decision Matrix",
    text: DECISION_ROWS.flat().join(" "),
  },
  {
    id: "checklist",
    title: "Pre-Escalation Checklist",
    text: [
      ...CHECKLIST_REQUIRED,
      ...CHECKLIST_OBTAIN,
      ...CHECKLIST_OPTIONAL,
    ].join(" "),
  },
  {
    id: "workflow",
    title: "Step-by-Step Workflow",
    text: SITUATIONS.flatMap(item => [item.title, ...item.steps]).join(" "),
  },
  {
    id: "doi",
    title: "DOI Complaint Links",
    text:
      DOI_LINKS.map(item => `${item.state} ${item.code}`).join(" ") +
      " Log DOI filing in the claim after submission.",
  },
  {
    id: "litigation",
    title: "Litigation & Suit Referral",
    text: "Before Filing Suit — Evaluate Total recovery amount — is it worth it? Strength of evidence Filing costs versus expected recovery Collectability of judgment Pre-Suit Requirement Issue a formal Notice of Intent to File Suit with 10–14 day deadline. If no resolution → send suit referral package to outside counsel. Suit Referral Package Must Include Full demand package (liability analysis, police report, photos, estimate/invoice, proof of payment) Clear written liability summary (date/time/location, factual accident summary, legal theory) Summary of all contact attempts with adverse carrier Copies of all communications to/from adverse carrier Copy of denial letter or documentation of non-response Statute of limitations reviewed and confirmed The referral summary must be concise, organized, and litigation-ready.",
  },
  {
    id: "attorneys",
    title: "Retained Attorneys",
    text:
      ATTORNEYS.map(item => Object.values(item).flat().join(" ")).join(" ") +
      " Engage only after supervisor approval and after Templates 1–3 have been sent without resolution. Confirm direct contact details before a retention letter is sent. Firm information is from the original Knowledge Base and should be verified before engagement.",
  },
  {
    id: "review",
    title: "Context & Template References",
    text:
      "Local review notes context claim reference third-party carrier market situation template " +
      TEMPLATE_REFERENCES.map(item => item.label).join(" "),
  },
];

function Accordion({
  id,
  title,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <h3>
        <button
          type="button"
          id={`${id}-trigger`}
          aria-expanded={open}
          aria-controls={`${id}-content`}
          onClick={onToggle}
          className={`flex min-h-11 w-full items-center justify-between gap-3 bg-muted px-4 py-3 text-left text-sm font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground ${focusClass}`}
        >
          <span>{title}</span>
          {open ? (
            <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
        </button>
      </h3>
      <div
        id={`${id}-content`}
        role="region"
        aria-labelledby={`${id}-trigger`}
        hidden={!open}
        className="space-y-3 bg-background px-4 py-3 text-sm leading-6 text-foreground"
      >
        {children}
      </div>
    </div>
  );
}

export default function DeniedClaimEscalation() {
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [context, setContext] = useState<ReviewContext>({ ...EMPTY_CONTEXT });
  const [templateId, setTemplateId] = useState("");
  const [matrix, setMatrix] = useState<MatrixConditions>({ ...EMPTY_MATRIX });
  const [query, setQuery] = useState("");
  const [attorneyQuery, setAttorneyQuery] = useState("");
  const [openSituations, setOpenSituations] = useState<Set<string>>(new Set());
  const [resetPending, setResetPending] = useState(false);
  const [copyState, setCopyState] = useState<{
    phase: "idle" | "copying" | "success" | "error";
    message: string;
    text: string;
  }>({ phase: "idle", message: "", text: "" });
  const searchRef = useRef<HTMLInputElement>(null);
  const attorneySearchRef = useRef<HTMLInputElement>(null);
  const contextRef = useRef<HTMLInputElement>(null);
  const copyGeneration = useRef(0);
  const copyingRef = useRef(false);
  const readiness = checklistReadiness(checked);
  const reviewNotes = buildReviewNotes(context, checked, templateId);
  const matrixResult = resolveSourceMatrix(matrix, checked);
  const matches = GUIDANCE.filter(item =>
    matchesSearch(`${item.title} ${item.text}`, query)
  );
  const attorneys = filterAttorneys(attorneyQuery, context.market);
  const doiLinks = DOI_LINKS.filter(
    item => !context.market || item.code === context.market
  );
  const hasWork =
    checked.size > 0 ||
    Object.values(context).some(Boolean) ||
    Object.values(matrix).some(Boolean) ||
    !!templateId;

  const clearCopyFeedback = () => {
    copyGeneration.current += 1;
    copyingRef.current = false;
    setCopyState({ phase: "idle", message: "", text: "" });
  };
  const updateContext = (key: keyof ReviewContext, value: string) => {
    setContext(prev => ({ ...prev, [key]: value }));
    clearCopyFeedback();
  };
  const toggle = (item: string) => {
    setChecked(prev => {
      const next = new Set(prev);
      next.has(item) ? next.delete(item) : next.add(item);
      return next;
    });
    clearCopyFeedback();
  };
  const jumpTo = (id: string) => {
    // Guidance stays available even when search narrows the section index.
    if (id === "workflow")
      setOpenSituations(new Set(SITUATIONS.map(item => item.id)));
    const target = document.getElementById(`escalation-${id}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "start" });
  };
  const selectSituation = (value: string) => {
    updateContext("situation", value);
    if (value) setOpenSituations(prev => new Set([...Array.from(prev), value]));
  };
  const copy = async (text: string) => {
    if (copyingRef.current) return;
    copyingRef.current = true;
    const generation = ++copyGeneration.current;
    setCopyState({ phase: "copying", message: "Copying to clipboard…", text });
    const result = await copyLocalText(text, navigator.clipboard);
    if (generation !== copyGeneration.current) return;
    copyingRef.current = false;
    setCopyState({
      phase: result.ok ? "success" : "error",
      message: result.message,
      text,
    });
  };
  const reset = () => {
    setChecked(new Set());
    setContext({ ...EMPTY_CONTEXT });
    setTemplateId("");
    setMatrix({ ...EMPTY_MATRIX });
    setQuery("");
    setAttorneyQuery("");
    setOpenSituations(new Set());
    setResetPending(false);
    clearCopyFeedback();
    contextRef.current?.focus();
  };
  const heading = (id: string, title: string) => (
    <h2
      id={`escalation-${id}`}
      tabIndex={-1}
      className={`mb-3 scroll-mt-5 rounded text-lg font-semibold ${focusClass}`}
    >
      {title}
    </h2>
  );
  const checklist = (items: readonly string[], optional = false) => (
    <div className="space-y-1">
      {items.map(item => (
        <label
          key={item}
          className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg px-2 py-2 text-sm leading-6 hover:bg-muted"
        >
          <input
            type="checkbox"
            checked={checked.has(item)}
            onChange={() => toggle(item)}
            className={`mt-1 h-5 w-5 shrink-0 accent-primary ${focusClass}`}
          />
          <span>
            {item}
            {optional && (
              <span className="ml-2 text-xs font-medium text-muted-foreground">
                OPTIONAL
              </span>
            )}
          </span>
        </label>
      ))}
    </div>
  );

  return (
    <WhipLayout>
      <ResourcePageFrame
        title="Denied Claim Escalation"
        icon={Scale}
        className="max-w-6xl"
        description="Process framework for pursuing recovery on claims denied by third-party carriers where our driver is confirmed not at fault."
        actions={
          <button
            type="button"
            className={buttonClass}
            disabled={
              !hasWork && !query && !attorneyQuery && !openSituations.size
            }
            onClick={() => setResetPending(true)}
          >
            Reset local work
          </button>
        }
      >
        <aside className="flex gap-3 rounded-xl border border-border bg-muted p-4 text-muted-foreground">
          <AlertTriangle
            className="mt-1 h-5 w-5 shrink-0 text-foreground"
            aria-hidden="true"
          />
          <p className="text-sm leading-6">
            <strong className="text-foreground">
              Why this process exists:
            </strong>{" "}
            When a third-party carrier denies a legitimate claim, Whip has legal
            standing to pursue recovery. This is not automatic — it requires
            documentation, a supervisor decision, and a sequenced approach.
            Skipping steps wastes time and weakens the position. Every
            escalation must be approved before it happens. Whip is not a member
            of ARB.
          </p>
        </aside>

        {resetPending && (
          <div role="alert" className={sectionClass}>
            <h2 className="font-semibold">Reset this local review?</h2>
            <p className="mt-1 text-sm leading-6">
              This clears context fields, checklist confirmations, template
              selection, searches, and copy feedback on this page only. It does
              not change any claim record.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={buttonClass} onClick={reset}>
                Confirm reset
              </button>
              <button
                type="button"
                className={buttonClass}
                onClick={() => setResetPending(false)}
              >
                Keep local work
              </button>
            </div>
          </div>
        )}

        <section aria-labelledby="escalation-find" className={sectionClass}>
          <h2 id="escalation-find" className="font-semibold">
            Find guidance quickly
          </h2>
          <label
            htmlFor="escalation-search"
            className="mt-3 block text-sm font-medium"
          >
            Search guidance and contacts
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              ref={searchRef}
              type="search"
              id="escalation-search"
              className={`${fieldClass} flex-1 basis-48`}
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Escape") setQuery("");
              }}
              aria-describedby="escalation-search-help escalation-results"
              placeholder="Try police report, deadline, or Lapidus"
            />
            {query && (
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
              >
                Clear guidance search
              </button>
            )}
          </div>
          <p
            id="escalation-search-help"
            className="mt-2 text-sm leading-6 text-muted-foreground"
          >
            Search narrows these section shortcuts, not your checklist or
            entered context. All guidance remains below. Escape clears the
            search.
          </p>
          <p
            id="escalation-results"
            role="status"
            className="mt-2 text-sm font-medium"
          >
            {matches.length
              ? `${matches.length} of ${GUIDANCE.length} sections ${query.trim() ? "match your search" : "available"}`
              : "No matching guidance sections"}
          </p>
          <nav
            aria-label="Escalation section shortcuts"
            className="mt-3 flex flex-wrap gap-2"
          >
            {matches.map(item => (
              <button
                key={item.id}
                type="button"
                className={buttonClass}
                aria-controls={`escalation-${item.id}`}
                onClick={() => jumpTo(item.id)}
              >
                {item.title}
              </button>
            ))}
          </nav>
          {!matches.length && (
            <div className="mt-3 rounded-lg border border-border p-3 text-sm leading-6">
              <p>
                No sections match “{query}”. Try a shorter phrase or show all
                guidance.
              </p>
              <button
                type="button"
                className={`${buttonClass} mt-2`}
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
              >
                Show all guidance
              </button>
            </div>
          )}
        </section>

        <section aria-labelledby="escalation-review" className={sectionClass}>
          {heading("review", "Context & Template References")}
          <p className="text-sm leading-6 text-muted-foreground">
            Enter context once for local review notes. Fields are optional and
            not saved; leaving or reloading this page clears the review. No
            amount, legal conclusion, approval, deadline, or evidence is
            inferred.
          </p>
          <div className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="escalation-claim"
                className="mb-1 block text-sm font-medium"
              >
                Claim reference
              </label>
              <input
                ref={contextRef}
                id="escalation-claim"
                className={fieldClass}
                value={context.claimReference}
                onChange={event =>
                  updateContext("claimReference", event.target.value)
                }
                autoComplete="off"
              />
            </div>
            <div>
              <label
                htmlFor="escalation-carrier"
                className="mb-1 block text-sm font-medium"
              >
                Third-party carrier
              </label>
              <input
                id="escalation-carrier"
                className={fieldClass}
                value={context.carrier}
                onChange={event => updateContext("carrier", event.target.value)}
                autoComplete="off"
              />
            </div>
            <div>
              <label
                htmlFor="escalation-market"
                className="mb-1 block text-sm font-medium"
              >
                Market — filters DOI links and counsel
              </label>
              <select
                id="escalation-market"
                className={fieldClass}
                value={context.market}
                onChange={event => updateContext("market", event.target.value)}
              >
                <option value="">All listed markets</option>
                {MARKETS.map(item => (
                  <option key={item.code} value={item.code}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="escalation-situation"
                className="mb-1 block text-sm font-medium"
              >
                Current situation
              </label>
              <select
                id="escalation-situation"
                className={fieldClass}
                value={context.situation}
                onChange={event => selectSituation(event.target.value)}
              >
                <option value="">Select a situation</option>
                {SITUATIONS.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {context.situation && (
            <button
              type="button"
              className={`${buttonClass} mt-3`}
              onClick={() => {
                setOpenSituations(
                  prev => new Set([...Array.from(prev), context.situation])
                );
                document
                  .getElementById(
                    `escalation-situation-${context.situation}-trigger`
                  )
                  ?.focus();
                document
                  .getElementById(
                    `escalation-situation-${context.situation}-trigger`
                  )
                  ?.scrollIntoView?.({ block: "start" });
              }}
            >
              Read selected situation guidance
            </button>
          )}
          <label
            htmlFor="escalation-context"
            className="mb-1 mt-4 block text-sm font-medium"
          >
            Review context — facts and questions to verify
          </label>
          <textarea
            id="escalation-context"
            rows={3}
            className={fieldClass}
            value={context.notes}
            onChange={event => updateContext("notes", event.target.value)}
          />
          <label
            htmlFor="escalation-template"
            className="mb-1 mt-4 block text-sm font-medium"
          >
            Template reference — select only after checking the decision matrix
          </label>
          <select
            id="escalation-template"
            className={fieldClass}
            value={templateId}
            onChange={event => {
              setTemplateId(event.target.value);
              clearCopyFeedback();
            }}
          >
            <option value="">No template selected</option>
            {TEMPLATE_REFERENCES.map(item => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
          {templateId && (
            <p className="mt-2 text-sm leading-6">
              <strong>All conditions must be true:</strong>{" "}
              {
                TEMPLATE_REFERENCES.find(item => item.id === templateId)
                  ?.conditions
              }
            </p>
          )}
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Templates 1–4 are source references only; their approved letter
            bodies are not stored on this page. Copying below produces review
            notes, not a carrier letter, DOI filing, litigation notice, or
            retention letter.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass}
              disabled={copyState.phase === "copying"}
              onClick={() => void copy(reviewNotes)}
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              Copy review notes
            </button>
            <Link
              href="/doc-generator?tab=blank-letterhead"
              className={buttonClass}
            >
              Open Document Generator
            </Link>
          </div>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Document Generator opens separately with its existing document
            workflow. Context is not transferred automatically; use the copied
            review notes only as reviewed input.
          </p>
          <details className="mt-4 rounded-lg border border-border p-3">
            <summary
              className={`min-h-11 cursor-pointer rounded py-2 text-sm font-medium ${focusClass}`}
            >
              Preview local review notes / copy manually
            </summary>
            <label
              htmlFor="escalation-review-preview"
              className="mb-1 mt-2 block text-sm font-medium"
            >
              Local review notes preview
            </label>
            <textarea
              id="escalation-review-preview"
              readOnly
              rows={12}
              value={reviewNotes}
              className={`${fieldClass} font-mono text-sm leading-6`}
              onFocus={event => event.target.select()}
            />
          </details>
          <div
            id="escalation-copy-feedback"
            aria-live="polite"
            aria-atomic="true"
            className="mt-3 text-sm leading-6"
          >
            {copyState.message && (
              <p role={copyState.phase === "error" ? "alert" : "status"}>
                {copyState.message}
              </p>
            )}
          </div>
          {copyState.phase === "error" && (
            <div className="mt-2 rounded-lg border border-border bg-muted p-3 text-muted-foreground">
              <button
                type="button"
                className={buttonClass}
                onClick={() => void copy(copyState.text)}
              >
                Retry copy
              </button>
              <label
                htmlFor="escalation-copy-fallback"
                className="mb-1 mt-2 block text-sm font-medium"
              >
                Text from the failed copy — select and copy manually
              </label>
              <textarea
                id="escalation-copy-fallback"
                readOnly
                rows={8}
                value={copyState.text}
                className={`${fieldClass} font-mono text-sm leading-6`}
                onFocus={event => event.target.select()}
              />
            </div>
          )}
        </section>

        <section
          aria-label="Case-specific Claude review"
          className={sectionClass}
        >
          <DeniedEscalationAdvicePanel
            context={context}
            matrix={matrix}
            checked={checked}
            copyBusy={copyState.phase === "copying"}
            onCopy={text => {
              void copy(text);
              jumpTo("review");
            }}
          />
        </section>

        <section aria-labelledby="escalation-gates" className={sectionClass}>
          {heading("gates", "Threshold Gates")}
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-border bg-muted p-4 text-muted-foreground">
              <p className="text-xs font-semibold uppercase tracking-wide">
                Auto-Close
              </p>
              <p className="mt-1 text-lg font-bold text-foreground">
                Under $3,000
              </p>
              <p className="mt-2 text-sm leading-6">
                Cost of legal pursuit exceeds recovery. Close the file and
                absorb the loss.
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted p-4 text-muted-foreground">
              <p className="text-xs font-semibold uppercase tracking-wide">
                Weigh Recovery Odds
              </p>
              <p className="mt-1 text-lg font-bold text-foreground">
                $3,000 – $10,000
              </p>
              <p className="mt-2 text-sm leading-6">
                Escalation appropriate. Full checklist + roundtable required
                before any action.
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted p-4 text-muted-foreground">
              <p className="text-xs font-semibold uppercase tracking-wide">
                Full Escalation Eligible
              </p>
              <p className="mt-1 text-lg font-bold text-foreground">$10,000+</p>
              <p className="mt-2 text-sm leading-6">
                Legal involvement clearly justified including total loss claims.
                Proceed through full pathway.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="escalation-matrix" className={sectionClass}>
          {heading("matrix", "Decision Matrix")}
          <p className="mb-3 text-sm leading-6 text-muted-foreground">
            All conditions in a row must be true to trigger that action.
          </p>
          <div
            className="mb-5 rounded-lg border border-border p-3 sm:p-4"
            aria-labelledby="escalation-if-then-heading"
          >
            <h3 id="escalation-if-then-heading" className="font-semibold">
              If these conditions, then this source action
            </h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Factual navigation through the existing matrix, not case-specific
              advice or an approval. Unknown conditions remain unknown. No claim
              amount, fault conclusion, attorney, or deadline is inferred.
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  {
                    key: "claimValue",
                    label: "Claim value — source band",
                    options: [
                      ["under", "Under $3,000"],
                      ["over", "$3,000+"],
                    ],
                  },
                  {
                    key: "documentation",
                    label: "Documentation status",
                    options: [
                      ["missing", "Missing required items"],
                      ["present", "All required present — confirm below"],
                    ],
                  },
                  {
                    key: "policeReport",
                    label: "Was a police report filed?",
                    options: [
                      ["not-filed", "No report was filed"],
                      ["filed", "A report was filed — must be obtained"],
                    ],
                  },
                  {
                    key: "liability",
                    label: "Liability review status",
                    options: [
                      ["review", "Needs review"],
                      ["defensible", "Confirmed defensible"],
                      [
                        "not-defensible",
                        "Not confirmed defensible / no source row",
                      ],
                    ],
                  },
                  {
                    key: "response",
                    label: "Carrier response / completed stage",
                    options: [
                      ["denied", "Denied"],
                      ["continued", "No response or continued denial"],
                      ["doi-unresolved", "DOI filed — still no resolution"],
                      ["notice-expired", "No response to notice by deadline"],
                      ["low-offer", "Low offer — separate situation workflow"],
                    ],
                  },
                  {
                    key: "approval",
                    label: "Supervisor approval — local report only",
                    options: [
                      ["not-approved", "Not approved"],
                      ["approved", "Approval recorded — verify before action"],
                    ],
                  },
                ] as {
                  key: keyof MatrixConditions;
                  label: string;
                  options: string[][];
                }[]
              ).map(field => (
                <div key={field.key}>
                  <label
                    htmlFor={`escalation-matrix-${field.key}`}
                    className="mb-1 block text-sm font-medium"
                  >
                    {field.label}
                  </label>
                  <select
                    id={`escalation-matrix-${field.key}`}
                    className={fieldClass}
                    value={matrix[field.key]}
                    aria-controls="escalation-matrix-result"
                    onChange={event => {
                      setMatrix(prev => ({
                        ...prev,
                        [field.key]: event.target.value,
                      }));
                      clearCopyFeedback();
                    }}
                  >
                    <option value="">Unknown / not confirmed</option>
                    {field.options.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <div
              id="escalation-matrix-result"
              className="mt-4 rounded-lg border border-border bg-muted p-3 text-muted-foreground"
            >
              <div role="status" aria-live="polite" aria-atomic="true">
                <h4 className="font-semibold text-foreground">
                  Source next action: {matrixResult.action}
                </h4>
                <p className="mt-2 text-sm leading-6">
                  {matrixResult.approval}
                </p>
              </div>
              <h5 className="mt-3 text-sm font-semibold text-foreground">
                Evidence / required information / review criteria
              </h5>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6">
                {matrixResult.information.map((item, index) => (
                  <li key={`${index}-${item}`}>{item}</li>
                ))}
              </ul>
              {matrixResult.rowIndex === 6 && (
                <p className="mt-3 text-sm leading-6">
                  Source-listed counsel for the selected market:{" "}
                  {context.market
                    ? filterAttorneys("", context.market)
                        .map(item => item.name)
                        .join("; ") ||
                      "No retained counsel listed for this market. No contact is inferred."
                    : "Choose a market to view exact source contacts; no attorney is selected automatically."}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={buttonClass}
                  onClick={() => jumpTo(matrixResult.contactSection)}
                >
                  Open required information / source contact
                </button>
                <button
                  type="button"
                  className={buttonClass}
                  disabled={copyState.phase === "copying"}
                  onClick={() => {
                    void copy(buildMatrixReview(context, matrix, checked));
                    jumpTo("review");
                  }}
                >
                  Copy matrix review checklist
                </button>
              </div>
              <p className="mt-2 text-sm leading-6">
                No approved path is inferred for unmatched conditions. This
                source matrix does not generate case-specific AI advice; Use the
                explicit Claude case-specific review below for a verified
                advisory run.
              </p>
            </div>
          </div>
          <div className="grid gap-3 md:hidden">
            {DECISION_ROWS.map((row, i) => (
              <article key={i} className="rounded-lg border border-border p-3">
                <h3 className="text-sm font-semibold">{row[4]}</h3>
                <dl className="mt-2 space-y-1 text-sm leading-6">
                  {[
                    "Claim Value",
                    "Docs Complete?",
                    "Liability Defensible?",
                    "Carrier Response",
                  ].map((label, j) => (
                    <div key={label}>
                      <dt className="inline font-medium">{label}: </dt>
                      <dd className="inline">{row[j]}</dd>
                    </div>
                  ))}
                </dl>
              </article>
            ))}
          </div>
          <div className="hidden md:block">
            <table className="w-full border-collapse text-sm leading-6">
              <caption className="sr-only">
                All decision matrix conditions must be met; supervisor approval
                is still required.
              </caption>
              <thead>
                <tr className="bg-muted text-muted-foreground">
                  {[
                    "Claim Value",
                    "Docs Complete?",
                    "Liability Defensible?",
                    "Carrier Response",
                    "Action",
                  ].map(label => (
                    <th
                      key={label}
                      scope="col"
                      className="p-3 text-left font-semibold"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {DECISION_ROWS.map((row, i) => (
                  <tr key={i} className="border-t border-border">
                    {row.map((cell, j) => (
                      <td
                        key={j}
                        className={`p-3 align-top ${j === 4 ? "font-medium" : ""}`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section
          aria-labelledby="escalation-checklist"
          className={sectionClass}
        >
          {heading("checklist", "Pre-Escalation Checklist")}
          <p className="text-sm leading-6 text-muted-foreground">
            Every required item must be confirmed before the claim goes to
            roundtable. Missing items = place on hold.
          </p>
          <p
            role="status"
            id="escalation-readiness"
            className="mt-3 rounded-lg border border-border bg-muted p-3 text-sm leading-6 text-muted-foreground"
          >
            <strong className="text-foreground">
              {readiness.complete} of {readiness.total} required items confirmed
              locally.
            </strong>{" "}
            {readiness.missing.length
              ? `${readiness.missing.length} required items missing — hold for documentation.`
              : "Required checklist complete — supervisor review and approval still required. This is not authorization to escalate."}
          </p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">
                Required Before Roundtable
              </legend>
              {checklist(CHECKLIST_REQUIRED)}
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">
                Obtain If Available
              </legend>
              {checklist(CHECKLIST_OBTAIN)}
              {checklist(CHECKLIST_OPTIONAL, true)}
            </fieldset>
          </div>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Checklist confirmations are local review aids only; they do not
            attach documents or verify the evidence. “Police report (required if
            one was filed)” remains conditional and must be reviewed even though
            it is not counted in the seven-item group.
          </p>
        </section>

        <section aria-labelledby="escalation-workflow" className={sectionClass}>
          {heading("workflow", "Step-by-Step Workflow")}
          <div className="mb-3 flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass}
              onClick={() =>
                setOpenSituations(new Set(SITUATIONS.map(item => item.id)))
              }
            >
              Expand all situations
            </button>
            <button
              type="button"
              className={buttonClass}
              onClick={() => setOpenSituations(new Set())}
            >
              Collapse all situations
            </button>
          </div>
          <div className="space-y-2">
            {SITUATIONS.map(situation => (
              <Accordion
                key={situation.id}
                id={`escalation-situation-${situation.id}`}
                title={situation.title}
                open={openSituations.has(situation.id)}
                onToggle={() =>
                  setOpenSituations(prev => {
                    const next = new Set(prev);
                    next.has(situation.id)
                      ? next.delete(situation.id)
                      : next.add(situation.id);
                    return next;
                  })
                }
              >
                <p className="text-sm leading-6">
                  <strong>Review before action:</strong> Required documentation,
                  liability strength, recovery versus risk, and supervisor
                  approval. Refer to the threshold gates and decision matrix;
                  situation selection alone does not authorize escalation.
                </p>
                <button
                  type="button"
                  className={buttonClass}
                  disabled={copyState.phase === "copying"}
                  aria-label={`Copy ${situation.title} review checklist`}
                  onClick={() => {
                    void copy(buildSituationChecklist(situation.id, checked));
                    jumpTo("review");
                  }}
                >
                  Copy situation review checklist
                </button>
                {situation.id === "no-response" ? (
                  <>
                    <p>{situation.steps[0]}</p>
                    <p className="rounded-lg border border-border bg-muted p-3 text-muted-foreground">
                      {situation.steps[1]}
                    </p>
                  </>
                ) : (
                  <ol className="space-y-3">
                    {situation.steps.map((step, i) => (
                      <li key={step} className="flex gap-3">
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground"
                          aria-hidden="true"
                        >
                          {i + 1}
                        </span>
                        <p>{step}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </Accordion>
            ))}
          </div>
        </section>

        <section aria-labelledby="escalation-doi" className={sectionClass}>
          {heading("doi", "DOI Complaint Links")}
          <p className="mb-3 text-sm leading-6 text-muted-foreground">
            Links open the state's external complaint site in a new tab. Opening
            a link does not file a complaint. Use selectively according to the
            decision matrix and supervisor approval.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {doiLinks.map(({ state, url }) => (
              <a
                key={state}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className={`${buttonClass} justify-between`}
                aria-label={`${state} DOI complaint site — opens in a new tab`}
              >
                {state}
                <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
              </a>
            ))}
          </div>
          {!doiLinks.length && (
            <p className="rounded-lg border border-border p-3 text-sm leading-6">
              No DOI complaint link is listed for this market in the source. No
              substitute link is inferred.
            </p>
          )}
          {context.market && (
            <button
              type="button"
              className={`${buttonClass} mt-3`}
              onClick={() => updateContext("market", "")}
            >
              Show all listed markets
            </button>
          )}
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Log DOI filing in the claim after submission.
          </p>
        </section>

        <section
          aria-labelledby="escalation-litigation"
          className={sectionClass}
        >
          {heading("litigation", "Litigation & Suit Referral")}
          <div className="space-y-4 text-sm leading-6">
            <div>
              <h3 className="mb-2 font-semibold">
                Before Filing Suit — Evaluate:
              </h3>
              <ul className="list-disc space-y-1 pl-5">
                <li>Total recovery amount — is it worth it?</li>
                <li>Strength of evidence</li>
                <li>Filing costs versus expected recovery</li>
                <li>Collectability of judgment</li>
              </ul>
            </div>
            <div>
              <h3 className="mb-2 font-semibold">Pre-Suit Requirement:</h3>
              <p>
                Issue a formal Notice of Intent to File Suit with 10–14 day
                deadline. If no resolution → send suit referral package to
                outside counsel.
              </p>
            </div>
            <div>
              <h3 className="mb-2 font-semibold">
                Suit Referral Package Must Include:
              </h3>
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  Full demand package (liability analysis, police report,
                  photos, estimate/invoice, proof of payment)
                </li>
                <li>
                  Clear written liability summary (date/time/location, factual
                  accident summary, legal theory)
                </li>
                <li>Summary of all contact attempts with adverse carrier</li>
                <li>Copies of all communications to/from adverse carrier</li>
                <li>Copy of denial letter or documentation of non-response</li>
                <li>Statute of limitations reviewed and confirmed</li>
              </ol>
            </div>
            <p className="rounded-lg border border-border bg-muted p-3 text-muted-foreground">
              The referral summary must be concise, organized, and
              litigation-ready.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="escalation-attorneys"
          className={sectionClass}
        >
          {heading("attorneys", "Retained Attorneys")}
          <p className="text-sm leading-6 text-muted-foreground">
            Retained counsel by market state. Engage only after supervisor
            approval and after Templates 1–3 have been sent without resolution.
          </p>
          <label
            htmlFor="escalation-attorney-search"
            className="mb-1 mt-4 block text-sm font-medium"
          >
            Search retained attorneys
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              ref={attorneySearchRef}
              id="escalation-attorney-search"
              type="search"
              className={`${fieldClass} flex-1 basis-48`}
              value={attorneyQuery}
              onChange={event => setAttorneyQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Escape") setAttorneyQuery("");
              }}
              aria-describedby="escalation-attorney-count"
              placeholder="Name, state, firm, or practice"
            />
            {attorneyQuery && (
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  setAttorneyQuery("");
                  attorneySearchRef.current?.focus();
                }}
              >
                Clear attorney search
              </button>
            )}
          </div>
          <p
            role="status"
            id="escalation-attorney-count"
            className="mt-2 text-sm leading-6 text-muted-foreground"
          >
            {attorneys.length} of {ATTORNEYS.length} retained attorneys shown
            {context.market ? ` for ${context.market}` : ""}.
          </p>
          <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-3">
            {attorneys.map(attorney => (
              <article
                key={attorney.id}
                data-attorney={attorney.id}
                className="min-w-0 rounded-lg border border-border border-t-4 border-t-primary bg-card p-4 text-card-foreground"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {attorney.market}
                </p>
                <h3 className="mt-1 text-lg font-bold">{attorney.name}</h3>
                <p className="text-sm leading-6 text-muted-foreground">
                  {attorney.role}
                </p>
                <p className="mt-3 text-sm italic leading-6">
                  {attorney.description}
                </p>
                <dl className="mt-3 space-y-2 text-sm leading-6">
                  <div>
                    <dt className="font-semibold">Phone:</dt>
                    <dd>
                      {attorney.phoneHref ? (
                        <a
                          className={`inline-flex min-h-11 items-center rounded text-primary underline underline-offset-4 ${focusClass}`}
                          href={attorney.phoneHref}
                          aria-label={`Open phone app for ${attorney.name}: ${attorney.phone}`}
                        >
                          {attorney.phone}
                        </a>
                      ) : (
                        attorney.phone
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold">Email:</dt>
                    <dd className="break-words">
                      {attorney.emailHref ? (
                        <a
                          className={`inline-flex min-h-11 max-w-full items-center rounded text-primary underline underline-offset-4 ${focusClass}`}
                          href={attorney.emailHref}
                          aria-label={`Open email draft to ${attorney.name}: ${attorney.email}`}
                        >
                          {attorney.email}
                        </a>
                      ) : (
                        attorney.email
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold">Office:</dt>
                    <dd className="break-words text-muted-foreground">
                      {attorney.office}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold">Bar:</dt>
                    <dd className="text-muted-foreground">{attorney.bar}</dd>
                  </div>
                </dl>
                <div className="mt-4 flex flex-wrap gap-2">
                  <a
                    href={attorney.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonClass}
                    aria-label={`${attorney.linkLabel} for ${attorney.name} — opens in a new tab`}
                  >
                    {attorney.linkLabel}
                    <ExternalLink
                      className="h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                  </a>
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={copyState.phase === "copying"}
                    aria-label={`Copy contact details for ${attorney.name}`}
                    onClick={() => {
                      void copy(buildAttorneyContact(attorney));
                      jumpTo("review");
                    }}
                  >
                    Copy contact details
                  </button>
                </div>
              </article>
            ))}
          </div>
          {!attorneys.length && (
            <div className="mt-3 rounded-lg border border-border p-3 text-sm leading-6">
              <p>
                No retained attorneys match these filters in the source
                directory. This does not mean no counsel is available.
              </p>
              <button
                type="button"
                className={`${buttonClass} mt-2`}
                onClick={() => {
                  setAttorneyQuery("");
                  updateContext("market", "");
                  attorneySearchRef.current?.focus();
                }}
              >
                Show all retained attorneys
              </button>
            </div>
          )}
          <p className="mt-4 text-sm leading-6 text-muted-foreground">
            Phone links open your device's phone app; email links open a draft
            in your email app. This page does not place calls or send email. If
            your device cannot open a contact app, use Copy contact details.
          </p>
          <p className="mt-3 rounded-lg border border-border bg-muted p-3 text-sm leading-6 text-muted-foreground">
            Sandy Topkin’s and Kimberly Stevens’s direct contact details should
            be confirmed before a retention letter is sent. Firm information is
            from the original Knowledge Base and should be verified before
            engagement.
          </p>
        </section>
      </ResourcePageFrame>
    </WhipLayout>
  );
}

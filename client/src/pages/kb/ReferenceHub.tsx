import { useRef, useState, type ReactNode, type KeyboardEvent } from "react";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { AlertTriangle, BookOpen, Info, Search, RotateCcw } from "lucide-react";

import baseline from "./ReferenceHub.facts.json";
import {
  REFERENCE_JURISDICTIONS,
  REFERENCE_SOURCE_QUALITY,
  REFERENCE_AUDIT,
  getReferenceField,
  referenceValueText,
} from "@shared/referenceKnowledge";

// Original CKB assertions are archived unchanged, NOT current verified public facts.
export const ORIGINAL_STATE_DATA = baseline.states;
export const ORIGINAL_TL_DATA = baseline.totalLoss;
function auditedScalar(code: string, path: string) {
  const field = getReferenceField(code, path);
  return field?.status === "verified" ? field.value : null;
}
function internalNote(note: string) {
  return note
    .split(/[.;]/)
    .filter(part => /md floor|unauth/i.test(part))
    .join("; ")
    .trim();
}
export const STATE_DATA = Object.fromEntries(
  Object.entries(baseline.states).map(([code, state]) => [
    code,
    {
      name: state.name,
      bi: auditedScalar(code, "coverage.bi") as string | null,
      pd: auditedScalar(code, "coverage.pd") as string | null,
      pip: auditedScalar(code, "coverage.pip") as boolean | null,
      pipMin: auditedScalar(code, "coverage.pipMin") as string | null,
      um: auditedScalar(code, "coverage.um") as boolean | null,
      umNotes: auditedScalar(code, "coverage.umNotes") as string | null,
      mdFloor: state.mdFloor,
      notes: [
        REFERENCE_JURISDICTIONS[code]?.coverageSummary,
        `Internal baseline (unverified): ${internalNote(state.notes) || "no listed note"}`,
      ].join(" "),
    },
  ])
) as Record<
  string,
  {
    name: string;
    bi: string | null;
    pd: string | null;
    pip: boolean | null;
    pipMin: string | null;
    um: boolean | null;
    umNotes: string | null;
    mdFloor: boolean;
    notes: string;
  }
>;
export const TL_DATA = Object.fromEntries(
  Object.entries(baseline.totalLoss).map(([code, state]) => [
    code,
    {
      name: state.name,
      tax: auditedScalar(code, "fees.tax") as boolean | null,
      taxRate: auditedScalar(code, "fees.taxRate") as string | null,
      title: auditedScalar(code, "fees.title") as boolean | null,
      titleAmt: auditedScalar(code, "fees.titleAmt") as string | null,
      reg: auditedScalar(code, "fees.reg") as boolean | null,
      regAmt: auditedScalar(code, "fees.regAmt") as string | null,
      notes:
        REFERENCE_JURISDICTIONS[code]?.feeSummary ||
        "Source unavailable; needs verification.",
    },
  ])
) as Record<
  string,
  {
    name: string;
    tax: boolean | null;
    taxRate: string | null;
    title: boolean | null;
    titleAmt: string | null;
    reg: boolean | null;
    regAmt: string | null;
    notes: string;
  }
>;

export const UNAUTH_EXTEND = [
  "FL",
  "MA",
  "PA",
  "DE",
  "DC",
  "HI",
  "KS",
  "KY",
  "MI",
  "MN",
  "NJ",
  "NY",
  "ND",
  "OR",
  "UT",
];
export const UNAUTH_DENY = ["MD", "GA", "VA", "IL"];

export const WHIP_STATES = ["MD", "VA", "PA", "FL", "IL", "GA", "MA", "TX"];

type Tab = "matrix" | "unauth" | "tl" | "protocols";
type CoverageFilter = "all" | "pip" | "um" | "no-um" | "floor" | "notes";
type FeeFilter = "all" | "tax" | "no-tax" | "registration" | "notes";
type RuleFilter = "all" | "extend" | "deny";

export const DENIAL_NOTICE =
  "Whip denies UAD coverage entirely in these states — do NOT extend minimums. Deny coverage and handle only after: (1) written carrier denial received, OR (2) suit is filed. Use Doc Generator → UAD Denial for the denial letter.";
export const TOTAL_LOSS_NOTICE =
  "Acquisition taxes/title/registration are not automatically reimbursable on top of ACV. Applicable total-loss duties depend on controlling insurance authority, first- or third-party claim, policy, replacement/proof conditions and salvage. Unverified legacy flags are not instructions to pay or deny; verify the transaction and governing dates.";
export const MAIL_NOTICE =
  "First Party mail routes to the assigned handler or D'emily (FP Team Lead) if unassigned. LORs route round-robin to Jayla → Carlito (max 3/day). Injury demands route to Jayla. PD demands route to Giovanni. Legal mail (complaints, summons, subpoenas, warrants, police inquiries, government requests) escalates directly to Jasmine. All other mail routes to the 1st party team: Natashia, Annie, Josie, and Tasha.";
export const UNAUTH_STEPS = [
  {
    n: "1",
    title: "Determine Authorization Status",
    body: "Review rental agreement, dispatch records, and telematics. Was the driver authorized at time of loss?",
  },
  {
    n: "2",
    title: "Check State Rule",
    body: "Use the table above. Does the state require extending minimums, or permit denial?",
  },
  {
    n: "3",
    title: "Note the File",
    body: "Document: driver name, authorization status, how determined, state rule applied, coverage decision. This is the audit trail.",
  },
  {
    n: "4",
    title: "Generate Denial or Extend",
    body: "If denial: use Doc Generator → UAD Denial. If extending minimums: apply state limits and process accordingly.",
  },
];
export const MAIL_CARDS = [
  {
    title: "First Party Mail",
    items: [
      "Routes to assigned handler",
      "If unassigned → D'emily (FP Team Lead)",
      "Include: photos, police report, TNC confirmation",
    ],
  },
  {
    title: "LOR / Attorney Mail",
    items: [
      "Round-robin: Jayla → Carlito",
      "Max 3 LORs per handler per day",
      "Log receipt date in claim notes",
    ],
  },
  {
    title: "Injury Demands",
    items: [
      "Route to Jayla",
      "Confirm coverage period and TNC status",
      "Open BI reserve immediately",
    ],
  },
  {
    title: "PD Demands",
    items: [
      "Route to Giovanni (Carlito)",
      "Confirm liability before responding",
      "Request repair estimate if not attached",
    ],
  },
  {
    title: "Legal Mail",
    items: [
      "Complaints, summons, subpoenas, warrants",
      "Police inquiries, government requests",
      "Escalate directly to Jasmine — same day",
    ],
  },
  {
    title: "General / Unclassified",
    items: [
      "Routes to 1st party team: Natashia, Annie, Josie, Tasha",
      "Triage within 24 hours",
      "Log in #claims-mail channel",
    ],
  },
];

const TABS: { id: Tab; label: string; description: string }[] = [
  {
    id: "matrix",
    label: "50-State Coverage",
    description: "Limits & coverage notes",
  },
  {
    id: "unauth",
    label: "Unauthorized Driver",
    description: "Listed rules & process",
  },
  {
    id: "tl",
    label: "Total Loss Fees",
    description: "Tax, title & registration",
  },
  {
    id: "protocols",
    label: "Mail Protocols",
    description: "Static routing reference",
  },
];
const focusClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background forced-colors:focus-visible:outline forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2 forced-colors:focus-visible:outline-[Highlight]";
const selectClass = `min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground ${focusClass}`;
const sectionClass =
  "rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5";
const sortedStates = Object.entries(STATE_DATA).sort((a, b) =>
  a[1].name.localeCompare(b[1].name)
);
const sortedFees = Object.entries(TL_DATA).sort((a, b) =>
  a[1].name.localeCompare(b[1].name)
);

function matchesText(query: string, text: string, code?: string) {
  const normalized = query.trim().toLowerCase();
  // A two-letter state query is a precise lookup, not a substring of unrelated notes.
  if (code && STATE_DATA[normalized.toUpperCase()])
    return code.toLowerCase() === normalized;
  const aliases =
    code === "DC" ? " district of columbia d.c. washington dc" : "";
  return normalized
    .split(/\s+/)
    .every(word => `${text}${aliases}`.toLowerCase().includes(word));
}

export function pipMinimum(value: string | null) {
  return value === "Unlim" ? "Unlim (unlimited)" : value ? `$${value}k` : "—";
}

function OperatingState({ code }: { code: string }) {
  return WHIP_STATES.includes(code) ? (
    <span className="mt-1 inline-flex rounded border border-border bg-accent px-1.5 py-0.5 text-xs font-medium text-accent-foreground">
      Whip operating state
    </span>
  ) : null;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium">{children}</dd>
    </div>
  );
}

function Notice({
  children,
  warning = false,
}: {
  children: ReactNode;
  warning?: boolean;
}) {
  const Icon = warning ? AlertTriangle : Info;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-muted p-4 text-muted-foreground">
      <Icon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="min-w-0 text-sm leading-6">{children}</div>
    </div>
  );
}

function AuditedFact({ code, path }: { code: string; path: string }) {
  const field = getReferenceField(code, path);
  if (!field || field.status !== "verified")
    return (
      <span data-reference-status="needs-verification">Needs verification</span>
    );
  let value = referenceValueText(field.value);
  if (path === "coverage.pip")
    value = field.value
      ? "Required framework / default; elections may apply"
      : "No mandatory PIP verified; MedPay separate";
  if (path === "fees.tax")
    value = field.value
      ? "Applicable inclusion supported; conditions apply"
      : "No general purchase tax; other levies may apply";
  if (path === "coverage.pipMin")
    value = pipMinimum(field.value as string | null);
  return (
    <span data-reference-status="verified">
      {value}
      <span className="block text-xs text-muted-foreground">
        Source-linked · qualified snapshot
      </span>
    </span>
  );
}

function EvidenceDetails({
  code,
  category,
}: {
  code: string;
  category: "coverage" | "fees";
}) {
  const [open, setOpen] = useState(false);
  const row = REFERENCE_JURISDICTIONS[code];
  if (!row || row.status === "source-error")
    return (
      <p className="mt-2 text-sm">
        Source error / missing audit. Needs verification; no decision-ready
        context.
      </p>
    );
  const fields = Object.entries(row.fields).filter(([path]) =>
    path.startsWith(`${category}.`)
  );
  return (
    <details
      className="mt-3 text-xs leading-5"
      data-reference-evidence={code}
      onToggle={event => setOpen(event.currentTarget.open)}
    >
      <summary
        className={`min-h-11 cursor-pointer py-2 font-medium ${focusClass}`}
      >
        Partial audit · sources, dates and unknowns
      </summary>
      <p>
        Verified/accessed: {row.verifiedAt ?? "Not recorded"}. Historical dates
        and actual policy coverage need separate verification.
      </p>
      {open && (
        <>
          <p>
            Access/verification: {row.verifiedAt ?? "Not recorded"}. Effective
            dates below may describe publication or transition only; unknown
            commencement is not inferred.
          </p>
          <dl className="mt-2 space-y-3">
            {fields.map(([path, field]) => (
              <div key={path}>
                <dt className="break-words font-semibold">
                  {path}:{" "}
                  {field.status === "verified"
                    ? "Source-linked (qualified)"
                    : "Needs verification — omitted from verified context"}
                </dt>
                <dd className="break-words">
                  {field.status === "verified"
                    ? referenceValueText(field.value)
                    : "No decision-ready value."}
                </dd>
                <dd className="break-words">
                  Effective/transition dates:{" "}
                  {referenceValueText(field.effectiveDates)}
                </dd>
                <dd>
                  {field.citations.map(id => {
                    const source = row.sources.find(
                      item => String(item.id) === String(id)
                    );
                    if (!source) return null;
                    return (
                      <div key={id} className="mt-1 break-words">
                        <a
                          href={source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`underline ${focusClass}`}
                        >
                          [{id}] {source.title}
                        </a>
                        <span className="block">
                          {source.publisher} · accessed{" "}
                          {source.accessedAt ?? "not recorded"} · effective{" "}
                          {referenceValueText(source.effectiveDate)}
                        </span>
                      </div>
                    );
                  })}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 font-semibold">Known limits / unresolved facts</p>
          <ul className="list-disc space-y-1 pl-4">
            {row.unknowns.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}

export default function ReferenceHub() {
  const [activeTab, setActiveTab] = useState<Tab>("matrix");
  const [query, setQuery] = useState("");
  const [selectedState, setSelectedState] = useState("all");
  const [showWhipOnly, setShowWhipOnly] = useState(false);
  const [coverageFilter, setCoverageFilter] = useState<CoverageFilter>("all");
  const [feeFilter, setFeeFilter] = useState<FeeFilter>("all");
  const [ruleFilter, setRuleFilter] = useState<RuleFilter>("all");
  const searchRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const stateScope = (code: string) =>
    (selectedState === "all" || code === selectedState) &&
    (!showWhipOnly || WHIP_STATES.includes(code));

  const stateEntries = sortedStates.filter(([code, state]) => {
    const filterMatch =
      coverageFilter === "all" ||
      (coverageFilter === "pip" && state.pip) ||
      (coverageFilter === "um" && state.um) ||
      (coverageFilter === "no-um" && state.um === false) ||
      (coverageFilter === "floor" && state.mdFloor) ||
      (coverageFilter === "notes" && Boolean(state.notes));
    return (
      stateScope(code) &&
      filterMatch &&
      matchesText(
        query,
        `${code} ${state.name} BI bodily injury ${state.bi} PD property damage ${state.pd} PIP personal injury protection ${state.pip ? "yes" : "no"} ${state.pipMin ?? ""} UM UIM uninsured underinsured motorist ${state.umNotes} ${state.mdFloor ? "MD floor yes" : ""} ${state.notes}`,
        code
      )
    );
  });
  const feeEntries = sortedFees.filter(([code, state]) => {
    const filterMatch =
      feeFilter === "all" ||
      (feeFilter === "tax" && state.tax) ||
      (feeFilter === "no-tax" && state.tax === false) ||
      (feeFilter === "registration" && state.reg) ||
      (feeFilter === "notes" && Boolean(state.notes));
    return (
      stateScope(code) &&
      filterMatch &&
      matchesText(
        query,
        `${code} ${state.name} sales tax ${state.tax ? "yes" : "no sales tax"} ${state.taxRate} title ${state.titleAmt} registration ${state.reg ? state.regAmt : "no"} ${state.notes}`,
        code
      )
    );
  });
  const listedRules = [
    ...UNAUTH_EXTEND.map(code => ({
      code,
      rule: "extend" as const,
      title: "Extend Minimums",
      description:
        "Original internal extend classification, preserved but not verified as public law or actual policy coverage.",
    })),
    ...UNAUTH_DENY.map(code => ({
      code,
      rule: "deny" as const,
      title: "Deny Coverage",
      description:
        "Original internal deny classification, preserved but not verified as public law or a valid denial in any claim.",
    })),
  ].filter(
    rule =>
      stateScope(rule.code) &&
      (ruleFilter === "all" || ruleFilter === rule.rule) &&
      matchesText(
        query,
        `${rule.code} ${STATE_DATA[rule.code].name} ${rule.title} ${rule.description} ${STATE_DATA[rule.code].notes}`,
        rule.code
      )
  );
  const mailCards = MAIL_CARDS.filter(card =>
    matchesText(query, `${card.title} ${card.items.join(" ")}`)
  );
  const count =
    activeTab === "matrix"
      ? stateEntries.length
      : activeTab === "tl"
        ? feeEntries.length
        : activeTab === "unauth"
          ? listedRules.length
          : mailCards.length;
  const total =
    activeTab === "matrix"
      ? sortedStates.length
      : activeTab === "tl"
        ? sortedFees.length
        : activeTab === "unauth"
          ? UNAUTH_EXTEND.length + UNAUTH_DENY.length
          : MAIL_CARDS.length;
  const resultKind =
    activeTab === "protocols"
      ? "routing topics"
      : activeTab === "unauth"
        ? "listed state rules"
        : "state entries";
  const hasFilters = Boolean(
    query ||
      selectedState !== "all" ||
      showWhipOnly ||
      coverageFilter !== "all" ||
      feeFilter !== "all" ||
      ruleFilter !== "all"
  );

  function resetFilters() {
    setQuery("");
    setSelectedState("all");
    setShowWhipOnly(false);
    setCoverageFilter("all");
    setFeeFilter("all");
    setRuleFilter("all");
    searchRef.current?.focus();
  }

  function navigateTabs(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) {
    let next: number;
    if (event.key === "ArrowRight" || event.key === "ArrowDown")
      next = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp")
      next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    else return;
    event.preventDefault();
    setActiveTab(TABS[next].id);
    tabRefs.current[next]?.focus();
  }

  function viewCoverage(code: string) {
    setSelectedState(code);
    setQuery("");
    setCoverageFilter("all");
    setActiveTab("matrix");
    tabRefs.current[0]?.focus();
  }

  const emptyState = (
    <div className={`${sectionClass} space-y-3 text-center`}>
      <h3 className="font-semibold">No {resultKind} match</h3>
      <p className="text-sm text-muted-foreground">
        Try another search or reset the filters. Missing results do not
        determine coverage.
      </p>
      <Button
        type="button"
        variant="outline"
        onClick={resetFilters}
        className={`min-h-11 transition-none ${focusClass}`}
      >
        Reset filters
      </Button>
    </div>
  );

  return (
    <WhipLayout>
      <ResourcePageFrame
        title="Coverage Reference"
        description="50-state coverage matrix, unauthorized driver rules, total loss fees, and static mail protocols. Search the existing reference without changing claims or coverage."
        icon={BookOpen}
      >
        <Notice>
          <strong>
            Partial primary-source reference, not a coverage determination.
          </strong>{" "}
          Snapshot: {REFERENCE_AUDIT.asOfDate} Eastern /{" "}
          {REFERENCE_AUDIT.auditDateUTC} UTC. All 51 jurisdiction audits remain
          partial. Actual insurer limits, internal Maryland floor and UAD rules
          have not been revalidated. Apply policy issuance/renewal, loss/service
          dates, elections and claim type separately. No live AI or record
          writes.
          <p className="mt-2" data-source-quality="true">
            {REFERENCE_SOURCE_QUALITY.partial} partial jurisdictions;{" "}
            {REFERENCE_SOURCE_QUALITY.sourceRecords} primary/official-source
            records; {REFERENCE_SOURCE_QUALITY.verifiedFields} source-linked
            fields; {REFERENCE_SOURCE_QUALITY.needsVerification} fields need
            verification; {REFERENCE_SOURCE_QUALITY.sourceErrors} source errors.
            A source-linked field is not an exhaustive current-law guarantee.
          </p>
        </Notice>

        <div
          role="tablist"
          aria-label="Reference sections"
          className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-card p-2 text-card-foreground md:grid-cols-4"
        >
          {TABS.map((tab, index) => (
            <button
              key={tab.id}
              ref={node => {
                tabRefs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={`reference-tab-${tab.id}`}
              aria-controls={`reference-panel-${tab.id}`}
              aria-selected={activeTab === tab.id}
              tabIndex={activeTab === tab.id ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={event => navigateTabs(event, index)}
              className={`min-h-16 min-w-0 rounded-lg border px-3 py-2 text-left ${focusClass} ${activeTab === tab.id ? "border-border bg-accent font-semibold text-accent-foreground" : "border-transparent bg-card text-card-foreground hover:bg-muted"}`}
            >
              <span className="block break-words text-sm">{tab.label}</span>
              <span
                className={`mt-1 block text-xs leading-5 ${activeTab === tab.id ? "text-accent-foreground" : "text-muted-foreground"}`}
              >
                {tab.description}
              </span>
            </button>
          ))}
        </div>

        <section
          role="tabpanel"
          id={`reference-panel-${activeTab}`}
          aria-labelledby={`reference-tab-${activeTab}`}
          className="space-y-4"
        >
          <div className={`${sectionClass} space-y-4`}>
            <div>
              <h2 className="text-lg font-semibold">
                {TABS.find(tab => tab.id === activeTab)?.label}
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {activeTab === "matrix"
                  ? "50 states + D.C. • BI limits are per-person/per-occurrence in thousands."
                  : activeTab === "tl"
                    ? "50 states + D.C. • State-level fees and settlement notes."
                    : activeTab === "unauth"
                      ? "Only states explicitly listed in this reference appear below. A missing state is not a coverage determination."
                      : "Read-only routing instructions. Mailroom and Mail Bot remain suspended; no mail is sent or automated here."}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="min-w-0 sm:col-span-2">
                <label
                  htmlFor="reference-search"
                  className="mb-1.5 block text-sm font-medium"
                >
                  {activeTab === "protocols"
                    ? "Search routing topics"
                    : "Search state, limits or notes"}
                </label>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    ref={searchRef}
                    id="reference-search"
                    type="search"
                    autoComplete="off"
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === "Escape") {
                        event.preventDefault();
                        setQuery("");
                      }
                    }}
                    aria-describedby="reference-search-help"
                    placeholder={
                      activeTab === "protocols"
                        ? "e.g. LOR, Jayla, summons"
                        : activeTab === "tl"
                          ? "e.g. CA, prorated, 6.25%"
                          : "e.g. Maryland, CA, MD floor"
                    }
                    className={`min-h-11 min-w-0 pl-9 ${focusClass}`}
                  />
                </div>
              </div>
              {activeTab !== "protocols" && (
                <div>
                  <label
                    htmlFor="reference-state"
                    className="mb-1.5 block text-sm font-medium"
                  >
                    State
                  </label>
                  <select
                    id="reference-state"
                    value={selectedState}
                    onChange={event => setSelectedState(event.target.value)}
                    className={selectClass}
                  >
                    <option value="all">All states + D.C.</option>
                    {sortedStates.map(([code, state]) => (
                      <option key={code} value={code}>
                        {state.name} ({code})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {activeTab === "matrix" && (
                <div>
                  <label
                    htmlFor="reference-coverage-filter"
                    className="mb-1.5 block text-sm font-medium"
                  >
                    Coverage filter
                  </label>
                  <select
                    id="reference-coverage-filter"
                    value={coverageFilter}
                    onChange={event =>
                      setCoverageFilter(event.target.value as CoverageFilter)
                    }
                    className={selectClass}
                  >
                    <option value="all">All coverage entries</option>
                    <option value="pip">PIP: framework / default</option>
                    <option value="um">UM: non-rejectable / qualified</option>
                    <option value="no-um">
                      UM: rejectable / optional (qualified)
                    </option>
                    <option value="floor">MD floor: Yes</option>
                    <option value="notes">Has coverage notes</option>
                  </select>
                </div>
              )}
              {activeTab === "tl" && (
                <div>
                  <label
                    htmlFor="reference-fee-filter"
                    className="mb-1.5 block text-sm font-medium"
                  >
                    Fee filter
                  </label>
                  <select
                    id="reference-fee-filter"
                    value={feeFilter}
                    onChange={event =>
                      setFeeFilter(event.target.value as FeeFilter)
                    }
                    className={selectClass}
                  >
                    <option value="all">All fee entries</option>
                    <option value="tax">
                      Tax inclusion supported (conditional)
                    </option>
                    <option value="no-tax">
                      No general purchase tax verified
                    </option>
                    <option value="registration">
                      Applicable registration/license inclusion supported
                    </option>
                    <option value="notes">Has fee notes</option>
                  </select>
                </div>
              )}
              {activeTab === "unauth" && (
                <div>
                  <label
                    htmlFor="reference-rule-filter"
                    className="mb-1.5 block text-sm font-medium"
                  >
                    Listed rule
                  </label>
                  <select
                    id="reference-rule-filter"
                    value={ruleFilter}
                    onChange={event =>
                      setRuleFilter(event.target.value as RuleFilter)
                    }
                    className={selectClass}
                  >
                    <option value="all">All listed rules</option>
                    <option value="extend">Extend Minimums</option>
                    <option value="deny">Deny Coverage</option>
                  </select>
                </div>
              )}
            </div>
            <p
              id="reference-search-help"
              className="text-xs leading-5 text-muted-foreground"
            >
              {activeTab === "protocols"
                ? "Search topic titles and routing instructions. State filters do not apply to this section."
                : "Use a two-letter code for an exact state lookup. Other searches match all words across this section’s values and notes; filters combine."}{" "}
              Press Escape in search to clear it. Search and state selection
              stay when switching sections.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              {activeTab !== "protocols" && (
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={showWhipOnly}
                    onChange={event => setShowWhipOnly(event.target.checked)}
                    className={`h-4 w-4 accent-primary ${focusClass}`}
                  />
                  Whip operating states only
                </label>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setQuery("");
                    searchRef.current?.focus();
                  }}
                  disabled={!query}
                  className={`min-h-11 transition-none ${focusClass}`}
                >
                  Clear search
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!hasFilters}
                  onClick={resetFilters}
                  className={`min-h-11 transition-none ${focusClass}`}
                >
                  <RotateCcw aria-hidden="true" className="h-4 w-4" />
                  Reset filters
                </Button>
              </div>
            </div>
            <p
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="border-t border-border pt-3 text-sm font-medium"
            >
              Showing {count} of {total} {resultKind}
              {activeTab !== "protocols" && selectedState !== "all"
                ? ` • ${STATE_DATA[selectedState].name} (${selectedState})`
                : ""}
              {activeTab !== "protocols" && showWhipOnly
                ? " • Whip operating states only"
                : ""}
              {query.trim() ? ` • Search: “${query.trim()}”` : ""}
            </p>
          </div>

          {activeTab === "matrix" && (
            <>
              <div className={`${sectionClass} text-sm leading-6`}>
                <strong>Reading the matrix:</strong> BI = bodily injury; PD =
                property damage; PIP = personal injury protection; UM/UIM =
                uninsured / underinsured motorist. PIP/UM flags describe
                qualified statutory frameworks, not elected coverage; rejectable
                defaults differ from optional offers. “MD floor” is an
                unverified internal flag, not public law. BI/PD minima are not
                company-policy limits. Source details show effective-date
                limitations, access dates and unresolved fields. Whip operating
                states have a text badge.
              </div>
              {count === 0 ? (
                emptyState
              ) : (
                <>
                  <div
                    className="space-y-3 md:hidden"
                    aria-label="Coverage state cards"
                  >
                    {stateEntries.map(([code, state]) => (
                      <article
                        key={code}
                        data-coverage-state={code}
                        className={sectionClass}
                      >
                        <h3 className="flex flex-wrap items-baseline gap-2 font-semibold">
                          <span className="font-mono text-sm text-muted-foreground">
                            {code}
                          </span>
                          {state.name}
                        </h3>
                        <OperatingState code={code} />
                        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
                          <Fact label="BI reference (thousands)">
                            <AuditedFact code={code} path="coverage.bi" />
                          </Fact>
                          <Fact label="PD reference (thousands)">
                            <AuditedFact code={code} path="coverage.pd" />
                          </Fact>
                          <Fact label="PIP framework">
                            <AuditedFact code={code} path="coverage.pip" />
                          </Fact>
                          <Fact label="PIP Min">
                            <AuditedFact code={code} path="coverage.pipMin" />
                          </Fact>
                          <Fact label="UM/UIM requirements">
                            <AuditedFact code={code} path="coverage.umNotes" />
                          </Fact>
                          <Fact label="Internal MD Floor (unverified)">
                            {state.mdFloor ? "Yes" : "No"}
                          </Fact>
                        </dl>
                        <div className="mt-4 border-t border-border pt-3">
                          <p className="text-xs font-medium text-muted-foreground">
                            Notes
                          </p>
                          <p className="mt-1 break-words text-sm leading-6">
                            {state.notes || "—"}
                          </p>
                          <EvidenceDetails code={code} category="coverage" />
                        </div>
                      </article>
                    ))}
                  </div>
                  <div className="hidden min-w-0 rounded-xl border border-border bg-card text-card-foreground md:block">
                    <div
                      tabIndex={0}
                      role="region"
                      aria-label="Coverage matrix, scroll horizontally for all columns"
                      className={`overflow-x-auto rounded-xl ${focusClass}`}
                    >
                      <table className="w-full min-w-[960px] text-left text-sm">
                        <caption className="sr-only">
                          Coverage matrix: 50 states and D.C. BI minima are in
                          thousands per person / per occurrence.
                        </caption>
                        <thead className="border-b border-border bg-muted text-muted-foreground">
                          <tr>
                            {[
                              "State",
                              "BI Min",
                              "PD Min",
                              "PIP",
                              "PIP Min",
                              "UM/UIM",
                              "Internal MD Floor (unverified)",
                              "Notes",
                            ].map(label => (
                              <th
                                key={label}
                                scope="col"
                                className="px-3 py-3 text-xs font-semibold"
                              >
                                {label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {stateEntries.map(([code, state]) => (
                            <tr
                              key={code}
                              data-coverage-state={code}
                              className="border-b border-border align-top last:border-0"
                            >
                              <th scope="row" className="px-3 py-3 font-medium">
                                <span className="mr-2 font-mono text-xs text-muted-foreground">
                                  {code}
                                </span>
                                {state.name}
                                <div>
                                  <OperatingState code={code} />
                                </div>
                              </th>
                              <td className="whitespace-nowrap px-3 py-3 font-mono">
                                <AuditedFact code={code} path="coverage.bi" />
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 font-mono">
                                <AuditedFact code={code} path="coverage.pd" />
                              </td>
                              <td className="px-3 py-3">
                                <AuditedFact code={code} path="coverage.pip" />
                              </td>
                              <td className="px-3 py-3">
                                <AuditedFact
                                  code={code}
                                  path="coverage.pipMin"
                                />
                              </td>
                              <td className="px-3 py-3">
                                <AuditedFact
                                  code={code}
                                  path="coverage.umNotes"
                                />
                              </td>
                              <td className="px-3 py-3">
                                {state.mdFloor ? "Yes" : "No"}
                              </td>
                              <td className="max-w-72 px-3 py-3 leading-6">
                                {state.notes || "—"}
                                <EvidenceDetails
                                  code={code}
                                  category={"coverage"}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {activeTab === "unauth" && (
            <>
              <Notice warning>
                <strong>Internal rules only — not verified public law.</strong>{" "}
                Listed deny/extend classifications require the actual policy and
                permission facts. No automatic denial or extension follows from
                this audit. <strong>Denial States (MD, GA, VA, IL):</strong>{" "}
                {DENIAL_NOTICE}
              </Notice>
              {count === 0 ? (
                emptyState
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  {(["extend", "deny"] as const).map(rule => {
                    const entries = listedRules.filter(
                      entry => entry.rule === rule
                    );
                    return entries.length ? (
                      <section
                        key={rule}
                        className={sectionClass}
                        aria-label={
                          rule === "extend"
                            ? "Extend Minimums"
                            : "Deny Coverage"
                        }
                      >
                        <h3 className="font-semibold">{entries[0].title}</h3>
                        <p className="mt-1 text-sm leading-6 text-muted-foreground">
                          {entries[0].description}
                        </p>
                        <ul className="mt-3 divide-y divide-border">
                          {entries.map(entry => (
                            <li
                              key={entry.code}
                              data-listed-rule={entry.code}
                              className="flex flex-wrap items-center justify-between gap-2 py-3"
                            >
                              <span className="text-sm">
                                <span className="mr-2 font-mono text-muted-foreground">
                                  {entry.code}
                                </span>
                                {STATE_DATA[entry.code].name}
                              </span>
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => viewCoverage(entry.code)}
                                className={`min-h-11 transition-none ${focusClass}`}
                                aria-label={`View ${STATE_DATA[entry.code].name} coverage`}
                              >
                                View limits
                              </Button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : null;
                  })}
                </div>
              )}
              <section className={sectionClass}>
                <h3 className="font-semibold">
                  4-Step Unauthorized Driver Process
                </h3>
                <ol className="mt-4 space-y-4">
                  {UNAUTH_STEPS.map(step => (
                    <li key={step.n} className="flex items-start gap-3">
                      <span
                        aria-hidden="true"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-accent text-xs font-semibold text-accent-foreground"
                      >
                        {step.n}
                      </span>
                      <div className="text-sm leading-6">
                        <strong>{step.title}</strong> — {step.body}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          )}

          {activeTab === "tl" && (
            <>
              <Notice>{TOTAL_LOSS_NOTICE}</Notice>
              {count === 0 ? (
                emptyState
              ) : (
                <>
                  <div
                    className="space-y-3 md:hidden"
                    aria-label="Total loss fee state cards"
                  >
                    {feeEntries.map(([code, state]) => (
                      <article
                        key={code}
                        data-fee-state={code}
                        className={sectionClass}
                      >
                        <h3 className="flex flex-wrap items-baseline gap-2 font-semibold">
                          <span className="font-mono text-sm text-muted-foreground">
                            {code}
                          </span>
                          {state.name}
                        </h3>
                        <OperatingState code={code} />
                        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
                          <Fact label="TL tax inclusion (conditional)">
                            <AuditedFact code={code} path="fees.tax" />
                          </Fact>
                          <Fact label="Acquisition tax / levy">
                            <AuditedFact code={code} path="fees.taxRate" />
                          </Fact>
                          <Fact label="Acquisition title component">
                            <AuditedFact code={code} path="fees.titleAmt" />
                          </Fact>
                          <Fact label="License/registration (scoped)">
                            <AuditedFact code={code} path="fees.regAmt" />
                          </Fact>
                        </dl>
                        <div className="mt-4 border-t border-border pt-3">
                          <p className="text-xs font-medium text-muted-foreground">
                            Notes
                          </p>
                          <p className="mt-1 break-words text-sm leading-6">
                            {state.notes || "—"}
                          </p>
                          <EvidenceDetails code={code} category="fees" />
                        </div>
                      </article>
                    ))}
                  </div>
                  <div className="hidden min-w-0 rounded-xl border border-border bg-card text-card-foreground md:block">
                    <div
                      tabIndex={0}
                      role="region"
                      aria-label="Total loss fees, scroll horizontally for all columns"
                      className={`overflow-x-auto rounded-xl ${focusClass}`}
                    >
                      <table className="w-full min-w-[800px] text-left text-sm">
                        <caption className="sr-only">
                          State-level total loss fees for 50 states and D.C.;
                          verify current county rates.
                        </caption>
                        <thead className="border-b border-border bg-muted text-muted-foreground">
                          <tr>
                            {[
                              "State",
                              "TL tax inclusion (conditional)",
                              "Acquisition tax / levy",
                              "Acquisition title component",
                              "License/registration (scoped)",
                              "Notes",
                            ].map(label => (
                              <th
                                key={label}
                                scope="col"
                                className="px-3 py-3 text-xs font-semibold"
                              >
                                {label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {feeEntries.map(([code, state]) => (
                            <tr
                              key={code}
                              data-fee-state={code}
                              className="border-b border-border align-top last:border-0"
                            >
                              <th scope="row" className="px-3 py-3 font-medium">
                                <span className="mr-2 font-mono text-xs text-muted-foreground">
                                  {code}
                                </span>
                                {state.name}
                                <div>
                                  <OperatingState code={code} />
                                </div>
                              </th>
                              <td className="px-3 py-3">
                                <AuditedFact code={code} path="fees.tax" />
                              </td>
                              <td className="px-3 py-3 font-mono">
                                <AuditedFact code={code} path="fees.taxRate" />
                              </td>
                              <td className="px-3 py-3 font-mono">
                                <AuditedFact code={code} path="fees.titleAmt" />
                              </td>
                              <td className="px-3 py-3">
                                <AuditedFact code={code} path="fees.regAmt" />
                              </td>
                              <td className="max-w-72 px-3 py-3 leading-6">
                                {state.notes || "—"}
                                <EvidenceDetails
                                  code={code}
                                  category={
                                    activeTab === "tl" ? "fees" : "coverage"
                                  }
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {activeTab === "protocols" && (
            <>
              <Notice>{MAIL_NOTICE}</Notice>
              {count === 0 ? (
                emptyState
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  {mailCards.map(card => (
                    <section key={card.title} className={sectionClass}>
                      <h3 className="font-semibold">{card.title}</h3>
                      <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6">
                        {card.items.map(item => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </ResourcePageFrame>
    </WhipLayout>
  );
}

import { useRef, useState, type ReactNode, type KeyboardEvent } from "react";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { AlertTriangle, BookOpen, Info, Search, RotateCcw } from "lucide-react";

// ── State Coverage Data (from CKB source) ────────────────────────────────────
// prettier-ignore
export const STATE_DATA: Record<string, {
  name: string; bi: string; pd: string; pip: boolean; pipMin: string | null;
  um: boolean; umNotes: string; mdFloor: boolean; notes: string;
}> = {
  "AL": { name:"Alabama",           bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:false, umNotes:"Optional",     mdFloor:false, notes:"" },
  "AK": { name:"Alaska",            bi:"50/100", pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:true,  notes:"MD floor applies on BI/PD" },
  "AZ": { name:"Arizona",           bi:"25/50",  pd:"15",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "AR": { name:"Arkansas",          bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "CA": { name:"California",        bi:"15/30",  pd:"5",   pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:true,  notes:"MD floor applies; CA limits low — MD floor triggers" },
  "CO": { name:"Colorado",          bi:"25/50",  pd:"15",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "CT": { name:"Connecticut",       bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "DE": { name:"Delaware",          bi:"25/50",  pd:"10",  pip:true,  pipMin:"15",   um:true,  umNotes:"Required",     mdFloor:true,  notes:"Unauth: extend minimums" },
  "DC": { name:"Dist. of Columbia", bi:"25/50",  pd:"10",  pip:true,  pipMin:"50",   um:true,  umNotes:"Required",     mdFloor:true,  notes:"Unauth: extend minimums" },
  "FL": { name:"Florida",           bi:"10/20",  pd:"10",  pip:true,  pipMin:"10",   um:false, umNotes:"Optional",     mdFloor:true,  notes:"Unauth: extend minimums; MD floor triggers on BI" },
  "GA": { name:"Georgia",           bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:false, umNotes:"Not mandated", mdFloor:true,  notes:"MD floor applies to BI only. PIP/UM not mandated. Unauth: deny" },
  "HI": { name:"Hawaii",            bi:"20/40",  pd:"10",  pip:true,  pipMin:"10",   um:true,  umNotes:"Required",     mdFloor:true,  notes:"Unauth: extend minimums" },
  "ID": { name:"Idaho",             bi:"25/50",  pd:"15",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "IL": { name:"Illinois",          bi:"25/50",  pd:"20",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"Unauth: deny" },
  "IN": { name:"Indiana",           bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "IA": { name:"Iowa",              bi:"20/40",  pd:"15",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:true,  notes:"MD floor applies" },
  "KS": { name:"Kansas",            bi:"25/50",  pd:"25",  pip:true,  pipMin:"4.5",  um:true,  umNotes:"Required",     mdFloor:false, notes:"Unauth: extend minimums" },
  "KY": { name:"Kentucky",          bi:"25/50",  pd:"25",  pip:true,  pipMin:"10",   um:true,  umNotes:"Required",     mdFloor:false, notes:"Unauth: extend minimums" },
  "LA": { name:"Louisiana",         bi:"15/30",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:true,  notes:"MD floor on BI" },
  "ME": { name:"Maine",             bi:"50/100", pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "MD": { name:"Maryland",          bi:"30/60",  pd:"15",  pip:true,  pipMin:"2.5",  um:true,  umNotes:"Required",     mdFloor:false, notes:"HOME STATE — floor limits. UAD: deny coverage." },
  "MA": { name:"Massachusetts",     bi:"20/40",  pd:"5",   pip:true,  pipMin:"8",    um:true,  umNotes:"Required",     mdFloor:true,  notes:"Unauth: extend minimums; MD floor on BI/PD" },
  "MI": { name:"Michigan",          bi:"50/100", pd:"10",  pip:true,  pipMin:"Unlim",um:true,  umNotes:"Required",     mdFloor:false, notes:"Unauth: extend minimums; unlimited PIP" },
  "MN": { name:"Minnesota",         bi:"30/60",  pd:"10",  pip:true,  pipMin:"40",   um:true,  umNotes:"Required",     mdFloor:false, notes:"Unauth: extend minimums" },
  "MS": { name:"Mississippi",       bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:false, umNotes:"Optional",     mdFloor:false, notes:"" },
  "MO": { name:"Missouri",          bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "MT": { name:"Montana",           bi:"25/50",  pd:"20",  pip:false, pipMin:null,   um:false, umNotes:"Optional",     mdFloor:false, notes:"" },
  "NE": { name:"Nebraska",          bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "NV": { name:"Nevada",            bi:"25/50",  pd:"20",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "NH": { name:"New Hampshire",     bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"No mandatory liability" },
  "NJ": { name:"New Jersey",        bi:"15/30",  pd:"5",   pip:true,  pipMin:"15",   um:true,  umNotes:"Required",     mdFloor:true,  notes:"MD floor on BI/PD" },
  "NM": { name:"New Mexico",        bi:"25/50",  pd:"10",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "NY": { name:"New York",          bi:"25/50",  pd:"10",  pip:true,  pipMin:"50",   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "NC": { name:"North Carolina",    bi:"30/60",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "ND": { name:"North Dakota",      bi:"25/50",  pd:"25",  pip:true,  pipMin:"30",   um:true,  umNotes:"Required",     mdFloor:false, notes:"Unauth: extend minimums" },
  "OH": { name:"Ohio",              bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "OK": { name:"Oklahoma",          bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "OR": { name:"Oregon",            bi:"25/50",  pd:"20",  pip:true,  pipMin:"15",   um:true,  umNotes:"Required",     mdFloor:false, notes:"Unauth: extend minimums" },
  "PA": { name:"Pennsylvania",      bi:"15/30",  pd:"5",   pip:true,  pipMin:"5",    um:true,  umNotes:"Required",     mdFloor:true,  notes:"Unauth: extend minimums; MD floor on BI/PD" },
  "RI": { name:"Rhode Island",      bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "SC": { name:"South Carolina",    bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "SD": { name:"South Dakota",      bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "TN": { name:"Tennessee",         bi:"25/50",  pd:"15",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "TX": { name:"Texas",             bi:"30/60",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "UT": { name:"Utah",              bi:"25/65",  pd:"15",  pip:true,  pipMin:"3",    um:true,  umNotes:"Required",     mdFloor:false, notes:"Unauth: extend minimums" },
  "VT": { name:"Vermont",           bi:"25/50",  pd:"10",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "VA": { name:"Virginia",          bi:"50/100", pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"Limits updated Jan 1 2025 — 50/100/25. Unauth: deny" },
  "WA": { name:"Washington",        bi:"25/50",  pd:"10",  pip:true,  pipMin:"10",   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "WV": { name:"West Virginia",     bi:"25/50",  pd:"25",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "WI": { name:"Wisconsin",         bi:"25/50",  pd:"10",  pip:false, pipMin:null,   um:true,  umNotes:"Required",     mdFloor:false, notes:"" },
  "WY": { name:"Wyoming",           bi:"25/50",  pd:"20",  pip:false, pipMin:null,   um:false, umNotes:"Optional",     mdFloor:false, notes:"" },
};

// ── Total Loss Fee Data (Whip operating states) ───────────────────────────────
// prettier-ignore
export const TL_DATA: Record<string, { name: string; tax: boolean; taxRate: string; title: boolean; titleAmt: string; reg: boolean; regAmt: string; notes: string }> = {
  "AL": { name:"Alabama",       tax:true,  taxRate:"2%",           title:true,  titleAmt:"$18",        reg:false, regAmt:"—", notes:"Tax on ACV; title required" },
  "AK": { name:"Alaska",        tax:false, taxRate:"—",            title:true,  titleAmt:"$15",        reg:false, regAmt:"—", notes:"No state sales tax" },
  "AZ": { name:"Arizona",       tax:true,  taxRate:"5.6%",         title:true,  titleAmt:"$4",         reg:false, regAmt:"—", notes:"Tax on ACV settlement" },
  "AR": { name:"Arkansas",      tax:true,  taxRate:"6.5%",         title:true,  titleAmt:"$8",         reg:false, regAmt:"—", notes:"" },
  "CA": { name:"California",    tax:true,  taxRate:"7.25%+",       title:true,  titleAmt:"$21",        reg:true,  regAmt:"Prorated", notes:"Reg prorated; local tax may vary" },
  "CO": { name:"Colorado",      tax:true,  taxRate:"2.9%",         title:true,  titleAmt:"$7.20",      reg:false, regAmt:"—", notes:"" },
  "CT": { name:"Connecticut",   tax:true,  taxRate:"6.35%",        title:true,  titleAmt:"$25",        reg:false, regAmt:"—", notes:"" },
  "DE": { name:"Delaware",      tax:true,  taxRate:"4.25%",        title:true,  titleAmt:"$35",        reg:false, regAmt:"—", notes:"" },
  "DC": { name:"D.C.",          tax:true,  taxRate:"6%",           title:true,  titleAmt:"$26",        reg:false, regAmt:"—", notes:"" },
  "FL": { name:"Florida",       tax:true,  taxRate:"6%+",          title:true,  titleAmt:"$75.25",     reg:false, regAmt:"—", notes:"Local surtax may apply; title fee varies by county" },
  "GA": { name:"Georgia",       tax:true,  taxRate:"6.6% TAVT",    title:true,  titleAmt:"$18",        reg:false, regAmt:"—", notes:"TAVT is one-time title tax; not sales tax" },
  "HI": { name:"Hawaii",        tax:true,  taxRate:"4%",           title:true,  titleAmt:"$5",         reg:false, regAmt:"—", notes:"" },
  "ID": { name:"Idaho",         tax:true,  taxRate:"6%",           title:true,  titleAmt:"$14",        reg:false, regAmt:"—", notes:"" },
  "IL": { name:"Illinois",      tax:true,  taxRate:"6.25%",        title:true,  titleAmt:"$150",       reg:false, regAmt:"—", notes:"Title fee is high in IL" },
  "IN": { name:"Indiana",       tax:true,  taxRate:"7%",           title:true,  titleAmt:"$15",        reg:false, regAmt:"—", notes:"" },
  "IA": { name:"Iowa",          tax:true,  taxRate:"5%",           title:true,  titleAmt:"$25",        reg:false, regAmt:"—", notes:"" },
  "KS": { name:"Kansas",        tax:true,  taxRate:"6.5%",         title:true,  titleAmt:"$10",        reg:false, regAmt:"—", notes:"" },
  "KY": { name:"Kentucky",      tax:true,  taxRate:"6%",           title:true,  titleAmt:"$9",         reg:false, regAmt:"—", notes:"" },
  "LA": { name:"Louisiana",     tax:true,  taxRate:"4.45%",        title:true,  titleAmt:"$68.50",     reg:false, regAmt:"—", notes:"" },
  "ME": { name:"Maine",         tax:true,  taxRate:"5.5%",         title:true,  titleAmt:"$33",        reg:false, regAmt:"—", notes:"" },
  "MD": { name:"Maryland",      tax:true,  taxRate:"6%",           title:true,  titleAmt:"$100",       reg:true,  regAmt:"Prorated", notes:"HOME STATE — title + reg both reimbursable" },
  "MA": { name:"Massachusetts", tax:true,  taxRate:"6.25%",        title:true,  titleAmt:"$75",        reg:false, regAmt:"—", notes:"" },
  "MI": { name:"Michigan",      tax:true,  taxRate:"6%",           title:true,  titleAmt:"$15",        reg:false, regAmt:"—", notes:"" },
  "MN": { name:"Minnesota",     tax:true,  taxRate:"6.5%",         title:true,  titleAmt:"$8.25",      reg:false, regAmt:"—", notes:"" },
  "MS": { name:"Mississippi",   tax:true,  taxRate:"5%",           title:true,  titleAmt:"$9",         reg:false, regAmt:"—", notes:"" },
  "MO": { name:"Missouri",      tax:true,  taxRate:"4.225%",       title:true,  titleAmt:"$8.50",      reg:false, regAmt:"—", notes:"" },
  "MT": { name:"Montana",       tax:false, taxRate:"—",            title:true,  titleAmt:"$12",        reg:false, regAmt:"—", notes:"No sales tax" },
  "NE": { name:"Nebraska",      tax:true,  taxRate:"5.5%",         title:true,  titleAmt:"$10",        reg:false, regAmt:"—", notes:"" },
  "NV": { name:"Nevada",        tax:true,  taxRate:"6.85%",        title:true,  titleAmt:"$28.25",     reg:false, regAmt:"—", notes:"" },
  "NH": { name:"New Hampshire", tax:false, taxRate:"—",            title:true,  titleAmt:"$25",        reg:false, regAmt:"—", notes:"No sales tax" },
  "NJ": { name:"New Jersey",    tax:true,  taxRate:"6.625%",       title:true,  titleAmt:"$60",        reg:false, regAmt:"—", notes:"" },
  "NM": { name:"New Mexico",    tax:true,  taxRate:"4%",           title:true,  titleAmt:"$5",         reg:false, regAmt:"—", notes:"" },
  "NY": { name:"New York",      tax:true,  taxRate:"4%+",          title:true,  titleAmt:"$50",        reg:false, regAmt:"—", notes:"Local tax adds 4–5%" },
  "NC": { name:"North Carolina",tax:true,  taxRate:"3%",           title:true,  titleAmt:"$56",        reg:false, regAmt:"—", notes:"" },
  "ND": { name:"North Dakota",  tax:true,  taxRate:"5%",           title:true,  titleAmt:"$5",         reg:false, regAmt:"—", notes:"" },
  "OH": { name:"Ohio",          tax:true,  taxRate:"5.75%",        title:true,  titleAmt:"$15",        reg:false, regAmt:"—", notes:"" },
  "OK": { name:"Oklahoma",      tax:true,  taxRate:"3.25%",        title:true,  titleAmt:"$11",        reg:false, regAmt:"—", notes:"" },
  "OR": { name:"Oregon",        tax:false, taxRate:"—",            title:true,  titleAmt:"$77",        reg:false, regAmt:"—", notes:"No sales tax; title fee higher" },
  "PA": { name:"Pennsylvania",  tax:true,  taxRate:"6%",           title:true,  titleAmt:"$55",        reg:false, regAmt:"—", notes:"" },
  "RI": { name:"Rhode Island",  tax:true,  taxRate:"7%",           title:true,  titleAmt:"$52.50",     reg:false, regAmt:"—", notes:"" },
  "SC": { name:"South Carolina",tax:true,  taxRate:"5% (max $500)",title:true,  titleAmt:"$15",        reg:false, regAmt:"—", notes:"Tax capped at $500" },
  "SD": { name:"South Dakota",  tax:true,  taxRate:"4%",           title:true,  titleAmt:"$10",        reg:false, regAmt:"—", notes:"" },
  "TN": { name:"Tennessee",     tax:true,  taxRate:"7%",           title:true,  titleAmt:"$11",        reg:false, regAmt:"—", notes:"" },
  "TX": { name:"Texas",         tax:true,  taxRate:"6.25%",        title:true,  titleAmt:"$28 + $2.50",reg:false, regAmt:"—", notes:"Standard + processing fee" },
  "UT": { name:"Utah",          tax:true,  taxRate:"6.85%",        title:true,  titleAmt:"$6",         reg:false, regAmt:"—", notes:"" },
  "VT": { name:"Vermont",       tax:true,  taxRate:"6%",           title:true,  titleAmt:"$35",        reg:false, regAmt:"—", notes:"" },
  "VA": { name:"Virginia",      tax:true,  taxRate:"4.15% Reg Tax",title:true,  titleAmt:"$15",        reg:false, regAmt:"—", notes:"Vehicle sales and use tax" },
  "WA": { name:"Washington",    tax:true,  taxRate:"6.5%",         title:true,  titleAmt:"$15",        reg:false, regAmt:"—", notes:"" },
  "WV": { name:"West Virginia", tax:true,  taxRate:"6%",           title:true,  titleAmt:"$10",        reg:false, regAmt:"—", notes:"" },
  "WI": { name:"Wisconsin",     tax:true,  taxRate:"5%",           title:true,  titleAmt:"$69.50",     reg:false, regAmt:"—", notes:"" },
  "WY": { name:"Wyoming",       tax:true,  taxRate:"4%",           title:true,  titleAmt:"$15",        reg:false, regAmt:"—", notes:"" },
};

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
  "Tax, title, and registration fees are reimbursable on top of ACV. Rates shown are state-level; local taxes may vary. Always verify with the current tax rate for the county of registration.";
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
      (coverageFilter === "no-um" && !state.um) ||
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
      (feeFilter === "no-tax" && !state.tax) ||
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
        "Whip extends statutory minimums to unauthorized drivers in these states.",
    })),
    ...UNAUTH_DENY.map(code => ({
      code,
      rule: "deny" as const,
      title: "Deny Coverage",
      description:
        "Coverage may be denied for unauthorized drivers in these states:",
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
          <strong>Reference, not a live determination.</strong> Existing CKB
          reference values are preserved here and have not been revalidated.
          Confirm current requirements and the applicable policy before making a
          coverage decision.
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
                    <option value="pip">PIP: Yes</option>
                    <option value="um">UM/UIM: Required</option>
                    <option value="no-um">
                      UM/UIM: Optional / not mandated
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
                    <option value="tax">Sales tax: Yes</option>
                    <option value="no-tax">Sales tax: No</option>
                    <option value="registration">
                      Registration reimbursable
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
                uninsured / underinsured motorist. “MD floor” is the existing
                reference flag. Whip operating states have a text badge, not
                just a color highlight.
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
                          <Fact label="BI Min (thousands)">{state.bi}</Fact>
                          <Fact label="PD Min">${state.pd}k</Fact>
                          <Fact label="PIP">{state.pip ? "Yes" : "No"}</Fact>
                          <Fact label="PIP Min">
                            {pipMinimum(state.pipMin)}
                          </Fact>
                          <Fact label="UM/UIM">{state.umNotes}</Fact>
                          <Fact label="MD Floor">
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
                              "MD Floor",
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
                                {state.bi}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 font-mono">
                                ${state.pd}k
                              </td>
                              <td className="px-3 py-3">
                                {state.pip ? "Yes" : "No"}
                              </td>
                              <td className="px-3 py-3">
                                {pipMinimum(state.pipMin)}
                              </td>
                              <td className="px-3 py-3">{state.umNotes}</td>
                              <td className="px-3 py-3">
                                {state.mdFloor ? "Yes" : "No"}
                              </td>
                              <td className="max-w-72 px-3 py-3 leading-6">
                                {state.notes || "—"}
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
                <strong>Denial States (MD, GA, VA, IL):</strong> {DENIAL_NOTICE}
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
                          <Fact label="Sales Tax">
                            {state.tax ? "Yes" : "No"}
                          </Fact>
                          <Fact label="Tax Rate">{state.taxRate}</Fact>
                          <Fact label="Title Fee">
                            {state.title ? state.titleAmt : "—"}
                          </Fact>
                          <Fact label="Reg Fee">
                            {state.reg ? state.regAmt : "—"}
                          </Fact>
                        </dl>
                        <div className="mt-4 border-t border-border pt-3">
                          <p className="text-xs font-medium text-muted-foreground">
                            Notes
                          </p>
                          <p className="mt-1 break-words text-sm leading-6">
                            {state.notes || "—"}
                          </p>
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
                              "Sales Tax",
                              "Tax Rate",
                              "Title Fee",
                              "Reg Fee",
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
                                {state.tax ? "Yes" : "No"}
                              </td>
                              <td className="px-3 py-3 font-mono">
                                {state.taxRate}
                              </td>
                              <td className="px-3 py-3 font-mono">
                                {state.title ? state.titleAmt : "—"}
                              </td>
                              <td className="px-3 py-3">
                                {state.reg ? state.regAmt : "—"}
                              </td>
                              <td className="max-w-72 px-3 py-3 leading-6">
                                {state.notes || "—"}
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

import { useState, useCallback, useEffect, useRef } from "react";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Info,
  Plus,
  Trash2,
  Copy,
  Check,
  Calculator,
  Download,
} from "lucide-react";
import { toast } from "sonner";
import { jsPDF } from "jspdf";
import {
  createClaimantDraft,
  validateAllocationDraft,
  type AllocationDraft,
  type ClaimantDraft,
  type InputIssue,
} from "./proRataInputs";

// ─── State Data (exact from HTML spec) ────────────────────────────────────────
export const STATES: Record<
  string,
  {
    name: string;
    biPP: number;
    biOcc: number;
    pd: number;
    doctrine: "contributory" | "mod50" | "mod51";
    bar: number;
    noFault: boolean;
    notes: string[];
  }
> = {
  MD: {
    name: "Maryland",
    biPP: 30000,
    biOcc: 60000,
    pd: 15000,
    doctrine: "contributory",
    bar: 0,
    noFault: false,
    notes: [
      "Pure contributory negligence — any claimant fault bars BI recovery entirely.",
      "Last clear chance exception may apply — flag for outside counsel if disputed.",
    ],
  },
  GA: {
    name: "Georgia",
    biPP: 25000,
    biOcc: 50000,
    pd: 25000,
    doctrine: "mod50",
    bar: 50,
    noFault: false,
    notes: [
      "Modified comparative negligence — 50% bar.",
      "Georgia follows first-come, first-served for BI. Once the per-occurrence limit is exhausted, remaining claimants receive $0.",
    ],
  },
  IL: {
    name: "Illinois",
    biPP: 25000,
    biOcc: 50000,
    pd: 20000,
    doctrine: "mod51",
    bar: 51,
    noFault: false,
    notes: ["Modified comparative negligence — 51% bar."],
  },
  FL: {
    name: "Florida",
    biPP: 10000,
    biOcc: 20000,
    pd: 10000,
    doctrine: "mod51",
    bar: 51,
    noFault: true,
    notes: [
      "Florida has no statutory BI minimum. BI limits shown are statutory PIP minimums only.",
      "Verify member's actual BI policy limit before calculating. No-fault state — PIP pays medical regardless of fault.",
    ],
  },
  VA: {
    name: "Virginia",
    biPP: 50000,
    biOcc: 100000,
    pd: 25000,
    doctrine: "contributory",
    bar: 0,
    noFault: false,
    notes: [
      "Pure contributory negligence — any claimant fault bars BI recovery entirely.",
      "Last clear chance exception may apply — flag for outside counsel if disputed.",
    ],
  },
  PA: {
    name: "Pennsylvania",
    biPP: 15000,
    biOcc: 30000,
    pd: 5000,
    doctrine: "mod51",
    bar: 51,
    noFault: true,
    notes: [
      "Choice no-fault state. PIP required. BI claim viability depends on tort election — verify with claimant's carrier.",
    ],
  },
  NJ: {
    name: "New Jersey",
    biPP: 35000,
    biOcc: 70000,
    pd: 25000,
    doctrine: "mod51",
    bar: 51,
    noFault: true,
    notes: [
      "Choice no-fault (updated Jan 1, 2026). Basic policy holders may not have BI coverage — verify policy tier before making BI payment.",
    ],
  },
  MA: {
    name: "Massachusetts",
    biPP: 25000,
    biOcc: 50000,
    pd: 30000,
    doctrine: "mod51",
    bar: 51,
    noFault: true,
    notes: [
      "No-fault / PIP state. PIP ($8,000) pays medical first regardless of fault.",
      "BI serious injury threshold applies before tort recovery is available.",
    ],
  },
  TX: {
    name: "Texas",
    biPP: 30000,
    biOcc: 60000,
    pd: 25000,
    doctrine: "mod51",
    bar: 51,
    noFault: false,
    notes: [],
  },
};

// ─── Types ─────────────────────────────────────────────────────────────────────
export interface Claimant {
  id: string;
  name: string;
  carrier: string;
  fault: number;
  pd: number;
  pdDed: number;
  pdOop: number;
  bi: number;
  biOop: number;
  demandDate: string;
}
interface PDResult extends Claimant {
  total: number;
  firstDollarPayment: number;
  dedPayment: number;
  oopPayment: number;
  damagesShare: number;
  damagesPayment: number;
  payment: number;
  blocked: boolean;
  reason: string;
  firstDollarProRataApplied: boolean;
}
interface BIResult extends Claimant {
  total: number;
  payment: number;
  blocked: boolean;
  reason: string;
  exhaustedNow: boolean;
}
export interface CalcResult {
  stateCode: string;
  s: (typeof STATES)[string];
  memberFault: number;
  pdLimit: number;
  biLimitPP: number;
  biLimitOcc: number;
  availPD: number;
  availBIPP: number;
  availBIOcc: number;
  calcType: string;
  claimNum: string;
  pdResults: PDResult[];
  biResults: BIResult[];
  biExhausted: boolean;
  biExhaustedAt: string | null;
}

// ─── Helpers ───────────────────────────────────────────────────────────────────
function fmt(n: number): string {
  return (
    "$" +
    n.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}
function doctrineLabel(d: string): string {
  if (d === "contributory") return "Pure Contributory Negligence";
  if (d === "mod50") return "Modified Comparative — 50% Bar";
  if (d === "mod51") return "Modified Comparative — 51% Bar";
  return d;
}
function newClaimant(): Claimant {
  return {
    id: crypto.randomUUID(),
    name: "",
    carrier: "",
    fault: 0,
    pd: 0,
    pdDed: 0,
    pdOop: 0,
    bi: 0,
    biOop: 0,
    demandDate: "",
  };
}

// ─── Core Calculation (exact port of HTML logic) ───────────────────────────────
export function runCalc(
  stateCode: string,
  memberFault: number,
  pdLimit: number,
  biLimitPP: number,
  biLimitOcc: number,
  calcType: string,
  claimNum: string,
  claimants: Claimant[]
): CalcResult {
  const s = STATES[stateCode];
  const availPD = pdLimit * (memberFault / 100);
  const availBIPP = biLimitPP * (memberFault / 100);
  const availBIOcc = biLimitOcc * (memberFault / 100);
  const pdResults: PDResult[] = [];
  if (calcType !== "bi") {
    const totalFirstDollar = claimants.reduce(
      (sum, c) => sum + (c.pdDed || 0) + (c.pdOop || 0),
      0
    );
    if (memberFault === 0) {
      claimants.forEach(c =>
        pdResults.push({
          ...c,
          total: c.pd + (c.pdDed || 0) + c.pdOop,
          firstDollarPayment: 0,
          dedPayment: 0,
          oopPayment: 0,
          damagesShare: 0,
          damagesPayment: 0,
          payment: 0,
          blocked: true,
          reason: "Member has 0% fault — no payment available.",
          firstDollarProRataApplied: false,
        })
      );
    } else if (totalFirstDollar >= availPD) {
      claimants.forEach(c => {
        const fd = (c.pdDed || 0) + (c.pdOop || 0);
        const share = totalFirstDollar > 0 ? fd / totalFirstDollar : 0;
        const fdPayment = Math.min(availPD * share, fd);
        pdResults.push({
          ...c,
          total: c.pd + (c.pdDed || 0) + c.pdOop,
          firstDollarPayment: fdPayment,
          dedPayment: c.pdDed || 0,
          oopPayment: c.pdOop || 0,
          damagesShare: 0,
          damagesPayment: 0,
          payment: fdPayment,
          blocked: false,
          reason: "",
          firstDollarProRataApplied: true,
        });
      });
    } else {
      const pool = availPD - totalFirstDollar;
      const totalRepairs = claimants.reduce((sum, c) => sum + c.pd, 0);
      claimants.forEach(c => {
        const fd = (c.pdDed || 0) + (c.pdOop || 0);
        const repShare = totalRepairs > 0 ? c.pd / totalRepairs : 0;
        const repPmt = Math.min(pool * repShare, c.pd);
        pdResults.push({
          ...c,
          total: c.pd + (c.pdDed || 0) + c.pdOop,
          firstDollarPayment: fd,
          dedPayment: c.pdDed || 0,
          oopPayment: c.pdOop || 0,
          damagesShare: repShare,
          damagesPayment: repPmt,
          payment: fd + repPmt,
          blocked: false,
          reason: "",
          firstDollarProRataApplied: false,
        });
      });
    }
  }
  const biResults: BIResult[] = [];
  let biExhausted = false,
    biExhaustedAt: string | null = null;
  if (calcType !== "pd") {
    let remaining = availBIOcc;
    const sorted =
      stateCode === "GA"
        ? [...claimants].sort((a, b) => {
            if (!a.demandDate && !b.demandDate) return 0;
            if (!a.demandDate) return 1;
            if (!b.demandDate) return -1;
            return (
              new Date(a.demandDate).getTime() -
              new Date(b.demandDate).getTime()
            );
          })
        : [...claimants];
    if (stateCode === "GA") {
      sorted.forEach(c => {
        const total = c.bi + c.biOop;
        let payment = 0,
          blocked = false,
          reason = "",
          exhaustedNow = false;
        if (memberFault === 0) {
          blocked = true;
          reason = "Member has 0% fault.";
        } else if (s.doctrine === "contributory" && c.fault > 0) {
          blocked = true;
          reason = `Claimant has ${c.fault}% fault — bars recovery (contributory negligence).`;
        } else if (s.doctrine !== "contributory" && c.fault >= s.bar) {
          blocked = true;
          reason = `Claimant's ${c.fault}% fault meets or exceeds the ${s.bar}% bar.`;
        } else if (remaining <= 0) {
          blocked = true;
          reason = "BI per-occurrence limit exhausted (GA first-come rule).";
          biExhausted = true;
        } else {
          payment = Math.min(availBIPP, total, remaining);
          if (remaining - payment <= 0) {
            exhaustedNow = true;
            biExhaustedAt = c.name;
          }
          remaining -= payment;
          if (remaining < 0) remaining = 0;
        }
        biResults.push({ ...c, total, payment, blocked, reason, exhaustedNow });
      });
    } else {
      const totalClaimed = sorted.reduce((sum, c) => sum + c.bi + c.biOop, 0);
      sorted.forEach(c => {
        const total = c.bi + c.biOop;
        let payment = 0,
          blocked = false,
          reason = "";
        if (memberFault === 0) {
          blocked = true;
          reason = "Member has 0% fault.";
        } else if (s.doctrine === "contributory" && c.fault > 0) {
          blocked = true;
          reason = `Claimant has ${c.fault}% fault — bars recovery (contributory negligence).`;
        } else if (s.doctrine !== "contributory" && c.fault >= s.bar) {
          blocked = true;
          reason = `Claimant's ${c.fault}% fault meets or exceeds the ${s.bar}% bar.`;
        } else {
          const share = totalClaimed > 0 ? total / totalClaimed : 0;
          payment = Math.min(availBIPP, Math.min(availBIOcc * share, total));
        }
        biResults.push({
          ...c,
          total,
          payment,
          blocked,
          reason,
          exhaustedNow: false,
        });
      });
    }
  }
  return {
    stateCode,
    s,
    memberFault,
    pdLimit,
    biLimitPP,
    biLimitOcc,
    availPD,
    availBIPP,
    availBIOcc,
    calcType,
    claimNum,
    pdResults,
    biResults,
    biExhausted,
    biExhaustedAt,
  };
}

// ─── Snapsheet Note ────────────────────────────────────────────────────────────
export function genSnapsheet(r: CalcResult): string {
  const today = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  let t = `PRO RATA CALC — ${today}\nClaim: ${r.claimNum} | State: ${r.s.name} | Member Fault: ${r.memberFault}%\nDoctrine: ${doctrineLabel(r.s.doctrine)}\n─────────────────────────────────────\n`;
  if (r.calcType !== "bi" && r.pdResults.length > 0) {
    const allFD = r.pdResults.reduce(
      (s, x) => s + (x.pdDed || 0) + (x.pdOop || 0),
      0
    );
    const pool = Math.max(0, r.availPD - allFD);
    const totalPD = r.pdResults.reduce((s, x) => s + x.payment, 0);
    t += `PROPERTY DAMAGE\nLimit: ${fmt(r.pdLimit)} | Available (${r.memberFault}%): ${fmt(r.availPD)}\nTotal First-Dollar: ${fmt(allFD)} | Pool for Repairs: ${fmt(pool)}\n\n`;
    r.pdResults.forEach((c, i) => {
      t += `  Claimant ${i + 1}: ${c.name || "Unnamed"}\n  Repairs: ${fmt(c.pd || 0)} | Ded: ${fmt(c.pdDed || 0)} | OOP: ${fmt(c.pdOop || 0)}\n`;
      if (c.blocked) t += `  Payment: $0.00 — ${c.reason}\n`;
      else
        t += `  First-Dollar: ${fmt(c.firstDollarPayment || 0)}\n  Repairs Pro Rata (${((c.damagesShare || 0) * 100).toFixed(1)}%): ${fmt(c.damagesPayment || 0)}\n  TOTAL: ${fmt(c.payment)}\n`;
      t += "\n";
    });
    t += `Total PD Issued: ${fmt(totalPD)}\n─────────────────────────────────────\n`;
  }
  if (r.calcType !== "pd" && r.biResults.length > 0) {
    const totalBI = r.biResults.reduce((s, x) => s + x.payment, 0);
    t += `BODILY INJURY\nLimits: ${fmt(r.biLimitPP)}/person | ${fmt(r.biLimitOcc)}/occ\nAvailable: ${fmt(r.availBIPP)}/pp | ${fmt(r.availBIOcc)}/occ\n`;
    if (r.stateCode === "GA") t += `Rule: First-come, first-served (GA)\n`;
    t += "\n";
    r.biResults.forEach((c, i) => {
      t += `  Claimant ${i + 1}: ${c.name || "Unnamed"}${c.demandDate ? ` | Demand: ${c.demandDate}` : ""}\n  BI Claimed: ${fmt(c.total)}\n`;
      if (c.blocked) t += `  Payment: $0.00 — ${c.reason}\n`;
      else t += `  TOTAL: ${fmt(c.payment)}\n`;
      t += "\n";
    });
    t += `Total BI Issued: ${fmt(totalBI)}\n─────────────────────────────────────\n`;
  }
  return t + `Calculated by Whip Claims Pro Rata Calculator`;
}

// ─── Letter Generator ──────────────────────────────────────────────────────────
export function genLetter(r: CalcResult, idx: number): string {
  const today = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const c = r.pdResults[idx] ?? r.biResults[idx];
  if (!c) return "Select a claimant to generate a letter.";
  const pdR = r.pdResults[idx];
  const biR = r.biResults.find(result => result.id === c.id);
  const carrier = c.carrier || "Claimant / Claimant's Representative";
  const vehicle = c.name || "[Claimant]";
  const claim = r.claimNum || "[Claim Number]";
  const state = r.s.name;
  if (r.s.doctrine === "contributory" && c.fault > 0) {
    return `${today}\nRE: Claim No. ${claim}\nClaimant: ${vehicle}\nDear ${carrier},\n\nPlease accept this letter as confirmation of our liability evaluation in connection with the above-referenced loss occurring in the state of ${state}.\n\nFollowing the completion of our investigation, we are unable to extend payment on behalf of our insured at this time.\n\n${state} applies a pure contributory negligence doctrine. Under this standard, a claimant who bears any degree of fault for the subject accident is barred from recovering damages from another party, regardless of the extent of that party's own negligence.\n\nBased on our investigation, the facts of this loss reflect that the claimant bears ${c.fault}% responsibility for the accident. Accordingly, we are unable to issue payment under the applicable law.\n\nIf you believe our liability assessment is incorrect, we welcome the opportunity to review any additional evidence supporting a finding that our insured was solely responsible for this loss. Please direct any such documentation to our office at your earliest convenience.\n\nSincerely,\n\n[Handler Name]\nWhip / MetroCars Leasing Corporation — Claims Department\n\n---\nThis determination is made in good faith based on the facts available at the time of this writing and does not constitute a final waiver of any rights or defenses. Handler should consult with outside counsel for any dispute involving contributory negligence findings.`;
  }
  if (r.s.doctrine !== "contributory" && c.fault >= r.s.bar) {
    return `${today}\nRE: Claim No. ${claim}\nClaimant: ${vehicle}\nDear ${carrier},\n\nPlease accept this letter as confirmation of our liability evaluation in connection with the above-referenced loss occurring in the state of ${state}.\n\nFollowing the completion of our investigation, we are unable to extend payment on behalf of our insured at this time.\n\n${state} applies a modified comparative negligence doctrine with a ${r.s.bar}% bar. Under this standard, a claimant whose fault equals or exceeds ${r.s.bar}% is barred from recovering damages.\n\nBased on our investigation, the claimant has been assessed ${c.fault}% responsibility for this loss, which meets or exceeds the recovery threshold. Accordingly, we are unable to issue payment.\n\nIf you dispute this assessment, please submit supporting documentation to our office for further review.\n\nSincerely,\n\n[Handler Name]\nWhip / MetroCars Leasing Corporation — Claims Department`;
  }
  let body = `${today}\nRE: Claim No. ${claim}\nClaimant: ${vehicle}${c.carrier ? `\n${carrier}` : ""}\nDear ${carrier},\n\n`;
  if (pdR && !pdR.blocked && pdR.total > 0) {
    const allFD = r.pdResults.reduce(
      (s, x) => s + (x.pdDed || 0) + (x.pdOop || 0),
      0
    );
    body += `Please accept this letter as confirmation of our property damage evaluation and payment calculation for the above-referenced loss.\n\nFollowing completion of our investigation, liability for this loss was accepted on behalf of our driver. However, the total property damage exposure arising from this loss exceeds the available property damage limits applicable to the claim. As a result, payments are being issued on a pro rata basis among all involved claimants.\n\nThe applicable property damage limit available for this loss is ${fmt(r.availPD)}.\n\nAs part of our evaluation, documented out-of-pocket expenses — including deductibles and any applicable rental, storage, or towing costs — were reimbursed first as fixed, verifiable losses. Following reimbursement of these first-dollar expenses for all affected parties, the remaining available limits were distributed proportionally based on each claimant's repair damages.\n\n`;
    if (pdR.firstDollarProRataApplied) {
      body += `Please note that in this instance, the combined total of all claimant deductibles and out-of-pocket expenses (${fmt(allFD)}) exceeded the available limit. As a result, first-dollar reimbursements were themselves distributed on a pro rata basis, and no funds remained for repair damages.\n\nYour first-dollar reimbursement (deductible: ${fmt(pdR.pdDed || 0)} + OOP: ${fmt(pdR.pdOop || 0)}): ${fmt(pdR.firstDollarPayment || 0)}\n\n`;
    } else {
      body += `Your insured's documented repair damages totaled ${fmt(pdR.pd || 0)}, representing approximately ${((pdR.damagesShare || 0) * 100).toFixed(1)}% of the total repair damages for all claimants involved in this loss.\n\nBased on that proportional allocation, payment has been calculated as follows:\n\n  • Deductible Reimbursement: ${fmt(pdR.dedPayment || 0)}\n  • Out-of-Pocket Reimbursement: ${fmt(pdR.oopPayment || 0)}\n  • Repair Damages (Pro Rata): ${fmt(pdR.damagesPayment || 0)}\n  • TOTAL PAYMENT: ${fmt(pdR.payment)}\n\n`;
    }
  }
  if (biR && !biR.blocked && biR.total > 0) {
    body += `Regarding the bodily injury claim: based on our investigation, liability was accepted at ${r.memberFault}% on behalf of our insured. The available bodily injury limit per person is ${fmt(r.availBIPP)} and ${fmt(r.availBIOcc)} per occurrence.\n\nYour total bodily injury damages claimed: ${fmt(biR.total)}\nPayment calculated: ${fmt(biR.payment)}\n\n`;
  }
  return (
    body +
    `This calculation is for internal claims handling purposes and does not constitute legal advice. Handler should consult with defense counsel for any dispute involving contributory negligence, comparative fault bars, or contested liability.\n\nSincerely,\n\n[Handler Name]\nWhip / MetroCars Leasing Corporation — Claims Department`
  );
}

// ─── Claimant inputs ───────────────────────────────────────────────────────────
function ClaimantCard({
  c,
  idx,
  stateCode,
  calcType,
  issues,
  onChange,
  onRemove,
  canRemove,
}: {
  c: ClaimantDraft;
  idx: number;
  stateCode: string;
  calcType: string;
  issues: InputIssue[];
  onChange: (id: string, field: keyof ClaimantDraft, value: string) => void;
  onRemove: (id: string) => void;
  canRemove: boolean;
}) {
  const prefix = `claimant-${c.id}`;
  const field = (
    key: keyof ClaimantDraft,
    label: string,
    money = false,
    date = false
  ) => (
    <DraftField
      key={key}
      id={`${prefix}-${key}`}
      label={label}
      value={c[key]}
      money={money}
      type={date ? "date" : "text"}
      issue={issues.find(i => i.field === `${prefix}-${key}`)?.message}
      onChange={value => onChange(c.id, key, value)}
      hint={key === "fault" ? "0–100%" : undefined}
    />
  );
  return (
    <fieldset className="min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground">
      <legend className="max-w-full break-words px-1 text-base font-semibold">
        Claimant {idx + 1}
        {c.name ? ` · ${c.name}` : ""}
      </legend>
      <div className="mb-3 flex justify-end">
        <Button
          type="button"
          variant="outline"
          disabled={!canRemove}
          onClick={() => onRemove(c.id)}
          aria-label={`Remove claimant ${idx + 1}`}
          className="min-h-10"
        >
          <Trash2 aria-hidden="true" className="h-4 w-4" />
          Remove
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {field("name", "Claimant Name (optional)")}
        {field("carrier", "Carrier / Rep (optional)")}
        {field("fault", "Claimant Fault %")}
        {stateCode === "GA" &&
          calcType !== "pd" &&
          field("demandDate", "Demand Date (GA — FCFS)", false, true)}
      </div>
      {calcType !== "bi" && (
        <section
          className="mt-4 space-y-3"
          aria-label={`Claimant ${idx + 1} property damage`}
        >
          <h3 className="font-semibold">Property damage</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {field("pd", "Repair Damages", true)}
            {field("pdDed", "Deductible", true)}
            {field("pdOop", "OOP (rental/tow)", true)}
          </div>
        </section>
      )}
      {calcType !== "pd" && (
        <section
          className="mt-4 space-y-3"
          aria-label={`Claimant ${idx + 1} bodily injury`}
        >
          <h3 className="font-semibold">Bodily injury</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {field("bi", "BI Claimed", true)}
            {field("biOop", "BI OOP (medical)", true)}
          </div>
        </section>
      )}
    </fieldset>
  );
}

function DraftField({
  id,
  label,
  value,
  onChange,
  issue,
  hint,
  money = false,
  type = "text",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  issue?: string;
  hint?: string;
  money?: boolean;
  type?: string;
}) {
  return (
    <div className="min-w-0">
      <Label htmlFor={id} className="text-sm leading-5">
        {label}
      </Label>
      <Input
        id={id}
        type={type}
        inputMode={
          type === "date" ? undefined : money || hint ? "decimal" : undefined
        }
        value={value}
        onChange={e => onChange(e.target.value)}
        aria-invalid={!!issue}
        aria-describedby={
          issue
            ? `${id}-error`
            : hint
              ? `${id}-hint`
              : money
                ? "amount-guidance"
                : undefined
        }
        className="mt-1 min-h-11 bg-background text-foreground"
        placeholder={money ? "0.00" : undefined}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {issue && (
        <p id={`${id}-error`} className="mt-1 text-sm text-destructive">
          {issue}
        </p>
      )}
    </div>
  );
}

// ─── Main Component ────────────────────────────────────────────────────────────
export default function ProRataCalc() {
  const initialDraft = (): AllocationDraft => ({
    stateCode: "MD",
    memberFault: "100",
    pdLimit: String(STATES.MD.pd),
    biLimitPP: String(STATES.MD.biPP),
    biLimitOcc: String(STATES.MD.biOcc),
    calcType: "both",
    claimNum: "",
    claimants: [createClaimantDraft()],
  });
  const [draft, setDraft] = useState<AllocationDraft>(initialDraft);
  const { stateCode, calcType, claimants } = draft;
  const [result, setResult] = useState<CalcResult | null>(null);
  const [issues, setIssues] = useState<InputIssue[]>([]);
  const [activeLetterIdx, setActiveLetterIdx] = useState(0);
  const [copiedSnap, setCopiedSnap] = useState(false);
  const [copiedLetter, setCopiedLetter] = useState(false);
  const [letterPdfUrl, setLetterPdfUrl] = useState<string | null>(null);
  const [outputError, setOutputError] = useState<string | null>(null);
  const [outputBusy, setOutputBusy] = useState<
    "snap" | "letter" | "pdf" | null
  >(null);
  const [retryAction, setRetryAction] = useState<(() => void) | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const resultsRef = useRef<HTMLHeadingElement>(null);
  const outputRevision = useRef(0);
  useEffect(
    () => () => {
      if (letterPdfUrl) URL.revokeObjectURL(letterPdfUrl);
    },
    [letterPdfUrl]
  );
  useEffect(() => {
    if (result) resultsRef.current?.focus();
  }, [result]);
  useEffect(() => {
    if (confirmReset) document.getElementById("keep-working")?.focus();
  }, [confirmReset]);
  const dismissReset = () => {
    setConfirmReset(false);
    document.getElementById("reset-calculator")?.focus();
  };
  const clearOutput = useCallback(() => {
    outputRevision.current += 1;
    setLetterPdfUrl(null);
    setCopiedSnap(false);
    setCopiedLetter(false);
    setOutputError(null);
    setRetryAction(null);
    setOutputBusy(null);
  }, []);
  const invalidate = useCallback(() => {
    setResult(null);
    clearOutput();
    setIssues([]);
  }, [clearOutput]);
  const updateDraft = (
    key: keyof Omit<AllocationDraft, "claimants">,
    value: string
  ) => {
    invalidate();
    setDraft(prev => ({ ...prev, [key]: value }));
  };
  const handleStateChange = (code: string) => {
    invalidate();
    const s = STATES[code];
    setDraft(prev => ({
      ...prev,
      stateCode: code,
      pdLimit: String(s.pd),
      biLimitPP: String(s.biPP),
      biLimitOcc: String(s.biOcc),
    }));
  };
  const handleClaimantChange = (
    id: string,
    field: keyof ClaimantDraft,
    value: string
  ) => {
    invalidate();
    setDraft(prev => ({
      ...prev,
      claimants: prev.claimants.map(c =>
        c.id === id ? { ...c, [field]: value } : c
      ),
    }));
  };
  const handleCalculate = () => {
    clearOutput();
    const parsed = validateAllocationDraft(draft, Object.keys(STATES));
    setIssues(parsed.issues);
    if (parsed.issues.length) {
      document.getElementById(parsed.issues[0].field)?.focus();
      return;
    }
    setResult(
      runCalc(
        stateCode,
        parsed.memberFault,
        parsed.pdLimit,
        parsed.biLimitPP,
        parsed.biLimitOcc,
        calcType,
        draft.claimNum,
        parsed.claimants
      )
    );
    setActiveLetterIdx(0);
  };
  const handleReset = () => {
    invalidate();
    setDraft(initialDraft());
    setActiveLetterIdx(0);
    setConfirmReset(false);
    document.getElementById("stateCode")?.focus();
  };
  const copyText = async (kind: "snap" | "letter") => {
    if (!result) return;
    const revision = outputRevision.current;
    setOutputBusy(kind);
    setOutputError(null);
    setRetryAction(null);
    if (kind === "snap") setCopiedSnap(false);
    else setCopiedLetter(false);
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(
        kind === "snap"
          ? genSnapsheet(result)
          : genLetter(result, activeLetterIdx)
      );
      if (revision === outputRevision.current) {
        if (kind === "snap") setCopiedSnap(true);
        else setCopiedLetter(true);
      }
    } catch {
      if (revision === outputRevision.current) {
        setOutputError(
          "Clipboard copy failed. Retry, or select and copy the displayed text manually."
        );
        setRetryAction(() => () => {
          void copyText(kind);
        });
      }
    } finally {
      if (revision === outputRevision.current) setOutputBusy(null);
    }
  };

  const buildLetterPdf = useCallback(
    (shouldDownload: boolean) => {
      if (!result) {
        toast.error("Calculate the allocation before creating a letter");
        return null;
      }
      setOutputBusy("pdf");
      setOutputError(null);
      setRetryAction(null);
      try {
        const doc = new jsPDF();
        const W = doc.internal.pageSize.getWidth();
        const H = doc.internal.pageSize.getHeight();
        const addLetterhead = () => {
          // Preserve a restrained colored Whip mark while all correspondence text,
          // rules, and panels remain black/gray for clean printing.
          doc.setTextColor(255, 98, 33);
          doc.setFont("helvetica", "bolditalic");
          doc.setFontSize(17);
          doc.text("whip", 14, 18);
          doc.setTextColor(20, 20, 20);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(10);
          doc.text("Whip Claims Management", 46, 13);
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8);
          doc.setTextColor(85, 85, 85);
          doc.text(
            "P.O. Box 10622 · Rockville, MD 20849 · (855) 906-5949",
            46,
            18
          );
          doc.setDrawColor(180, 180, 180);
          doc.line(14, 26, W - 14, 26);
          doc.setTextColor(30, 30, 30);
          return 35;
        };
        let y = addLetterhead();
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.5);
        for (const paragraph of genLetter(result, activeLetterIdx).split(
          /\n\s*\n/
        )) {
          const lines = doc.splitTextToSize(
            paragraph.trim() || " ",
            W - 28
          ) as string[];
          const needed = Math.max(6, lines.length * 5.5 + 4);
          if (y + needed > H - 23) {
            doc.addPage();
            y = addLetterhead();
            doc.setFont("helvetica", "normal");
            doc.setFontSize(9.5);
          }
          if (paragraph.trim()) doc.text(lines, 14, y);
          y += needed;
        }
        doc.setDrawColor(180, 180, 180);
        doc.line(14, H - 12, W - 14, H - 12);
        doc.setTextColor(100, 100, 100);
        doc.setFontSize(7);
        doc.text(
          "Whip Claims Management · Internal claims handling document",
          W / 2,
          H - 7,
          { align: "center" }
        );
        const url = URL.createObjectURL(doc.output("blob"));
        setLetterPdfUrl(url);
        if (shouldDownload)
          doc.save(`Whip_ProRata_${result.claimNum || "Draft"}.pdf`);
        return url;
      } catch {
        setOutputError(
          "PDF creation failed. Retry the PDF action; the allocation and letter text are still available."
        );
        setRetryAction(() => () => {
          buildLetterPdf(shouldDownload);
        });
        return null;
      } finally {
        setOutputBusy(null);
      }
    },
    [activeLetterIdx, result]
  );

  const s = STATES[stateCode];
  const field = (
    key: keyof Omit<AllocationDraft, "claimants">,
    label: string,
    money = false,
    hint?: string
  ) => (
    <DraftField
      id={key}
      label={label}
      value={draft[key]}
      onChange={value => updateDraft(key, value)}
      money={money}
      hint={hint}
      issue={issues.find(i => i.field === key)?.message}
    />
  );
  const letterClaimants = result
    ? result.pdResults.length
      ? result.pdResults
      : result.biResults
    : [];
  const roundingNote = (payments: number[]) => {
    const roundedRows = payments.reduce(
      (sum, payment) => sum + Math.round(payment * 100),
      0
    );
    const roundedTotal = Math.round(
      payments.reduce((sum, payment) => sum + payment, 0) * 100
    );
    return roundedRows !== roundedTotal
      ? "Displayed claimant payments are rounded independently; their sum may differ from the rounded total. No rounding adjustment has been applied."
      : null;
  };
  return (
    <WhipLayout>
      <ResourcePageFrame
        title="PD / BI Pro Rata Calculator"
        description="Set up the loss, enter claimant amounts, then review allocations and associated explanation letters. Nothing is saved or sent from this calculator."
        icon={Calculator}
        className="max-w-6xl"
        actions={
          <Button
            type="button"
            variant="outline"
            id="reset-calculator"
            onClick={() => setConfirmReset(true)}
            className="min-h-11"
          >
            Reset Calculator
          </Button>
        }
      >
        {confirmReset && (
          <section
            role="alertdialog"
            aria-modal="false"
            aria-labelledby="reset-title"
            aria-describedby="reset-description"
            onKeyDown={event => {
              if (event.key === "Escape") dismissReset();
            }}
            className="rounded-xl border border-border bg-card p-4 text-card-foreground space-y-3"
          >
            <h2 id="reset-title" className="font-semibold">
              Clear this calculation?
            </h2>
            <p id="reset-description" className="text-sm">
              Reset removes entered claimants, allocations and PDF previews and
              restores Maryland reference limits.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={handleReset} className="min-h-11">
                Reset all inputs
              </Button>
              <Button
                variant="outline"
                id="keep-working"
                onClick={dismissReset}
                className="min-h-11"
              >
                Keep working
              </Button>
            </div>
          </section>
        )}
        <form
          noValidate
          onSubmit={e => {
            e.preventDefault();
            handleCalculate();
          }}
          className="space-y-5"
          aria-label="Pro rata allocation inputs"
        >
          <Card>
            <CardHeader>
              <CardTitle>1. Claim setup</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="stateCode">State of Loss</Label>
                  <Select value={stateCode} onValueChange={handleStateChange}>
                    <SelectTrigger id="stateCode" className="mt-1 min-h-11">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(STATES).map(([code, st]) => (
                        <SelectItem key={code} value={code}>
                          {st.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {field("claimNum", "Claim Number (optional for draft)")}
                <div>
                  <Label htmlFor="calcType">Calculation Type</Label>
                  <Select
                    value={calcType}
                    onValueChange={value => updateDraft("calcType", value)}
                  >
                    <SelectTrigger id="calcType" className="mt-1 min-h-11">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="both">PD + BI (Both)</SelectItem>
                      <SelectItem value="pd">PD Only</SelectItem>
                      <SelectItem value="bi">BI Only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {s.notes.length > 0 && (
                <aside
                  className="rounded-lg border border-border bg-muted p-3 text-muted-foreground text-sm leading-6"
                  aria-label="State guidance"
                >
                  <p className="font-semibold text-foreground">
                    {s.name} — {doctrineLabel(s.doctrine)}
                  </p>
                  <ul className="mt-1 list-disc pl-5 space-y-1">
                    {s.notes.map((note, i) => (
                      <li key={i}>{note}</li>
                    ))}
                  </ul>
                </aside>
              )}
              <Separator />
              <section aria-labelledby="limits-title" className="space-y-3">
                <h2 id="limits-title" className="font-semibold">
                  Member fault & policy limits
                </h2>
                <p className="text-sm text-muted-foreground leading-6">
                  Limits start with this tool's existing state reference values,
                  not verified policy coverage. Changing state replaces the
                  limits. Verify actual coverage and limits before relying on
                  the allocation.
                </p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {field(
                    "memberFault",
                    "Member Fault %",
                    false,
                    "0–100%; enter 0 explicitly for no member fault"
                  )}
                  {calcType !== "bi" && field("pdLimit", "PD Limit", true)}
                  {calcType !== "pd" && (
                    <>
                      {field("biLimitPP", "BI / Person", true)}
                      {field("biLimitOcc", "BI / Occurrence", true)}
                    </>
                  )}
                </div>
              </section>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>2. Claimants & claimed amounts</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p
                id="amount-guidance"
                className="text-sm text-muted-foreground leading-6"
              >
                Enter at least one claimed amount for each claimant, including
                an explicit 0 when there are no damages. Other blank amount
                fields count as 0. Amounts accept decimals, dollar signs and
                grouped commas. Fault must be explicit; names and carrier
                details can be added before final correspondence.
              </p>
              {stateCode === "GA" && calcType !== "pd" && (
                <p className="text-sm font-medium">
                  Enter actual demand dates for claimants with BI amounts;
                  Georgia BI results are ordered by demand date.
                </p>
              )}
              {claimants.map((c, idx) => (
                <ClaimantCard
                  key={c.id}
                  c={c}
                  idx={idx}
                  stateCode={stateCode}
                  calcType={calcType}
                  issues={issues}
                  canRemove={claimants.length > 1}
                  onChange={handleClaimantChange}
                  onRemove={id => {
                    invalidate();
                    const next = claimants.filter(c => c.id !== id);
                    setDraft(prev => ({ ...prev, claimants: next }));
                    queueMicrotask(() =>
                      document
                        .getElementById(`claimant-${next[0].id}-name`)
                        ?.focus()
                    );
                  }}
                />
              ))}
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full"
                onClick={() => {
                  invalidate();
                  const c = createClaimantDraft();
                  setDraft(prev => ({
                    ...prev,
                    claimants: [...prev.claimants, c],
                  }));
                  queueMicrotask(() =>
                    document.getElementById(`claimant-${c.id}-name`)?.focus()
                  );
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Claimant
              </Button>
            </CardContent>
          </Card>
          {issues.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-destructive p-4 space-y-2"
            >
              <h2 className="font-semibold">
                Review {issues.length} input{" "}
                {issues.length === 1 ? "issue" : "issues"}
              </h2>
              <ul className="list-disc pl-5 text-sm space-y-1">
                {issues.map((issue, i) => (
                  <li key={i}>{issue.message}</li>
                ))}
              </ul>
            </div>
          )}
          <Button type="submit" className="w-full min-h-11 whitespace-normal">
            {result
              ? "Recalculate Pro Rata Payments"
              : "Calculate Pro Rata Payments"}
          </Button>
        </form>
        {!result ? (
          <section
            role="status"
            className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground"
          >
            No current allocation. Complete the inputs and calculate. Changes to
            inputs clear previous results and PDF previews.
          </section>
        ) : (
          <section aria-labelledby="results-title" className="space-y-5">
            <h2
              id="results-title"
              ref={resultsRef}
              tabIndex={-1}
              className="rounded-md text-xl font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              3. Review allocation
            </h2>
            <p className="text-sm text-muted-foreground">
              {result.claimNum || "Draft — no claim number"} · {result.s.name} ·
              Member fault {result.memberFault}% ·{" "}
              {doctrineLabel(result.s.doctrine)}
            </p>
            {(result.pdResults.length
              ? result.pdResults
              : result.biResults
            ).some(c => !c.name || !c.carrier) && (
              <p className="rounded-lg border border-border bg-muted p-3 text-sm text-muted-foreground">
                Correspondence is a draft: missing claimant or carrier details
                use the existing template placeholders. Review those details and
                replace [Handler Name] before use. PDF and clipboard actions do
                not send letters.
              </p>
            )}
            {result.biResults.some(c => c.blocked) && (
              <aside className="rounded-lg border border-border p-3 text-sm">
                <strong>BI recovery restrictions</strong>
                <p className="mt-1">
                  Review the reason shown for each blocked claimant. Allocation
                  and explanation templates retain this tool's existing state
                  rules.
                </p>
              </aside>
            )}
            {result.s.noFault && (
              <aside className="rounded-lg border border-border bg-muted p-3 text-sm text-muted-foreground">
                <strong>{result.s.name} — No-Fault / PIP State</strong> — PIP
                coverage pays medical bills regardless of fault. Confirm PIP has
                been exhausted before processing BI claims. For PA/NJ, verify
                tort election on claimant's policy.
              </aside>
            )}
            {result.biExhausted && (
              <aside className="rounded-lg border border-border p-3 text-sm">
                <strong>
                  Georgia — BI Limit Exhausted (First-Come, First-Served)
                </strong>{" "}
                — The per-occurrence BI limit has been exhausted. Remaining
                claimants receive $0 under GA's first-come rule. Review the
                affected claimant results and existing explanation letter.
              </aside>
            )}
            {result.calcType !== "bi" && (
              <Card>
                <CardHeader>
                  <CardTitle>Property Damage Results</CardTitle>
                  <p className="text-sm text-muted-foreground">
                    Limit {fmt(result.pdLimit)} · Available{" "}
                    {fmt(result.availPD)} · Total payment{" "}
                    <strong className="text-foreground">
                      {fmt(
                        result.pdResults.reduce((sum, c) => sum + c.payment, 0)
                      )}
                    </strong>
                  </p>
                </CardHeader>
                <CardContent className="space-y-4">
                  {result.pdResults.map(c => (
                    <article
                      key={c.id}
                      className="rounded-xl border border-border p-4 space-y-3"
                      aria-label={`Property damage result for ${c.name || "Unnamed"}`}
                    >
                      <h3 className="font-semibold break-words">
                        {c.name || "Unnamed"}
                        <span className="block text-sm font-normal text-muted-foreground break-words">
                          {c.carrier}
                        </span>
                      </h3>
                      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        {[
                          ["Repairs", fmt(c.pd)],
                          ["Deductible", fmt(c.pdDed)],
                          ["OOP", fmt(c.pdOop)],
                          ["Total Claimed", fmt(c.total)],
                          ["First-Dollar Payment", fmt(c.firstDollarPayment)],
                          ["Repairs Pro Rata", fmt(c.damagesPayment)],
                          [
                            "Repair Share",
                            `${(c.damagesShare * 100).toFixed(1)}%`,
                          ],
                          ["Total Payment", fmt(c.payment)],
                        ].map(([label, value]) => (
                          <div key={label} className="min-w-0">
                            <dt className="text-sm text-muted-foreground">
                              {label}
                            </dt>
                            <dd className="font-semibold break-words tabular-nums">
                              {value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      {c.blocked && <p className="text-sm">{c.reason}</p>}
                      {c.firstDollarProRataApplied && (
                        <p className="text-sm text-muted-foreground">
                          First-dollar pro rata applied — no repair pool
                          remains.
                        </p>
                      )}
                    </article>
                  ))}
                  {roundingNote(result.pdResults.map(c => c.payment)) && (
                    <p className="text-sm text-muted-foreground">
                      {roundingNote(result.pdResults.map(c => c.payment))}
                    </p>
                  )}
                </CardContent>
              </Card>
            )}
            {result.calcType !== "pd" && (
              <Card>
                <CardHeader>
                  <CardTitle>Bodily Injury Results</CardTitle>
                  <p className="text-sm text-muted-foreground">
                    Available {fmt(result.availBIPP)}/person ·{" "}
                    {fmt(result.availBIOcc)}/occurrence · Total payment{" "}
                    <strong className="text-foreground">
                      {fmt(
                        result.biResults.reduce((sum, c) => sum + c.payment, 0)
                      )}
                    </strong>
                  </p>
                </CardHeader>
                <CardContent className="space-y-4">
                  {result.biResults.map(c => (
                    <article
                      key={c.id}
                      className="rounded-xl border border-border p-4 space-y-3"
                      aria-label={`Bodily injury result for ${c.name || "Unnamed"}`}
                    >
                      <h3 className="font-semibold break-words">
                        {c.name || "Unnamed"}
                      </h3>
                      {c.demandDate && (
                        <p className="text-sm text-muted-foreground">
                          Demand: {c.demandDate}
                        </p>
                      )}
                      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        {[
                          ["BI Claimed", fmt(c.bi)],
                          ["BI OOP", fmt(c.biOop)],
                          ["Total Claimed", fmt(c.total)],
                          ["Payment", fmt(c.payment)],
                        ].map(([label, value]) => (
                          <div key={label} className="min-w-0">
                            <dt className="text-sm text-muted-foreground">
                              {label}
                            </dt>
                            <dd className="font-semibold break-words tabular-nums">
                              {value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      {c.blocked && <p className="text-sm">{c.reason}</p>}
                      {c.exhaustedNow && (
                        <p className="text-sm">
                          Limit exhausted at this claimant
                        </p>
                      )}
                    </article>
                  ))}
                  {roundingNote(result.biResults.map(c => c.payment)) && (
                    <p className="text-sm text-muted-foreground">
                      {roundingNote(result.biResults.map(c => c.payment))}
                    </p>
                  )}
                </CardContent>
              </Card>
            )}
            <Card>
              <CardHeader>
                <CardTitle>Copy to Snapsheet Notes</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="mb-3 text-sm text-muted-foreground">
                  Plain-text summary for manual paste into claim history.
                </p>
                <pre
                  id="snapsheet-note"
                  className="rounded-lg bg-muted p-3 text-muted-foreground text-sm leading-6 whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                >
                  {genSnapsheet(result)}
                </pre>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3 min-h-11"
                  disabled={!!outputBusy}
                  onClick={() => {
                    void copyText("snap");
                  }}
                >
                  {copiedSnap ? (
                    <>
                      <Check aria-hidden="true" />
                      Notes copied
                    </>
                  ) : outputBusy === "snap" ? (
                    "Copying notes…"
                  ) : (
                    <>
                      <Copy aria-hidden="true" />
                      Copy to Clipboard
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Explanation Letter</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div
                  className="flex flex-wrap gap-2"
                  role="group"
                  aria-label="Letter claimant"
                >
                  {letterClaimants.map((c, idx) => (
                    <Button
                      type="button"
                      key={c.id}
                      variant={activeLetterIdx === idx ? "default" : "outline"}
                      aria-pressed={activeLetterIdx === idx}
                      className="min-h-11 h-auto whitespace-normal break-words"
                      onClick={() => {
                        clearOutput();
                        setActiveLetterIdx(idx);
                      }}
                    >
                      {c.name || `Claimant ${idx + 1}`}
                    </Button>
                  ))}
                </div>
                <pre
                  id="explanation-letter"
                  className="rounded-lg bg-muted p-3 text-muted-foreground text-sm leading-6 whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                >
                  {genLetter(result, activeLetterIdx)}
                </pre>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={!!outputBusy}
                    onClick={() => {
                      buildLetterPdf(false);
                    }}
                  >
                    <Info aria-hidden="true" />
                    Preview PDF
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={!!outputBusy}
                    onClick={() => {
                      buildLetterPdf(true);
                    }}
                  >
                    <Download aria-hidden="true" />
                    Download PDF
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={!!outputBusy}
                    onClick={() => {
                      void copyText("letter");
                    }}
                  >
                    {copiedLetter ? (
                      <>
                        <Check aria-hidden="true" />
                        Letter copied
                      </>
                    ) : outputBusy === "letter" ? (
                      "Copying letter…"
                    ) : (
                      <>
                        <Copy aria-hidden="true" />
                        Copy Letter
                      </>
                    )}
                  </Button>
                </div>
                {letterPdfUrl && (
                  <div className="space-y-3">
                    <a
                      href={letterPdfUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center rounded-md text-sm underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Open the current formatted PDF
                    </a>
                    <iframe
                      src={letterPdfUrl}
                      title="Current claimant explanation PDF preview"
                      className="w-full h-[480px] rounded-lg border border-border"
                    />
                  </div>
                )}
              </CardContent>
            </Card>
            {outputBusy && (
              <p role="status" className="text-sm">
                {outputBusy === "pdf"
                  ? "Creating PDF…"
                  : "Copying to clipboard…"}
              </p>
            )}
            {(copiedSnap || copiedLetter) && (
              <p role="status" className="text-sm">
                {copiedLetter
                  ? "Letter copied to clipboard."
                  : "Notes copied to clipboard."}
              </p>
            )}
            {outputError && (
              <div
                role="alert"
                className="rounded-lg border border-destructive p-4 space-y-3"
              >
                <p className="text-sm">{outputError}</p>
                {retryAction && (
                  <Button
                    variant="outline"
                    className="min-h-11"
                    onClick={retryAction}
                  >
                    Retry output action
                  </Button>
                )}
              </div>
            )}
            <p className="text-sm text-muted-foreground leading-6">
              This calculation is for internal claims handling purposes and does
              not constitute legal advice. Handler should consult with defense
              counsel for any dispute involving contributory negligence,
              comparative fault bars, or contested liability.
            </p>
          </section>
        )}
      </ResourcePageFrame>
    </WhipLayout>
  );
}

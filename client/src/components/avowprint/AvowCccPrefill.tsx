import React, { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { calculateTL, cents, tlMoney, type AvowDocument, type AvowDraft, type TLDraft } from "@shared/avowprint";
import type { CccValuationFields } from "../../../../server/cccValuation";

type Target = "adjustedValue" | "taxRate" | "dmvFee" | "salvage" | "claimNumber" | "dateOfLoss" | "claimantName" | "vehicle" | "vin" | "street" | "city" | "zip";
export type CccProposal = { key: Target; label: string; value: string };
const labels: Record<Target, string> = {
  adjustedValue: "Adjusted CCC market value", taxRate: "Explicit tax percentage", dmvFee: "DMV fee", salvage: "Salvage deduction",
  claimNumber: "Claim number", dateOfLoss: "Date of loss", claimantName: "Claimant name", vehicle: "Vehicle", vin: "VIN",
  street: "Street address", city: "City", zip: "ZIP code",
};
/** Only explicit evidence. Never derive ACV from base/prior damage or rate from tax dollars. */
export function cccProposals(fields: CccValuationFields): CccProposal[] {
  const values: Partial<Record<Target, string>> = {};
  for (const [source, target] of [["adjustedVehicleValue", "adjustedValue"], ["titleRegFees", "dmvFee"], ["salvageDeducted", "salvage"]] as const) {
    const value = fields[source]?.trim();
    if (value) { try { cents(value); values[target] = value; } catch { /* unknown/invalid leaves input alone */ } }
  }
  // The parser preserves a parenthesized label; only a sole explicit percentage is safe.
  const percent = fields.taxRateLabel?.trim().match(/^\(?\s*(\d{1,2}(?:\.\d{1,6})?)\s*%\s*\)?$/)?.[1];
  if (percent !== undefined && Number(percent) <= 30) values.taxRate = percent;
  for (const key of ["claimNumber", "dateOfLoss", "claimantName", "vehicle", "vin"] as const) {
    if (fields[key]?.trim()) values[key] = fields[key].trim();
  }
  const lines = fields.claimantAddress?.trim().split(/\r?\n/).map(line => line.trim()) ?? [];
  const locality = lines.length === 2 ? lines[1].match(/^([A-Za-z][A-Za-z .'-]*?),?\s+([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/) : null;
  if (locality && /^(?:\d+[A-Za-z]?(?:[-/]\d+)?\s+\S.+|P\.?\s*O\.?\s+Box\s+\d+)$/i.test(lines[0])) {
    values.street = lines[0]; values.city = locality[1].trim(); values.zip = locality[3];
    // Both mailing and governing-law states remain manually reviewed, never inferred.
  }
  return (Object.entries(values) as [Target, string][]).map(([key, value]) => ({ key, label: labels[key], value }));
}
export function applyCccProposals(previous: AvowDraft, proposals: CccProposal[], selected: readonly Target[]): AvowDraft {
  if (!previous.tl) return previous;
  const patch: Partial<TLDraft> = {};
  for (const proposal of proposals) if (selected.includes(proposal.key)) patch[proposal.key] = proposal.value;
  if (!Object.keys(patch).length) return previous;
  return { ...previous, tl: { ...previous.tl, ...patch } };
}
export function cccComparison(tl: TLDraft, fields: CccValuationFields) {
  try {
    const packet = calculateTL(tl);
    const source = fields.cccTotal?.trim() ? cents(fields.cccTotal) : null;
    return { total: tlMoney(packet.total), differs: source !== null && packet.total !== source };
  } catch { return null; }
}

type Props = { document: AvowDocument; draft: AvowDraft; change: (update: (previous: AvowDraft) => AvowDraft) => void; disabled?: boolean };
const button = "rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-50";
export default function AvowCccPrefill({ document, draft, change, disabled = false }: Props) {
  const { user } = useAuth();
  const id = useId();
  const reader = trpc.avowprint.readCccValuation.useMutation();
  const [sourceId, setSourceId] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [result, setResult] = useState<{ fields: CccValuationFields; fence: string; epoch: number } | null>(null);
  const [selected, setSelected] = useState<Target[]>([]);
  const mounted = useRef(false); const lock = useRef(false);
  const sources = document.assets.filter(asset => asset.slot === "ccc" && asset.mimeType === "application/pdf" && draft.attachments.ccc.includes(asset.id));
  // A sole selected retained report needs no extra choice or render-time state update.
  const source = sources.find(asset => asset.id === sourceId) ?? (sources.length === 1 ? sources[0] : undefined);
  const savedSelection = document.draft.attachments.ccc;
  const canRead = !!source && savedSelection.includes(source.id);
  const fence = JSON.stringify([user?.id, user?.role, user?.handlerProfileId, document.id, document.revision, source?.id, source?.sha256, draft.attachments.ccc, draft.tl]);
  const live = useRef({ fence, epoch: 0, disabled });
  if (live.current.fence !== fence) live.current = { fence, epoch: live.current.epoch + 1, disabled };
  else live.current.disabled = disabled;
  const epoch = live.current.epoch;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; live.current.epoch++; }; }, []);
  const fresh = result?.fence === fence && result.epoch === epoch;
  const proposals = fresh ? cccProposals(result.fields) : [];
  const proposed = fresh ? applyCccProposals(draft, proposals, selected) : draft;
  const comparison = fresh && proposed.tl ? cccComparison(proposed.tl, result.fields) : null;
  const isCurrent = (start: { fence: string; epoch: number }) => mounted.current && live.current.fence === start.fence && live.current.epoch === start.epoch;
  async function read() {
    if (lock.current || disabled || !canRead || !source || !user) return;
    lock.current = true; setPending(true); setMessage(null); setResult(null); setSelected([]);
    const start = { fence: live.current.fence, epoch: live.current.epoch };
    try {
      const fields = await reader.mutateAsync({ id: document.id, assetId: source.id });
      if (!mounted.current) return;
      if (!isCurrent(start)) { setMessage("The account, file, CCC selection or draft changed while reading. Nothing was applied; choose the current report and retry."); return; }
      setResult({ fields, ...start });
      setSelected(cccProposals(fields).map(proposal => proposal.key));
    } catch (error) {
      if (mounted.current) setMessage(isCurrent(start) ? (error instanceof Error ? error.message : "Could not read this CCC report. Nothing changed; retry or enter values manually.") : "The file or draft changed while reading. Nothing was applied; retry with the current report.");
    } finally { lock.current = false; if (mounted.current) setPending(false); }
  }
  function apply() {
    if (!result || !fresh || disabled || pending || !selected.length || !isCurrent(result)) return;
    // The parent resolves this against its latest draft and invalidates reviewed preview normally.
    change(previous => {
      if (!isCurrent(result) || live.current.disabled || JSON.stringify(previous.tl) !== JSON.stringify(draft.tl) || JSON.stringify(previous.attachments.ccc) !== JSON.stringify(draft.attachments.ccc)) return previous;
      return applyCccProposals(previous, proposals, selected);
    });
    setResult(null); setSelected([]); setMessage("Reviewed fields applied to the current draft only. Review the packet and save when ready; generate a new preview before sending.");
  }
  if (!draft.tl || document.kind !== "total_loss") return null;
  return <section aria-label="CCC valuation prefill" className="space-y-3 rounded-xl border border-teal-200 bg-card p-4 text-card-foreground">
    <div className="flex items-start gap-3"><span aria-hidden="true" className="rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700">02</span><div><p className="text-xs font-medium text-teal-700">CCC review</p><h2 className="font-semibold">Read a retained CCC valuation</h2></div></div>
    <p className="text-sm text-muted-foreground"><strong>Review before applying.</strong> Local text extraction only (first 20 pages); no OCR or AI. Reading never saves or changes inputs. Verify names, address, claim and vehicle against the source before applying fields.</p>
    <label htmlFor={`${id}-source`} className="block text-sm font-medium">Selected CCC report</label>
    <select id={`${id}-source`} value={source?.id ?? ""} disabled={disabled} onChange={event => { setSourceId(event.target.value); setMessage(null); }} className="w-full rounded-md border border-border bg-background p-2 text-sm">
      <option value="">Choose a selected CCC PDF</option>
      {sources.map(asset => <option key={asset.id} value={asset.id}>{asset.filename}</option>)}
    </select>
    {!sources.length && <p className="text-sm text-muted-foreground">Upload and select a CCC PDF in Packet source documents above to read it. No source has been read. If it is unavailable, document the missing source there and enter reviewed values manually.</p>}
    {source && !canRead && <p className="text-sm text-amber-800">Save the changed CCC selection first, then read this retained report. Your draft is not saved automatically.</p>}
    <button type="button" className={button} disabled={disabled || pending || !canRead || !user} onClick={() => void read()}>{pending ? "Reading CCC valuation…" : "Read CCC valuation"}</button>
    {message && <p role="status" className="text-sm">{message}</p>}
    {result && !fresh && <p role="status" className="text-sm text-amber-800">The draft or selected source changed. Extracted fields are stale and cannot be applied; read the current report again. All inputs are retained.</p>}
    {fresh && <div className="space-y-3 border-t border-border pt-3">
      <h3 className="text-sm font-semibold">Extracted source evidence — not yet applied</h3>
      <dl className="grid gap-2 text-xs sm:grid-cols-2">{Object.entries(result.fields).map(([key, value]) => <div key={key} className="min-w-0"><dt className="font-medium">{key}</dt><dd className="whitespace-pre-line break-words text-muted-foreground">{value || "Not found — existing input retained"}</dd></div>)}</dl>
      <p className="text-xs text-muted-foreground">Use adjusted vehicle value as reported; prior damage is already included and is never deducted again. CCC sales tax and total are comparison evidence only, never added or deducted separately. No rate is inferred from tax dollars. Market / garaging and address state are report signals only: mailing state, claim state, POA, settlement variant, recipients and edited prose stay unchanged. Review those manually, including any address-state mismatch.</p>
      <p className="text-sm">All extracted proposals are selected for review. Deselect any field you do not want to use. Applying reviewed fields overwrites the selected current inputs together; nothing changes until you apply.</p>
      <fieldset className="space-y-2"><legend className="mb-2 text-sm font-semibold">Review selected fields before replacing current inputs</legend>
        {proposals.map(proposal => <label key={proposal.key} className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={disabled || pending} checked={selected.includes(proposal.key)} onChange={event => setSelected(previous => event.target.checked ? [...previous, proposal.key] : previous.filter(key => key !== proposal.key))} /><span>{proposal.label}: <strong>{proposal.value}</strong><span className="block text-xs text-muted-foreground">Current: {draft.tl![proposal.key] || "blank"}</span></span></label>)}
      </fieldset>
      {!proposals.length && <p className="text-sm">No safely mappable values were found. Keep your current inputs and enter reviewed values manually.</p>}
      <p className="text-sm">CCC sales tax: {result.fields.salesTax || "not found"} · CCC total: {result.fields.cccTotal || "not found"}<br />Calculated packet total with reviewed selections: {comparison?.total ?? "Complete / review the current amounts first"}</p>
      {comparison?.differs && <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">Calculated packet total differs from CCC total. Review the selected variant, tax rate, fees and salvage. An owner-retained tax basis may differ from CCC; do not silently deduct tax or prior damage again.</p>}
      <button type="button" className={button} disabled={disabled || pending || !selected.length} onClick={apply}>Apply reviewed fields to draft</button>
    </div>}
  </section>;
}

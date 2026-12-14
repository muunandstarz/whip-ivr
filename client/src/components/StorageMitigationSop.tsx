import React, { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { STORAGE_SOP_NOTES, restoreStorageMitigationSop, validateStorageMitigationSop, buildStorageMitigationSopText, storageMitigationSopFilename, type StorageMitigationSopDraft } from "@shared/storageMitigationSop";

export default function StorageMitigationSop({ initialDraft, onDraftChange, renderPreview }: { initialDraft?: Record<string, unknown>; onDraftChange?: (value: Record<string, unknown>) => void; renderPreview: (text: string, filename: string, disabled: boolean) => ReactNode }) {
  const { user } = useAuth();
  const [draft, setDraft] = useState(() => restoreStorageMitigationSop(initialDraft?.storageMitigationSopDraft, user?.name || ""));
  useEffect(() => { onDraftChange?.({ storageMitigationSopDraft: draft }); }, [draft, onDraftChange]);
  function update<K extends keyof StorageMitigationSopDraft>(key: K, value: StorageMitigationSopDraft[K]) {
    setDraft(previous => ({ ...previous, [key]: value, ...(key !== "reasonableNoticeConfirmed" ? { reasonableNoticeConfirmed: false } : {}) }));
  }
  const errors = validateStorageMitigationSop(draft);
  const fields: { key: Exclude<keyof StorageMitigationSopDraft, "priorStorageAuthorized" | "reasonableNoticeConfirmed">; label: string; type?: string; maxLength: number }[] = [
    { key: "letterDate", label: "Letter date", type: "date", maxLength: 10 }, { key: "claimantName", label: "Claimant name", maxLength: 150 },
    { key: "claimNumber", label: "Full Whip claim number", maxLength: 100 }, { key: "memberName", label: "Our member", maxLength: 150 },
    { key: "dateOfLoss", label: "Date of loss", type: "date", maxLength: 10 }, { key: "vehicle", label: "Vehicle (year, make, model)", maxLength: 150 },
    { key: "vin", label: "VIN", maxLength: 17 }, { key: "handlerName", label: "Handler name", maxLength: 150 }, { key: "cutoffDate", label: "Reasonable-notice cutoff date", type: "date", maxLength: 10 },
  ];
  return <div className="min-w-0 space-y-4">
    <header><h2 className="text-xl font-semibold">Storage Mitigation — B: First-touch notice</h2><p className="mt-1 text-sm text-muted-foreground">Based on PD SOP page 38. Use when the vehicle's location may not yet be known; the standard storage notice remains available as option A.</p></header>
    <section aria-label="Storage notice handler notes — internal only" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-100"><h3 className="font-semibold">Handler notes — internal only</h3><p>{STORAGE_SOP_NOTES}</p><p className="mt-2">These are supplied SOP references, not newly verified legal advice. This option retains the existing letter's law-and-facts qualification instead of automatically denying every charge after the cutoff.</p></section>
    <div className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-2">
      <section className="space-y-4 rounded-xl border border-border bg-card p-4">
        <h3 className="font-semibold">Claim and notice details</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{fields.map(field => <div key={field.key} className="min-w-0 space-y-1"><Label htmlFor={`storage-sop-${field.key}`}>{field.label}</Label><Input id={`storage-sop-${field.key}`} type={field.type || "text"} maxLength={field.maxLength} value={draft[field.key]} onChange={event => update(field.key, event.target.value)} required /></div>)}</div>
        <div className="space-y-1"><Label htmlFor="storage-sop-mailingAddress">Claimant mailing address</Label><Textarea id="storage-sop-mailingAddress" maxLength={500} value={draft.mailingAddress} onChange={event => update("mailingAddress", event.target.value)} required /></div>
        <div className="space-y-1"><Label htmlFor="storage-sop-priorAuthorization">Did Whip previously authorize this storage?</Label><select id="storage-sop-priorAuthorization" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={draft.priorStorageAuthorized} onChange={event => update("priorStorageAuthorized", event.target.value as StorageMitigationSopDraft["priorStorageAuthorized"])}><option value="">Choose explicitly…</option><option value="no">No — first-touch notice</option><option value="yes">Yes — separate notice required</option></select></div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={draft.reasonableNoticeConfirmed} disabled={draft.priorStorageAuthorized !== "no"} onChange={event => update("reasonableNoticeConfirmed", event.target.checked)} />I reviewed the claim and applicable requirements; the cutoff gives reasonable notice.</label>
        {errors.length > 0 && <div role="status" className="rounded-md bg-muted p-3 text-sm"><ul className="list-disc space-y-1 pl-4">{errors.map(error => <li key={error}>{error}</li>)}</ul></div>}
      </section>
      {renderPreview(buildStorageMitigationSopText(draft), storageMitigationSopFilename(draft), errors.length > 0)}
    </div>
  </div>;
}

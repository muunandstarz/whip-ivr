import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DV_REPORT_MAX_BYTES, DV_REPORT_MAX_PAGES, DV_REPORT_CLIENT_TIMEOUT_MS, DV_REPORT_TIMEOUT_MESSAGE, buildDvReportReference, dvReportConflicts, type DvReportFacts } from "@shared/insuranceDirectDv";

export interface InsuranceDirectDvReviewProps {
  current: { claimNumber: string; vin: string; dvAmount: string; dvMethod: string; prelossValue: string; postlossValue: string };
  confirmed: boolean;
  onApply: (report: DvReportFacts) => void;
  onInvalidate: () => void;
  onManualConfirm: (checked: boolean) => void;
  onSourceFile?: (file: File | null) => void;
}
const MAX_BYTES = DV_REPORT_MAX_BYTES;
const key = (claimNumber: string, vin: string) => `${claimNumber}|${vin}`;

/** Source processing is transient. Same-claim supported facts apply once, never on a later edit. */
export default function InsuranceDirectDvReview({ current, confirmed, onApply, onInvalidate, onManualConfirm, onSourceFile }: InsuranceDirectDvReviewProps) {
  const [report, setReport] = useState<DvReportFacts | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [manualAllowed, setManualAllowed] = useState(false);
  const requestId = useRef(0);
  const sourceFile = useRef<File | null>(null);
  const deadline = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clock = useRef<ReturnType<typeof setInterval> | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const stopTimers = () => { if (deadline.current !== null) clearTimeout(deadline.current); if (clock.current !== null) clearInterval(clock.current); deadline.current = null; clock.current = null; };
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(current); latest.current = current;
  const identity = key(current.claimNumber, current.vin);
  const appliedIdentity = useRef(identity);
  const conflicts = report ? dvReportConflicts(current, report) : [];
  useEffect(() => {
    if (appliedIdentity.current === identity) return;
    const [previousClaim, previousVin] = appliedIdentity.current.split("|");
    const fillsBlanksOnly = (!previousClaim || previousClaim === current.claimNumber) && (!previousVin || previousVin === current.vin);
    const ownClaim = report?.ourClaimNumber || (report?.claimNumberRole === "our" ? report.claimNumber : "");
    const sourceMatches = report && ((report.vin && report.vin.toUpperCase() === current.vin.toUpperCase()) || (ownClaim && ownClaim === current.claimNumber));
    if (fillsBlanksOnly && sourceMatches && !dvReportConflicts(current, report!).length) { appliedIdentity.current = identity; return; }
    appliedIdentity.current = identity;
    requestId.current += 1; stopTimers(); controller.current?.abort(); sourceFile.current = null;
    setReport(null); setBusy(false); setError(""); setManualAllowed(false);
    if (input.current) input.current.value = "";
    onSourceFile?.(null);
  }, [identity]);
  useEffect(() => () => { requestId.current += 1; stopTimers(); controller.current?.abort(); sourceFile.current = null; }, []);

  const clear = () => {
    requestId.current += 1; stopTimers(); controller.current?.abort(); sourceFile.current = null;
    setReport(null); setBusy(false); setError(""); setManualAllowed(false);
    if (input.current) input.current.value = "";
    onSourceFile?.(null);
    onInvalidate();
  };
  const cancelReading = () => {
    requestId.current += 1; stopTimers(); controller.current?.abort();
    setBusy(false); setManualAllowed(false);
    setError("Reading cancelled. Your report is still attached and your entries are unchanged. Retry when ready.");
    if (input.current) input.current.value = "";
  };
  const readReport = async (file: File) => {
    clear();
    const mime = file.type || (/\.pdf$/i.test(file.name) ? "application/pdf" : "");
    if (!file.size || file.size > MAX_BYTES || !["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(mime)) {
      setError("Choose a nonempty completed DV report: PDF, PNG, JPG, or WEBP, up to 50 MB / 100 PDF pages. A repair bill is not a DV appraisal."); return;
    }
    // The original File stays in browser memory only, never in a persisted draft.
    onSourceFile?.(file);
    sourceFile.current = file;
    const id = ++requestId.current;
    const abort = new AbortController(); controller.current = abort;
    setBusy(true); setElapsed(0);
    const started = Date.now();
    clock.current = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    deadline.current = setTimeout(() => {
      if (id !== requestId.current) return;
      requestId.current += 1; stopTimers(); abort.abort();
      setBusy(false); setManualAllowed(false); setError(DV_REPORT_TIMEOUT_MESSAGE);
      if (input.current) input.current.value = "";
    }, DV_REPORT_CLIENT_TIMEOUT_MS);
    const payload = new FormData(); payload.append("file", file); payload.append("claimNumber", current.claimNumber.trim());
    try {
      const response = await fetch("/api/insurance-direct/dv-report/analyze", { method: "POST", credentials: "include", body: payload, signal: abort.signal });
      if (id !== requestId.current) return;
      if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("The reader is unavailable. Retry after signing in; no report values were applied.");
      const result = await response.json() as { report?: DvReportFacts; currency?: string; amountUnit?: string; error?: string };
      if (id !== requestId.current) return;
      if (!response.ok || !result.report) {
        const sourceRejected = /repair (?:invoice|bill|estimate)|multiple.*(?:VIN|vehicle)|different.*(?:VIN|vehicle)|ambiguous.*(?:VIN|vehicle)|conflicting report identity or claim references|file type|contents are invalid|nonempty|pages|too large|not a (?:DV|diminished)/i.test(result.error || "");
        setManualAllowed((response.status === 422 || response.status === 500) && !!result.error && !result.report && !sourceRejected);
        throw new Error(result.error || "The report could not be read. Retry with the completed appraisal.");
      }
      if (result.currency !== "USD" || result.amountUnit !== "dollars" || !/^(?:0|[1-9]\d*)\.\d{2}$/.test(result.report.dvAmount) || Number(result.report.dvAmount) <= 0 || !["prelossValue", "postlossValue", "adjustedVehicleValue"].every(name => { const value = result.report![name as keyof DvReportFacts]; return value === "" || (typeof value === "string" && /^(?:0|[1-9]\d*)\.\d{2}$/.test(value)); })) throw new Error("The reader returned unverified currency units. Retry; no values were applied.");
      setReport(result.report);
      if (dvReportConflicts(latest.current, result.report).length) return;
      // Parent fills only blank identities; anticipate that own update without clearing this result.
      const ownClaim = result.report.ourClaimNumber || (result.report.claimNumberRole === "our" ? result.report.claimNumber : "");
      appliedIdentity.current = key(latest.current.claimNumber.trim() ? latest.current.claimNumber : ownClaim, latest.current.vin.trim() ? latest.current.vin : result.report.vin);
      onApply(result.report);
    } catch (failure) {
      if (id === requestId.current) setError(failure instanceof Error ? failure.message : "The reader failed. Retry; your form was not changed.");
    } finally {
      payload.delete("file");
      if (id === requestId.current) { stopTimers(); setBusy(false); if (input.current) input.current.value = ""; }
    }
  };

  return <section id="lou-dv-final-review" className="rounded-xl border border-teal-300/50 bg-teal-50/60 dark:bg-teal-950/20 p-4 space-y-3 text-foreground">
    <h3 className="text-sm font-semibold">Upload Completed DV Report</h3>
    <p className="text-xs leading-5 text-muted-foreground">Up to {DV_REPORT_MAX_BYTES / (1024 * 1024)} MB / {DV_REPORT_MAX_PAGES} PDF pages. Report-supported facts and the final DV opinion prefill automatically; correct anything below before downloading. Opening the calculator does not submit a request. The uploaded DV report is attached automatically to your demand PDF. It stays in browser memory only, not saved in drafts or server storage.</p>
    <input ref={input} id="lou-dv-report-file" type="file" accept="application/pdf,image/png,image/jpeg,image/webp,.pdf" className="hidden" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void readReport(file); }} />
    <div className="flex flex-wrap gap-2"><Button id="lou-dv-read-report" size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Reading and prefilling…" : "Upload Completed DV Report"}</Button>{error && sourceFile.current && !busy && <Button id="lou-dv-retry-report" size="sm" variant="outline" onClick={() => { const file = sourceFile.current; if (file) void readReport(file); }}>Retry Reading</Button>}{(report || error || busy) && <Button id="lou-dv-reset-review" size="sm" variant="outline" onClick={busy ? cancelReading : clear}>{busy ? "Cancel Reading" : "Clear Report"}</Button>}</div>
    {busy && <p id="lou-dv-read-progress" role="status" className="text-xs text-muted-foreground">Reading all report pages and saving the review · {elapsed}s elapsed. This request stops within two minutes; your entries stay intact.</p>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {report && <div className="rounded-md border border-border bg-background/80 p-3 space-y-2 text-xs leading-5">
      <p><strong>Final DV:</strong> ${report.dvAmount} <span className="text-muted-foreground">· {report.dvSourcePage || "Final report opinion"}</span></p>
      {conflicts.map(conflict => <p role="alert" className="text-destructive" key={conflict}>{conflict}</p>)}
      <details><summary className="cursor-pointer font-medium">Source details and extracted facts</summary><div className="mt-2 space-y-2">
        <p className="break-words">{buildDvReportReference(report)}</p>
        <p><strong>Vehicle:</strong> {[report.vehicleYear, report.vehicleMake, report.vehicleModel].filter(Boolean).join(" ") || "Not stated"}</p>
        <p className="break-all"><strong>VIN:</strong> {report.vin || "Not stated"}</p>
        <p className="break-all"><strong>Claim:</strong> {report.claimNumber || "Not stated"} {report.claimNumberRole !== "our" ? "(role unknown; not assigned to Whip)" : ""}</p>
        {report.claimantName && <p>Report claimant: {report.claimantName}. Only explicitly identified drivers or carrier insureds prefill those roles.</p>}
        {report.adjustedVehicleValue && <p>Adjusted calculation basis: ${report.adjustedVehicleValue}; not an invented pre/post value pair.</p>}
        {report.carfaxReported === true && <p>The report describes a Carfax incident; it does not confirm a separate Carfax enclosure.</p>}
        {report.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
      </div></details>
    </div>}
    {manualAllowed && <div id="lou-dv-manual-fallback" className="rounded-md border border-border p-3 text-xs leading-5 space-y-2"><p><strong>Automatic reading failed</strong> — enter the completed report's final DV amount and source in the editable fields below. Never use repair cost as DV.</p><Button id="lou-dv-manual-confirmed" size="sm" variant="outline" onClick={() => onManualConfirm(true)}>Use My Entered Completed-Report Facts</Button></div>}
    {confirmed && !conflicts.length && <p id="lou-dv-source-confirmed" role="status" className="text-xs font-semibold">Report prefilled. Review the remaining fields, then generate your demand.</p>}
  </section>;
}

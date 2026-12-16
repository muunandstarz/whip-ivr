import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Loader2, Upload } from "lucide-react";
import { insuranceDirectRepairFactsSchema, REPAIR_PREFILL_FIELDS, repairDocumentConflicts, reviewedRepairPatch, type InsuranceDirectRepairFacts, type RepairPrefillField, type RepairPrefillPatch } from "@shared/insuranceDirectRepair";

type Current = Partial<Record<RepairPrefillField, string>> & { claimNumber: string; vin: string };
type Result = { facts?: InsuranceDirectRepairFacts; modelId: string; error?: string; warnings?: string[] };
type RepairMime = "application/pdf" | "image/png" | "image/jpeg" | "image/webp";
type Props = {
  current: Current;
  analyze: (input: { fileBase64: string; fileName: string; mimeType: RepairMime }) => Promise<Result>;
  onApply: (patch: RepairPrefillPatch) => void;
};
// One browser deadline includes FileReader and the entire analysis request, not
// just the provider call. The mutation has no transport abort contract: retiring
// a read stops waiting/applying locally, not work already running on the server.
export const REPAIR_READ_TIMEOUT_MS = 120_000;
const REPAIR_TIMEOUT_MESSAGE = "Repair reading timed out after two minutes. Your entries are unchanged. Retry Reading uses the same file, or enter the missing facts manually.";
type ReadRequest = {
  identity: string;
  controller: AbortController;
  deadline: ReturnType<typeof setTimeout> | null;
  reader: FileReader | null;
};
const identityOf = (current: Current) => `${current.claimNumber}|${current.vin}`;

/** Observe late operation rejections even after this browser wait is retired. */
function waitForRead<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stopped = () => {
      signal.removeEventListener("abort", stopped);
      reject(new Error("Repair reading stopped."));
    };
    signal.addEventListener("abort", stopped, { once: true });
    if (signal.aborted) stopped();
    operation.then(
      value => { signal.removeEventListener("abort", stopped); resolve(value); },
      reason => { signal.removeEventListener("abort", stopped); reject(reason); },
    );
  });
}
const dateFields = new Set<string>(["dateOfLoss", "repairStart", "returnedToService", "repairCompleted", "estimateDate"]);
function display(value: string | undefined, date = false): string {
  if (!value) return "Not stated";
  return date && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value.slice(5, 7)}/${value.slice(8)}/${value.slice(0, 4)}` : value;
}

export default function InsuranceDirectRepairUpload({ current, analyze, onApply }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<ReadRequest | null>(null);
  // File bytes are held only by this browser File; never saved in a draft.
  const sourceFile = useRef<File | null>(null);
  const lastIdentity = useRef(identityOf(current));
  const latestCurrent = useRef(current); latestCurrent.current = current;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [facts, setFacts] = useState<InsuranceDirectRepairFacts | null>(null);
  const [applied, setApplied] = useState(false);
  const retire = (dropSource: boolean) => {
    const request = active.current;
    active.current = null;
    if (request) {
      if (request.deadline !== null) clearTimeout(request.deadline);
      request.deadline = null;
      request.controller.abort();
      request.reader?.abort();
    }
    if (dropSource) sourceFile.current = null;
  };
  useEffect(() => {
    const identity = identityOf(current);
    if (lastIdentity.current !== identity) {
      lastIdentity.current = identity;
      retire(true); setBusy(false); setFacts(null); setApplied(false); setError("");
      if (input.current) input.current.value = "";
    }
  }, [current.claimNumber, current.vin]);
  useEffect(() => () => { retire(true); }, []);
  const conflicts = facts ? repairDocumentConflicts(current, facts) : [];
  const clear = () => {
    retire(true);
    setBusy(false); setFacts(null); setApplied(false); setError("");
    if (input.current) input.current.value = "";
  };
  const cancelReading = () => {
    retire(false);
    setBusy(false); setFacts(null); setApplied(false);
    setError("Stopped waiting for repair reading. Your entries are unchanged. Retry Reading uses the same file; Clear Upload Details removes it.");
    if (input.current) input.current.value = "";
  };
  const read = async (file: File) => {
    // Guard synchronously as well as disabling controls: rapid retry/change
    // events must not launch two active reads of the same retained File.
    if (active.current && sourceFile.current === file) return;
    clear();
    const mimeType = file.type || (/\.pdf$/i.test(file.name) ? "application/pdf" : /\.png$/i.test(file.name) ? "image/png" : /\.jpe?g$/i.test(file.name) ? "image/jpeg" : /\.webp$/i.test(file.name) ? "image/webp" : "");
    if (!file.size || file.size > 20 * 1024 * 1024) { setError("Choose one nonempty repair PDF or image up to 20 MB / 30 PDF pages."); return; }
    if (!["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(mimeType)) { setError("Use a repair PDF, PNG, JPG or WEBP image."); return; }
    sourceFile.current = file;
    const request: ReadRequest = { identity: identityOf(latestCurrent.current), controller: new AbortController(), deadline: null, reader: null };
    active.current = request;
    const isCurrent = () => active.current === request && request.identity === identityOf(latestCurrent.current);
    setBusy(true);
    request.deadline = setTimeout(() => {
      if (!isCurrent()) return;
      retire(false); setBusy(false); setError(REPAIR_TIMEOUT_MESSAGE);
      if (input.current) input.current.value = "";
    }, REPAIR_READ_TIMEOUT_MS);
    let base64 = "";
    try {
      base64 = await waitForRead(new Promise<string>((resolve, reject) => {
        const fileReader = new FileReader(); request.reader = fileReader;
        fileReader.onload = () => { const value = String(fileReader.result || ""); resolve(value.slice(value.indexOf(",") + 1)); };
        fileReader.onerror = () => reject(new Error("The repair file could not be read. Retry Reading or choose the file again."));
        fileReader.onabort = () => reject(new Error("Upload cancelled."));
        fileReader.readAsDataURL(file);
      }), request.controller.signal);
      if (!isCurrent()) return;
      const pending = analyze({ fileBase64: base64, fileName: file.name, mimeType: mimeType as RepairMime });
      base64 = "";
      const result = await waitForRead(pending, request.controller.signal);
      if (!isCurrent()) return;
      if (result.error || !result.facts) throw new Error(result.error || "No usable repair fields were found. Enter the missing repair details below.");
      const parsed = insuranceDirectRepairFactsSchema.safeParse(result.facts);
      if (!parsed.success) throw new Error("The repair reader returned an invalid result. Your form was not changed.");
      if (parsed.data.documentKind === "dv_appraisal") throw new Error("This is a DV appraisal, not a repair bill. Use Upload Completed DV Report above.");
      if (!["repair_invoice", "repair_estimate"].includes(parsed.data.documentKind)) throw new Error("This could not be identified as a repair invoice or estimate. Your form was not changed.");
      setFacts(parsed.data);
      const now = latestCurrent.current;
      if (repairDocumentConflicts(now, parsed.data).length) return;
      const fields = REPAIR_PREFILL_FIELDS.filter(([field]) => parsed.data[field] && (!(now[field] || "").trim() || (field === "repairFacility" && now[field] === "Total Recon")) && (field !== "claimNumber" || parsed.data.claimNumberRole === "our")).map(([field]) => field);
      const patch = reviewedRepairPatch(parsed.data, fields);
      lastIdentity.current = `${patch.claimNumber ?? now.claimNumber}|${patch.vin ?? now.vin}`;
      if (fields.length) onApply(patch);
      setApplied(true);
    } catch (reason) {
      if (isCurrent()) setError(reason instanceof Error ? reason.message : "The repair reader is unavailable. Retry Reading or enter the missing details below.");
    } finally {
      base64 = "";
      if (request.reader) {
        request.reader.onload = null; request.reader.onerror = null; request.reader.onabort = null;
        request.reader = null;
      }
      if (active.current === request) {
        if (request.deadline !== null) clearTimeout(request.deadline);
        active.current = null; setBusy(false);
        if (input.current) input.current.value = "";
      }
    }
  };

  return <section id="lou-repair-upload" aria-labelledby="lou-repair-upload-heading" className="rounded-xl border border-amber-300/50 bg-amber-50/50 dark:bg-amber-950/20 text-foreground p-4 space-y-3">
    <div><h3 id="lou-repair-upload-heading" className="text-sm font-semibold">Repair Estimate / Final Bill · Optional Prefill</h3>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">Only needed if your DV report does not include the repair facts. Upload once to fill missing fields automatically. Estimate-written date defaults to brought-in date; Vehicle Out is the release date. Correct dates below if needed. The bill total is repair cost, not diminished value or loss of use. Sources are processed temporarily, not stored or attached. The file stays in browser memory for manual Retry Reading until cleared, replaced, or the claim changes.</p></div>
    <input id="lou-repair-file" ref={input} type="file" accept="application/pdf,image/png,image/jpeg,image/webp,.pdf,.png,.jpg,.jpeg,.webp" className="hidden" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void read(file); }} />
    <div className="flex flex-wrap gap-2"><Button id="lou-repair-read" type="button" size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}{busy ? "Reading and prefilling…" : "Upload Repair Estimate / Final Bill"}</Button>{error && sourceFile.current && !busy && <Button id="lou-repair-retry" type="button" size="sm" variant="outline" onClick={() => { const file = sourceFile.current; if (file) void read(file); }}>Retry Reading</Button>}{(facts || error || busy || sourceFile.current) && <Button id="lou-repair-clear" type="button" size="sm" variant="outline" onClick={busy ? cancelReading : clear}>{busy ? "Cancel Reading" : "Clear Upload Details"}</Button>}</div>
    {busy && <p id="lou-repair-progress" role="status" className="text-xs text-muted-foreground">Reading the repair file and prefilling missing facts. This browser stops waiting within two minutes; your entries stay intact.</p>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {facts && <div className="space-y-2 rounded-md border border-border bg-background/80 p-3 text-xs leading-5">
      {conflicts.map(conflict => <p key={conflict} role="alert" className="text-destructive">{conflict}</p>)}
      {applied && !conflicts.length && <p role="status" className="font-medium">Repair facts prefilled. Existing edits were kept. Fill any missing brought-in or release date below.</p>}
      <details><summary className="cursor-pointer font-medium">Extracted source facts</summary><div className="mt-2 space-y-2">
        <p>Invoice date: {display(facts.invoiceDate, true)} — not a return date</p>
        <p>Repair total (reference only): {facts.repairTotal ? `$${facts.repairTotal}` : "Not stated"}</p>
        {facts.claimNumber && facts.claimNumberRole === "unknown" && <p>Reported reference {facts.claimNumber} has an unknown role; it was not assigned to Whip.</p>}
        {REPAIR_PREFILL_FIELDS.filter(([field]) => facts[field]).map(([field, label]) => <p key={field}><strong>{label}:</strong> {display(facts[field], dateFields.has(field))}{facts.sourcePages[field] ? ` · page ${facts.sourcePages[field]}` : ""}</p>)}
        {facts.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
      </div></details>
    </div>}
  </section>;
}

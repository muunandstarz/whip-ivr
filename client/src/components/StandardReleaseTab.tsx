import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { trpc } from "@/lib/trpc";
import { restoreScalarRecord, useScalarDraftState } from "@/lib/docgenDraftState";
import { useFreshPdfPreview } from "@/hooks/useFreshPdfPreview";
import { toast } from "sonner";
import { buildStandardRelease, createStandardReleaseInput, DEFAULT_RELEASE_STATE_RULES, MARYLAND_BI_REMINDER, releaseStateRulesSchema, STANDARD_RELEASE_CAPACITY_ERROR, validateStandardRelease, type ReleaseKind, type ReleaseStateRule, type StandardReleaseContent, type StandardReleaseInput } from "@shared/standardRelease";
import StandardReleaseSettings from "./StandardReleaseSettings";

type ReleaseForm = StandardReleaseInput & {
  claimNumber: string; vehicle: string; vin: string; adjusterName: string; recipientEmail: string;
  injuryDescription: string; damageDescription: string; additionalNotes: string;
  minorGuardianName: string; isCarrierPayee: boolean; carrierName: string;
  witnessChoiceSet: boolean; attorneyChoiceSet: boolean;
};

export function createStandardReleaseForm(kind: ReleaseKind): ReleaseForm {
  return { ...createStandardReleaseInput(kind), claimNumber: "", vehicle: "", vin: "", adjusterName: "", recipientEmail: "", injuryDescription: "", damageDescription: "", additionalNotes: "", minorGuardianName: "", isCarrierPayee: false, carrierName: "", witnessChoiceSet: false, attorneyChoiceSet: false };
}

/** Old scalar drafts keep their facts, but never regain the retired guardian wording. */
export function restoreStandardReleaseForm(value: unknown, fallback: ReleaseForm): ReleaseForm {
  const restored = restoreScalarRecord(value, fallback);
  const old = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  restored.kind = fallback.kind;
  const priorState = DEFAULT_RELEASE_STATE_RULES.find(row => row.name === restored.state);
  if (priorState) restored.state = priorState.state;
  if (fallback.kind === "pd" && !Object.hasOwn(old, "claimantMode") && restored.isCarrierPayee) {
    restored.claimantMode = "carrier-direct";
    restored.insuredName = restored.insuredName || restored.claimantName;
    restored.claimantName = restored.carrierName;
  }
  return restored;
}

type PreviewProps = { text: string; onCopy: () => void; onPreview?: () => void; onDownload: () => void; filename?: string; pdfUrl?: string | null; extra?: React.ReactNode };
type Props = { kind: ReleaseKind; PreviewPanel: React.ComponentType<PreviewProps>; HandlerSelect: React.ComponentType<{ value: string; onChange: (value: string) => void; label?: string; id?: string }> };
const inputClass = "w-full min-w-0 min-h-11 rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="docgen-section mb-4 overflow-hidden rounded-lg border border-border" data-section-tone="blue"><div className="docgen-section-heading border-b border-border bg-muted/40 px-4 py-2.5"><h3 className="text-sm font-semibold">{title}</h3></div><div className="docgen-section-body space-y-3 p-4">{children}</div></section>;
}
function Check({ id, checked, onChange, children }: { id: string; checked: boolean; onChange: (value: boolean) => void; children: React.ReactNode }) {
  return <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border px-3 py-2 text-sm"><Checkbox id={id} checked={checked} onCheckedChange={value => onChange(value === true)} /><span>{children}</span></label>;
}
function signatureText(content: StandardReleaseContent): string {
  const blocks = [`Claimant Signature:                         Date:\n\n${content.entityClaimant ? "Printed Name and Title:" : "Printed Name:"}`];
  if (content.witness) blocks.push("Witness Signature:                         Date:\n\nPrinted Name:");
  if (content.attorney) blocks.push("Attorney for Claimant Signature:                         Date:\n\nPrinted Name:");
  return `${content.text}\n\n${blocks.join("\n\n")}`;
}

export default function StandardReleaseTab({ kind, PreviewPanel, HandlerSelect }: Props) {
  const [form, setForm] = useScalarDraftState("form", () => createStandardReleaseForm(kind), restoreStandardReleaseForm);
  const settings = trpc.docgen.standardReleaseSettings.useQuery(undefined, { staleTime: 60_000, retry: false });
  const saveSettings = trpc.docgen.saveStandardReleaseSettings.useMutation();
  const emailMutation = trpc.docgen.generateSettlementEmail.useMutation();
  const parsedRules = useMemo(() => releaseStateRulesSchema.safeParse(settings.data?.rules), [settings.data]);
  const ready = parsedRules.success && !settings.isError;
  const rules: readonly ReleaseStateRule[] = parsedRules.success ? parsedRules.data : DEFAULT_RELEASE_STATE_RULES;
  const stateRule = rules.find(row => row.state === form.state);
  const input: StandardReleaseInput = {
    kind, claimantName: form.claimantName, settlementAmount: form.settlementAmount,
    dateOfLoss: form.dateOfLoss, state: form.state, claimantMode: form.claimantMode,
    insuredName: form.insuredName, subrogationFirm: form.subrogationFirm,
    operatorName: form.operatorName, unnamedOperator: form.unnamedOperator,
    claimType: form.claimType, limitedBenefit: form.limitedBenefit,
    policyLimitsPayment: form.policyLimitsPayment, policyLimitDescription: form.policyLimitDescription,
    isMinor: form.isMinor, lacksCapacity: form.lacksCapacity,
    witness: form.witnessChoiceSet ? form.witness : stateRule?.witness ?? false,
    attorney: form.attorneyChoiceSet ? form.attorney : stateRule?.attorney ?? false,
  };
  const source = JSON.stringify({ form, input, rules, ready });
  const current = useRef(source);
  current.current = source;
  const epoch = useRef(0);
  const lastSource = useRef(source);
  if (lastSource.current !== source) { epoch.current++; lastSource.current = source; }
  const mounted = useRef(true);
  const pdfAttempt = useRef<object | null>(null);
  const emailAttempt = useRef<object | null>(null);
  const [generating, setGenerating] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const [error, setError] = useState<{ source: string; message: string } | null>(null);
  const [email, setEmail] = useState<{ source: string; text: string } | null>(null);
  const preview = useFreshPdfPreview(source);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; epoch.current++; pdfAttempt.current = null; emailAttempt.current = null; }; }, []);
  useEffect(() => { pdfAttempt.current = null; emailAttempt.current = null; setGenerating(false); setEmailLoading(false); setEmail(null); setError(null); }, [source]);
  const prefix = kind === "pd" ? "rpd" : kind === "bi" ? "rbi" : "llbi";
  const filename = `Whip_${kind === "limited" ? "Limited_Liability" : `Release_${kind.toUpperCase()}`}_${form.claimNumber.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 96) || "Release"}.pdf`;
  const errors = validateStandardRelease(input, rules);
  let content: StandardReleaseContent | null = null;
  if (ready && errors.length === 0) content = buildStandardRelease(input, rules);
  const text = content ? signatureText(content) : "";
  const capacityBlocked = input.isMinor || input.lacksCapacity;
  const problem = error?.source === source ? error.message : "";

  function change<K extends keyof ReleaseForm>(key: K, value: ReleaseForm[K]) {
    // Retire in-flight results synchronously, even before React commits this edit.
    epoch.current++; pdfAttempt.current = null; emailAttempt.current = null;
    setGenerating(false); setEmailLoading(false); setEmail(null); setError(null);
    setForm(old => ({ ...old, [key]: value }));
  }
  function checked(key: "witness" | "attorney", value: boolean) {
    epoch.current++; pdfAttempt.current = null; emailAttempt.current = null;
    setGenerating(false); setEmailLoading(false); setEmail(null); setError(null);
    setForm(old => ({ ...old, [key]: value, [key === "witness" ? "witnessChoiceSet" : "attorneyChoiceSet"]: true }));
  }
  function changeState(value: string) {
    epoch.current++; pdfAttempt.current = null; emailAttempt.current = null;
    setGenerating(false); setEmailLoading(false); setEmail(null); setError(null);
    setForm(old => ({ ...old, state: value as ReleaseForm["state"], witnessChoiceSet: false, attorneyChoiceSet: false }));
  }
  function getContent() {
    if (!ready) throw new Error("Load the release state settings before generating a release.");
    const validation = validateStandardRelease(input, rules);
    if (validation.length) throw new Error(validation.join("\n"));
    return buildStandardRelease(input, rules);
  }
  function report(message: string) { setError({ source, message }); toast.error(message); }
  async function generate(download: boolean) {
    if (pdfAttempt.current) return;
    const attempt = {}; pdfAttempt.current = attempt;
    const start = epoch.current;
    const stillCurrent = () => mounted.current && current.current === source && epoch.current === start && pdfAttempt.current === attempt;
    try {
      const approved = getContent();
      setGenerating(true); setError(null);
      const { generateStandardReleasePdf } = await import("@/lib/standardReleasePdf");
      if (!stillCurrent()) return;
      const result = await generateStandardReleasePdf(approved);
      if (!stillCurrent()) return;
      preview.replace(result.doc.output("blob"));
      if (download) result.doc.save(filename);
    } catch (cause) {
      if (stillCurrent()) report(cause instanceof Error ? cause.message : "The release could not be generated. Your inputs are still here.");
    } finally {
      if (pdfAttempt.current === attempt) { pdfAttempt.current = null; if (mounted.current) setGenerating(false); }
    }
  }
  async function copy() {
    try {
      const approved = getContent();
      const start = epoch.current;
      await navigator.clipboard.writeText(signatureText(approved));
      if (mounted.current && current.current === source && epoch.current === start) toast.success("Release text copied");
    } catch (cause) { report(cause instanceof Error ? cause.message : "The release text could not be copied."); }
  }
  async function generateEmail() {
    if (emailAttempt.current) return;
    const attempt = {}; emailAttempt.current = attempt;
    const start = epoch.current;
    const stillCurrent = () => mounted.current && current.current === source && epoch.current === start && emailAttempt.current === attempt;
    try {
      getContent();
      if (!form.claimNumber.trim()) throw new Error("Enter the full claim number for the email draft. It will not print on the release.");
      setEmailLoading(true); setError(null);
      const result = await emailMutation.mutateAsync({ type: kind === "pd" ? "pd" : "bi", claimantName: form.claimantName, claimNumber: form.claimNumber, dateOfLoss: form.dateOfLoss, settlementAmount: form.settlementAmount, adjusterName: form.adjusterName, recipientEmail: form.recipientEmail, injuryDescription: kind === "pd" ? form.damageDescription : form.injuryDescription, additionalNotes: `${kind === "limited" ? "Limited liability release. " : ""}${form.additionalNotes}` });
      if (stillCurrent()) { setEmail({ source, text: result.email }); toast.success("Settlement email draft generated"); }
    } catch (cause) {
      if (stillCurrent()) report(cause instanceof Error ? cause.message : "The email draft could not be generated. Your inputs are still here.");
    } finally {
      if (emailAttempt.current === attempt) { emailAttempt.current = null; if (mounted.current) setEmailLoading(false); }
    }
  }
  function field(key: keyof ReleaseForm, label: string, suffix: string, options: { required?: boolean; type?: string; placeholder?: string; maxLength?: number } = {}) {
    const id = `${prefix}-${suffix}`;
    return <div className="min-w-0 space-y-1"><Label htmlFor={id} className="text-xs font-semibold">{label}{options.required ? " *" : ""}</Label><Input id={id} value={String(form[key])} onChange={event => change(key, event.target.value as never)} type={options.type || "text"} placeholder={options.placeholder} required={options.required} maxLength={options.maxLength ?? 200} className="min-h-11 text-sm" /></div>;
  }

  return <div className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-2" data-standard-release={kind}>
    <div className="min-w-0">
      <Section title="Release Details">
        <p className="text-xs leading-relaxed text-muted-foreground">{kind === "pd" ? "For property damage settlements. The named operator is included as a Releasee." : kind === "bi" ? "For full and final bodily injury or UM/UIM settlements against the Whip entities." : "For settlements that preserve claims against other parties."} Signature, printed-name and signing-date lines remain blank.</p>
        {kind === "pd" && <div className="space-y-1"><Label htmlFor={`${prefix}-mode`}>Claimant type</Label><select id={`${prefix}-mode`} value={form.claimantMode} onChange={event => change("claimantMode", event.target.value as ReleaseForm["claimantMode"])} className={inputClass}><option value="individual">Individual claimant</option><option value="carrier-direct">Carrier signing directly</option><option value="carrier-vendor">Carrier through a subrogation firm</option></select></div>}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{field("claimantName", kind === "pd" && form.claimantMode !== "individual" ? "Carrier full legal name" : "Claimant full legal name", "name", { required: true })}{field("settlementAmount", "Settlement amount ($)", "amount", { required: true, placeholder: "12,345.67", maxLength: 32 })}{field("dateOfLoss", "Date of loss", "dol", { required: true, type: "date" })}<div className="space-y-1"><Label htmlFor={`${prefix}-state`} className="text-xs font-semibold">State of loss *</Label><select id={`${prefix}-state`} value={form.state} onChange={event => changeState(event.target.value)} required className={inputClass}><option value="">Select state…</option>{rules.map(row => <option key={row.state} value={row.state}>{row.name}</option>)}</select></div></div>
        {kind === "pd" && form.claimantMode !== "individual" && field("insuredName", "Insured name", "insured", { required: true })}
        {kind === "pd" && form.claimantMode === "carrier-vendor" && field("subrogationFirm", "Subrogation firm", "vendor", { required: true })}
        {kind === "pd" && <><div>{field("operatorName", "Operator full name", "operator", { required: !form.unnamedOperator, maxLength: 160 })}</div><Check id={`${prefix}-unnamed`} checked={form.unnamedOperator} onChange={value => change("unnamedOperator", value)}>Use “the operator of the vehicle involved in the Incident” instead of a name</Check></>}
        {kind === "bi" && <div className="space-y-1"><Label htmlFor={`${prefix}-claim-type`}>Claim type *</Label><select id={`${prefix}-claim-type`} value={form.claimType} onChange={event => change("claimType", event.target.value as ReleaseForm["claimType"])} className={inputClass}><option value="bodily injury">Bodily injury</option><option value="uninsured motorist bodily injury">Uninsured motorist bodily injury</option><option value="underinsured motorist bodily injury">Underinsured motorist bodily injury</option></select></div>}
        {kind === "limited" && <><div className="space-y-1"><Label htmlFor={`${prefix}-benefit`}>Release benefits *</Label><select id={`${prefix}-benefit`} value={form.limitedBenefit} onChange={event => change("limitedBenefit", event.target.value as ReleaseForm["limitedBenefit"])} className={inputClass}><option value="BODILY INJURY">Bodily injury</option><option value="UNINSURED AND UNDERINSURED MOTORIST BENEFITS">Uninsured and underinsured motorist benefits</option></select></div><Check id={`${prefix}-policy-limits`} checked={form.policyLimitsPayment} onChange={value => change("policyLimitsPayment", value)}>This settlement is a policy-limits payment</Check>{form.policyLimitsPayment && <>{field("policyLimitDescription", "Policy-limit benefit wording", "limit-description", { required: true, placeholder: "uninsured and underinsured motorist", maxLength: 160 })}<p className="text-xs text-muted-foreground">Supply the exact benefit description for “the full … limit.” The exhaustion paragraph appears only for a policy-limits payment.</p></>}</>}
      </Section>
      <Section title="Eligibility & Signature Options">
        <Check id={`${prefix}-minor`} checked={form.isMinor} onChange={value => change("isMinor", value)}>Claimant is a minor</Check>
        <Check id={`${prefix}-capacity`} checked={form.lacksCapacity} onChange={value => change("lacksCapacity", value)}>Claimant lacks capacity</Check>
        {capacityBlocked && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:bg-red-950 dark:text-red-100">{STANDARD_RELEASE_CAPACITY_ERROR}</p>}
        <Check id={`${prefix}-witness`} checked={input.witness} onChange={value => checked("witness", value)}>Add witness line</Check>
        <Check id={`${prefix}-attorney`} checked={input.attorney} onChange={value => checked("attorney", value)}>Add attorney line</Check>
        {kind !== "pd" && form.state === "MD" && <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950 dark:bg-amber-950 dark:text-amber-100">{MARYLAND_BI_REMINDER}</p>}
        {kind === "limited" && <p className="text-xs text-muted-foreground">{form.state === "GA" && stateRule?.georgiaParagraph ? "The Georgia apportionment paragraph (O.C.G.A. § 51-12-33) is included." : "The Georgia apportionment paragraph is omitted for this release."}</p>}
        {!ready && <div role={settings.isError ? "alert" : "status"} className="space-y-2 text-xs text-muted-foreground"><p>{settings.isError || settings.data ? "Release state settings could not be loaded. Your form is retained; retry before generating." : "Loading release state settings…"}</p><Button type="button" variant="outline" size="sm" onClick={() => void settings.refetch()}>Retry state settings</Button></div>}
        {ready && <StandardReleaseSettings rules={rules} canEdit={settings.data?.canEdit === true} onSave={async next => { await saveSettings.mutateAsync(next); await settings.refetch(); }} />}
      </Section>
      <Section title="Claim & Email Details">
        <p className="text-xs text-muted-foreground">These details are for your saved draft and email only. The claim number, vehicle, handler and notes do not print on the release.</p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{field("claimNumber", "Full claim number", "claim")}{field("vehicle", "Vehicle (Year/Make/Model)", "vehicle")}{kind === "pd" && field("vin", "VIN", "vin", { maxLength: 40 })}<HandlerSelect value={form.adjusterName} onChange={value => change("adjusterName", value)} label="Handler Name" id={`${prefix}-handler`} />{field("recipientEmail", "Recipient email", "email", { type: "email" })}</div>
        {field(kind === "pd" ? "damageDescription" : "injuryDescription", kind === "pd" ? "Damage description (for email)" : "Injury description (for email)", kind === "pd" ? "damage" : "injury")}
        {field("additionalNotes", "Additional notes (for email)", "notes")}
        <Button type="button" variant="outline" className="min-h-11" onClick={() => void generateEmail()} disabled={emailLoading || capacityBlocked || !ready}>{emailLoading ? "Generating email…" : "Generate Email Draft"}</Button>
        {email?.source === source && <div className="space-y-2 rounded-md border border-border p-3"><div className="flex items-center justify-between gap-2"><h4 className="text-sm font-semibold">Email Draft</h4><Button type="button" variant="ghost" size="sm" onClick={() => void navigator.clipboard.writeText(email.text).then(() => toast.success("Email draft copied")).catch(() => toast.error("The email draft could not be copied."))}>Copy email</Button></div><pre className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words text-xs">{email.text}</pre></div>}
      </Section>
    </div>
    <div className="min-w-0" aria-busy={generating}>
      {problem && <div role="alert" className="mb-3 whitespace-pre-line rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:bg-red-950 dark:text-red-100">{problem}<p className="mt-2 text-xs">Your inputs are still here. No partial release was created.</p></div>}
      <PreviewPanel text={text} onCopy={() => void copy()} onPreview={() => void generate(false)} onDownload={() => void generate(true)} filename={filename} pdfUrl={preview.url} extra={generating ? <span role="status" className="text-xs">Preparing PDF…</span> : undefined} />
    </div>
  </div>;
}

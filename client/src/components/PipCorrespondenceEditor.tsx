import React from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { PipCorrespondence } from "@/lib/pipDocumentModel";

export default function PipCorrespondenceEditor({ value, onChange }: { value: PipCorrespondence; onChange: (patch: Partial<PipCorrespondence>) => void }) {
  const field = (key: keyof PipCorrespondence, label: string, multiline = false, placeholder = "") => {
    const props = { id: `pip-letter-${key}`, value: String(value[key]), onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ [key]: event.target.value }), placeholder };
    return <div key={key} className={multiline ? "sm:col-span-2" : ""}><Label htmlFor={props.id}>{label}</Label>{multiline ? <Textarea {...props} rows={3} /> : <Input {...props} type={key === "preparedDate" || key === "issuedDate" ? "date" : "text"} />}</div>;
  };
  return <details className="rounded-lg border border-border bg-card p-4 text-card-foreground" open>
    <summary className="cursor-pointer text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Payment letter · recipient, review basis and sign-off</summary>
    <p className="my-3 text-sm leading-6 text-muted-foreground">One letter covers every reviewed provider and always accompanies the EOR and payment log. Optional areas are omitted when blank. All outputs are drafts; payment is proposed unless you confirm it was actually issued.</p>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {field("preparedDate", "Letter / prepared date")}{field("delivery", "Delivery method", false, "VIA EMAIL")}{field("recipient", "Recipient / law firm")}{field("attention", "Attention / attorney")}
      {field("recipientAddress", "Recipient mailing address", true)}{field("greeting", "Greeting", false, "Dear Recipient:")}{field("payees", "Joint / other payees")}
      {field("paymentAddress", "Payment mailing destination", true)}
      {field("reviewBasis", "Claim-specific review basis", true, "Source-supported rationale, benchmark/date/locality and any verified statutory or coverage basis. Do not treat the example as a universal fee schedule.")}
      {field("reconsideration", "Reconsideration instructions", true, "If blank, the letter asks for disputed lines and supporting records to the assigned handler.")}
      {field("additionalText", "Additional correspondence", true)}{field("cc", "cc")}
      {field("handlerPhone", "Handler phone / extension")}{field("handlerEmail", "Handler correspondence email")}
    </div>
    <p className="mt-3 text-sm text-muted-foreground">The Prepared by name and Prepared by title fields above apply to this letter, the payment log and every EOR.</p>
    <div className="mt-4 rounded border bg-muted/30 p-3"><label className="flex items-start gap-2 text-sm"><input id="pip-letter-issued" type="checkbox" checked={value.issued} onChange={event => onChange({ issued: event.target.checked })} className="mt-1" /><span>I confirm that the current reviewed payment has actually been issued. This changes payment wording only; it does not issue or send anything.</span></label>{value.issued && <div className="mt-3 max-w-xs">{field("issuedDate", "Actual payment issue date")}</div>}</div>
  </details>;
}

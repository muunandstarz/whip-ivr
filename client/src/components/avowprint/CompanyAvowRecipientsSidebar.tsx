import React, { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronUp, CircleAlert, Mail, Plus, Trash2, UserRound, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { validateRecipientForSend, type AvowDraft } from "@shared/avowprint";
import "./CompanyAvowRecipientsSidebar.css";

export type CompanyAvowRecipientsSidebarProps = {
  draft: AvowDraft;
  onChange: (next: AvowDraft) => void;
  disabled: boolean;
  /** Share this ID with the field editor; changing selection never reassigns existing fields. */
  selectedRecipientId?: string;
  onSelectedRecipientChange?: (id: string) => void;
};

type Recipient = AvowDraft["recipients"][number];

/** Presentation only: readiness continues to use every original validation error. */
function shortFeedback(error: string, recipient: Recipient) {
  if (error.includes("Enter a full name")) return recipient.name.trim() ? "Use a full name of 1–256 characters without control characters." : "Full name needed.";
  if (error.includes("Enter a valid email address")) return recipient.email.trim() ? "Enter a valid email address (up to 320 characters, no control characters)." : "Email needed.";
  if (error.includes("Remove spaces before or after the full name")) return "Remove surrounding name spaces, then generate and review a fresh preview.";
  if (error.includes("Remove spaces before or after the email address")) return "Remove surrounding email spaces, then generate and review a fresh preview.";
  if (error.includes("Review the recipient ID")) return "Check recipient ID, role, signing order and email-link authentication.";
  return error.replace(/^Recipient \d+(?: \(copy only\))?:\s*/, "");
}

function RecipientCard({ recipient, index, routing, fieldCount, selected, selectable, disabled, onUpdate, onRemove, onSelect }: {
  recipient: Recipient;
  index: number;
  routing: AvowDraft["routing"];
  fieldCount: number;
  selected: boolean;
  selectable: boolean;
  disabled: boolean;
  onUpdate: (patch: Partial<Recipient>) => void;
  onRemove: () => void;
  onSelect: () => void;
}) {
  const errors = validateRecipientForSend(recipient, index);
  const nameInvalid = errors.some(error => error.includes("full name"));
  const emailInvalid = errors.some(error => error.includes("email address"));
  const settingsInvalid = errors.some(error => error.includes("recipient ID"));
  const [expanded, setExpanded] = useState(() => errors.length > 0);
  const contentId = useId();
  const messageId = `avow-recipient-${recipient.id}-validation`;
  const label = recipient.name.trim() || `Recipient ${index + 1}`;
  const role = recipient.role === "cc" ? "Copy only" : routing === "parallel" ? "Signer" : `${routing === "mixed" ? "Stage" : "Order"} ${recipient.order}`;
  const isNew = !recipient.name && !recipient.email;
  return <article className="company-recipients__card" data-selected={selected || undefined} data-recipient-id={recipient.id}>
    <div className="company-recipients__card-heading">
      <button type="button" className="company-recipients__contact-toggle" aria-expanded={expanded} aria-controls={contentId} aria-label={`${expanded ? "Collapse" : "Edit"} recipient ${index + 1}: ${label}`} title={`${expanded ? "Collapse" : "Edit"} recipient ${index + 1}`} onClick={() => setExpanded(value => !value)}>
        <span className="company-recipients__avatar" aria-hidden="true">{recipient.role === "cc" ? <Mail size={16} /> : <UserRound size={16} />}</span>
        <span className="company-recipients__identity"><strong>{label}</strong><span>{recipient.email || (expanded ? "" : "Email needed")}</span><span className="company-recipients__meta">{role}{recipient.role === "signer" && ` · ${fieldCount} ${fieldCount === 1 ? "field" : "fields"}`}</span></span>
        <span className="company-recipients__edit" aria-hidden="true">{expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</span>
      </button>
    </div>
    {errors.length > 0 && !expanded && <p className="company-recipients__warning"><CircleAlert size={14} aria-hidden="true" />Contact details need attention.</p>}
    {selectable && recipient.role === "signer" && <button type="button" className="company-recipients__assign" aria-label={`Assign new fields to ${label}`} title={`Assign new fields to ${label}`} aria-pressed={selected} disabled={disabled} onClick={onSelect}><UserRound size={14} aria-hidden="true" />{selected ? "Selected" : "Assign fields"}</button>}
    <div id={contentId} hidden={!expanded} className="company-recipients__contact-form">
      <label>Full name<Input aria-label={`Recipient ${index + 1} full name`} aria-invalid={nameInvalid || undefined} aria-describedby={nameInvalid ? messageId : undefined} value={recipient.name} maxLength={256} disabled={disabled} onChange={event => onUpdate({ name: event.target.value })} autoComplete="off" data-new-recipient={isNew || undefined} /></label>
      <label>Email<Input aria-label={`Recipient ${index + 1} email`} aria-invalid={emailInvalid || undefined} aria-describedby={emailInvalid ? messageId : undefined} type="email" value={recipient.email} maxLength={320} disabled={disabled} onChange={event => onUpdate({ email: event.target.value })} autoComplete="off" /></label>
      <div className="company-recipients__settings">
        <label>Role<select aria-label={`Recipient ${index + 1} role`} aria-invalid={settingsInvalid || undefined} aria-describedby={settingsInvalid ? messageId : undefined} disabled={disabled} value={recipient.role} onChange={event => onUpdate({ role: event.target.value as Recipient["role"] })}><option value="signer">Signer</option><option value="cc">Copy only</option></select></label>
        {recipient.role === "signer" && routing !== "parallel" && <label>{routing === "mixed" ? "Stage" : "Order"}<Input aria-label={`Recipient ${index + 1} ${routing === "mixed" ? "stage" : "order"}`} aria-invalid={settingsInvalid || undefined} aria-describedby={settingsInvalid ? messageId : undefined} type="number" min={1} max={100} value={recipient.order} disabled={disabled} onChange={event => onUpdate({ order: Math.max(1, Math.min(100, Number(event.target.value) || 1)) })} /></label>}
      </div>
      {errors.length > 0 && <p id={messageId} role="status" className="company-recipients__warning"><CircleAlert size={14} aria-hidden="true" />{errors.map(error => shortFeedback(error, recipient)).join(" ")}</p>}
      <button type="button" className="company-recipients__remove" aria-label={`Remove recipient ${index + 1}`} title={`Remove recipient ${index + 1}${fieldCount ? ` and ${fieldCount} assigned fields` : ""}`} disabled={disabled} onClick={onRemove}><Trash2 size={15} aria-hidden="true" />Remove{fieldCount > 0 ? ` & ${fieldCount} ${fieldCount === 1 ? "field" : "fields"}` : ""}</button>
    </div>
  </article>;
}

/** Shared compact presentation for company, standalone and Total Loss; no permission or workspace boundary. */
export default function CompanyAvowRecipientsSidebar({ draft, onChange, disabled, selectedRecipientId, onSelectedRecipientChange }: CompanyAvowRecipientsSidebarProps) {
  const [desktop, setDesktop] = useState(false);
  const [expanded, setExpanded] = useState(() => !draft.recipients.length || draft.recipients.some((recipient, index) => validateRecipientForSend(recipient, index).length > 0));
  const contentId = useId();
  const headingId = useId();
  const section = useRef<HTMLElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<{ id?: string; input?: boolean } | null>(null);
  const signers = draft.recipients.filter(recipient => recipient.role === "signer");
  const selected = signers.find(recipient => recipient.id === selectedRecipientId) ?? signers[0];
  const incomplete = draft.recipients.filter((recipient, index) => validateRecipientForSend(recipient, index).length > 0).length;
  const copies = draft.recipients.length - signers.length;
  const open = desktop || expanded;
  useEffect(() => {
    if (!window.matchMedia) return;
    const media = window.matchMedia("(min-width: 1280px)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!pendingFocus.current) return;
    const target = Array.from(section.current?.querySelectorAll<HTMLElement>("[data-recipient-id]") ?? []).find(element => element.dataset.recipientId === pendingFocus.current?.id);
    const control = target?.querySelector<HTMLElement>(pendingFocus.current.input ? "input" : ".company-recipients__contact-toggle") ?? (!pendingFocus.current.id ? addButton.current : null);
    if (control) { control.focus(); pendingFocus.current = null; }
  }, [draft.recipients, open]);
  const update = (id: string, patch: Partial<Recipient>) => {
    if (disabled) return;
    onChange({ ...draft, recipients: draft.recipients.map(recipient => recipient.id === id ? { ...recipient, ...patch } : recipient), fields: patch.role === "cc" ? draft.fields.filter(field => field.recipientId !== id) : draft.fields });
  };
  const add = () => {
    if (disabled || draft.recipients.length >= 30) return;
    const id = crypto.randomUUID();
    pendingFocus.current = { id, input: true };
    setExpanded(true);
    onChange({ ...draft, recipients: [...draft.recipients, { id, name: "", email: "", role: "signer", order: Math.min(100, Math.max(0, ...signers.map(recipient => recipient.order)) + 1), authentication: "email" }] });
  };
  const remove = (id: string) => {
    if (disabled) return;
    // Remove only this stable ID and its own fields, never renumber or reassign another signer.
    const index = draft.recipients.findIndex(recipient => recipient.id === id);
    pendingFocus.current = { id: (draft.recipients[index + 1] ?? draft.recipients[index - 1])?.id };
    onChange({ ...draft, recipients: draft.recipients.filter(recipient => recipient.id !== id), fields: draft.fields.filter(field => field.recipientId !== id) });
  };
  return <section ref={section} className="company-recipients" aria-label="Recipients and routing">
    <header className="company-recipients__header">
      <div className="company-recipients__title"><Users size={18} aria-hidden="true" /><div><h3 id={headingId}>Recipients</h3><p>{signers.length} {signers.length === 1 ? "signer" : "signers"}{copies > 0 && ` · ${copies} ${copies === 1 ? "copy" : "copies"}`}</p></div></div>
      {!desktop && <button type="button" className="company-recipients__panel-toggle" aria-label={expanded ? "Collapse recipients" : "Expand recipients"} title={expanded ? "Collapse recipients" : "Expand recipients"} aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpanded(value => !value)}>{expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}</button>}
    </header>
    {!open && <p className="company-recipients__collapsed-summary">{incomplete ? `${incomplete} ${incomplete === 1 ? "contact needs" : "contacts need"} details.` : selected && onSelectedRecipientChange ? `New fields: ${selected.name || "Selected signer"}` : "Recipient details"}</p>}
    <div id={contentId} hidden={!open} className="company-recipients__body" aria-labelledby={headingId}>
      <label className="company-recipients__routing">Signing order<select aria-label="Signing order" title="In order: one at a time. Together: all signers. By stage: same-stage signers together." value={draft.routing} disabled={disabled} onChange={event => { if (!disabled) onChange({ ...draft, routing: event.target.value as AvowDraft["routing"] }); }}><option value="sequential">In order</option><option value="parallel">Together</option><option value="mixed">By stage</option></select></label>
      {!draft.recipients.length && <p className="company-recipients__empty"><Users size={22} aria-hidden="true" /><strong>Who needs to sign?</strong></p>}
      <div className="company-recipients__list">{draft.recipients.map((recipient, index) => <RecipientCard key={recipient.id} recipient={recipient} index={index} routing={draft.routing} fieldCount={draft.fields.filter(field => field.recipientId === recipient.id).length} selected={!!onSelectedRecipientChange && recipient.id === selected?.id} selectable={!!onSelectedRecipientChange} disabled={disabled} onUpdate={patch => update(recipient.id, patch)} onRemove={() => remove(recipient.id)} onSelect={() => { if (!disabled) onSelectedRecipientChange?.(recipient.id); }} />)}</div>
      <button ref={addButton} type="button" className="company-recipients__add" aria-label="Add recipient" title="Add recipient" disabled={disabled || draft.recipients.length >= 30} onClick={add}><Plus size={17} aria-hidden="true" />Add recipient</button>
      {draft.recipients.length >= 30 && <p className="company-recipients__intro" role="status">30-recipient limit reached.</p>}
    </div>
  </section>;
}

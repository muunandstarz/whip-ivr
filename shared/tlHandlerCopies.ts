import { recipientSchema, type AvowDraft, type AvowRecipientDraft } from "./avowprint";

/** Owner-approved identities, not guessed mailbox conventions. Jasmine confirmed
 * Cabrera's exact mailbox on December 14, 2026; preserve its geovanni spelling. */
export type TLApprovedHandler = { key: "cabrera" | "monique-scott"; label: "Giovanni Cabrera" | "Monique Scott"; canonicalName: string; handlerId: number; email: string | null };
export const TL_APPROVED_HANDLERS: readonly TLApprovedHandler[] = [
  { key: "cabrera", label: "Giovanni Cabrera", canonicalName: "Giovanni Cabrera", handlerId: 330001, email: "geovanni.cabrera@drivewhip.com" },
  { key: "monique-scott", label: "Monique Scott", canonicalName: "Monique Scott", handlerId: 5490001, email: "monique.scott@drivewhip.com" },
];
export const TL_HANDLER_COPY_PREFIX = "tl-handler-copy:";
export const TL_MAX_COPY_RECIPIENTS = 20;
const identity = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
const mailbox = (value: string) => value.trim().toLowerCase();
export function normalizeTLApprovedHandler(value: string): TLApprovedHandler | null {
  return TL_APPROVED_HANDLERS.find(handler => identity(handler.label) === identity(value) || identity(handler.canonicalName) === identity(value) || (handler.key === "cabrera" && identity(value) === "gioni cabrera")) ?? null;
}
export function isTLManagedHandlerCopy(recipient: Pick<AvowRecipientDraft, "id">): boolean {
  return TL_APPROVED_HANDLERS.some(handler => recipient.id === `${TL_HANDLER_COPY_PREFIX}${handler.key}`);
}
const removableManagedCopy = (draft: AvowDraft, recipient: AvowRecipientDraft) =>
  isTLManagedHandlerCopy(recipient) && recipient.role === "cc" && recipient.authentication === "email" &&
  !recipient.tlOwner && !recipient.tlRepresentative && !draft.fields.some(field => field.recipientId === recipient.id);
const validDestination = (recipient: AvowRecipientDraft, email: string) =>
  recipientSchema.safeParse(recipient).success && recipient.name === recipient.name.trim() && recipient.email === recipient.email.trim() && mailbox(recipient.email) === mailbox(email);

/** Explicit draft-edit action only: never call on a frozen manifest or at Send.
 * Retire ONLY our prior copy-only marker. Manual contacts, partial rows, signers,
 * fields, selected originals and literal wording are preserved. The optional
 * requester address comes from native readiness, never a manual self-CC input. */
export function syncTLHandlerCopyRecipients(draft: AvowDraft, requesterEmail?: string | null): AvowDraft {
  if (!draft.tl) return draft;
  const handler = normalizeTLApprovedHandler(draft.tl.handlerName);
  const email = handler?.email;
  // A correct managed row is already reviewed input: keep its exact index/name
  // and return the same draft rather than needlessly invalidating a preview.
  const retain = handler && email && mailbox(requesterEmail ?? "") !== mailbox(email) &&
    !draft.recipients.some(recipient => !removableManagedCopy(draft, recipient) && validDestination(recipient, email))
    ? draft.recipients.find(recipient => removableManagedCopy(draft, recipient) &&
      recipient.id === `${TL_HANDLER_COPY_PREFIX}${handler.key}` && validDestination(recipient, email))
    : undefined;
  const recipients = draft.recipients.filter(recipient => recipient === retain || !removableManagedCopy(draft, recipient)).map(recipient =>
    recipient === retain && handler && identity(recipient.name) === "gioni cabrera"
      ? { ...recipient, name: handler.label } : recipient);
  if (handler && email && mailbox(requesterEmail ?? "") !== mailbox(email) &&
      !recipients.some(recipient => validDestination(recipient, email)) &&
      recipients.filter(recipient => recipient.role === "cc").length < TL_MAX_COPY_RECIPIENTS && recipients.length < 30 &&
      !recipients.some(recipient => recipient.id === `${TL_HANDLER_COPY_PREFIX}${handler.key}`)) {
    recipients.push({ id: `${TL_HANDLER_COPY_PREFIX}${handler.key}`, name: handler.label, email, role: "cc", order: 100, authentication: "email" });
  }
  if (JSON.stringify(recipients) === JSON.stringify(draft.recipients)) return draft;
  return { ...draft, recipients };
}

/** Readiness/new final generation/Send only. Send validates the EXISTING exact
 * frozen recipients and trusted requester; it must not repair the reviewed source. */
export function validateTLHandlerCopy(draft: AvowDraft, requesterEmail?: string | null): string[] {
  if (!draft.tl) return [];
  const errors: string[] = [];
  const handler = normalizeTLApprovedHandler(draft.tl.handlerName);
  if (!handler) errors.push("Choose Giovanni Cabrera or Monique Scott as the letter handler before sending. The historical handler value is retained; select deliberately, then save, generate and review a fresh preview.");
  else if (!handler.email) errors.push(`${handler.label}'s verified handler copy email is unavailable. Ask the owner to supply the verified address, or deliberately select Monique Scott, then save, generate and review a fresh preview. Plain save and working preview remain available; nothing has been sent.`);
  if (draft.recipients.filter(recipient => recipient.role === "cc").length > TL_MAX_COPY_RECIPIENTS)
    errors.push("Use at most 20 copy-only recipients, including the automatic letter-handler copy. Remove an unused copy, then save, generate and review a fresh preview.");
  const managed = draft.recipients.filter(isTLManagedHandlerCopy);
  for (const recipient of managed) {
    if (!handler?.email || recipient.id !== `${TL_HANDLER_COPY_PREFIX}${handler.key}` || recipient.role !== "cc" ||
        recipient.tlOwner || recipient.tlRepresentative || draft.fields.some(field => field.recipientId === recipient.id) ||
        !validDestination(recipient, handler.email)) {
      errors.push("The automatic letter-handler copy is stale or malformed. Reapply the chosen handler, then save, generate and review a fresh preview; copy recipients must not sign or own fields.");
    }
  }
  if (managed.length > 1) errors.push("Keep one automatic letter-handler copy. Reapply the chosen handler, then save, generate and review a fresh preview.");
  const email = handler?.email;
  if (handler && email) {
    const destinations = draft.recipients.filter(recipient => validDestination(recipient, email));
    const requesterIsHandler = mailbox(requesterEmail ?? "") === mailbox(email);
    if (!requesterIsHandler && !destinations.length)
      errors.push(`The frozen preview is missing ${handler.label}'s verified handler copy (${email}). Reapply the chosen handler, then save, generate and review a fresh preview before sending.`);
    if (!requesterIsHandler && !destinations.length &&
        (draft.recipients.filter(recipient => recipient.role === "cc").length >= TL_MAX_COPY_RECIPIENTS || draft.recipients.length >= 30))
      errors.push("There is no room for the automatic letter-handler copy. Remove an unused copy/recipient (maximum 20 copies and 30 recipients), reapply the handler, then save, generate and review a fresh preview.");
    if (managed.length && (requesterIsHandler || destinations.some(recipient => !isTLManagedHandlerCopy(recipient))))
      errors.push("The automatic letter-handler copy duplicates the requester or an existing recipient. Reapply the chosen handler, then save, generate and review a fresh preview.");
  }
  return Array.from(new Set(errors));
}

/** Native completion queue dedup only for the chosen TL handler. The requester
 * retains its mandatory sender_completion row, and original recipient snapshots
 * are never rewritten. Other manual destinations keep the existing policy. */
export function tlHandlerCompletionRecipientIds(draft: AvowDraft, requesterEmail: string, recipients: Pick<AvowRecipientDraft, "id" | "email">[] = draft.recipients, frozenHandlerEmail?: string): string[] {
  const email = frozenHandlerEmail ?? (draft.tl && normalizeTLApprovedHandler(draft.tl.handlerName)?.email);
  if (!email) return recipients.map(recipient => recipient.id);
  let addressed = mailbox(requesterEmail) === mailbox(email);
  return recipients.filter(recipient => {
    if (mailbox(recipient.email) !== mailbox(email)) return true;
    if (addressed) return false;
    addressed = true;
    return true;
  }).map(recipient => recipient.id);
}

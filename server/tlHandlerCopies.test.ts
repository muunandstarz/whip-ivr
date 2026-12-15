import { describe, expect, it } from "vitest";
import { emptyAttachments, initialTLDraft, workspaceDraftSchema, type AvowDraft, type AvowRecipientDraft } from "../shared/avowprint";
import { normalizeTLApprovedHandler, syncTLHandlerCopyRecipients, tlHandlerCompletionRecipientIds, validateTLHandlerCopy } from "../shared/tlHandlerCopies";
const email = "monique.scott@drivewhip.com";
const contact = (id = "manual", role: "cc" | "signer" = "cc", address = email): AvowRecipientDraft => ({ id, name: "User-entered identity", email: address, role, order: 3, authentication: "email" });
const draft = (): AvowDraft => ({ tl: { ...initialTLDraft(), handlerName: "Monique Scott" }, recipients: [], fields: [], routing: "mixed", attachments: { ...emptyAttachments(), poa: ["retained-original"] } });
describe("approved TL handler completion copies", () => {
  it("normalizes both approved Cabrera labels using the owner's exact confirmed mailbox without rewriting wording", () => {
    for (const label of [" Gioni  Cabrera ", "Giovanni Cabrera", "GIONI CABRERA"]) expect(normalizeTLApprovedHandler(label)).toMatchObject({ label: "Giovanni Cabrera", canonicalName: "Giovanni Cabrera", email: "geovanni.cabrera@drivewhip.com" });
    expect(normalizeTLApprovedHandler("unknown historical handler")).toBeNull();
    const d = draft(); d.tl!.handlerName = "Giovanni Cabrera";
    const next = syncTLHandlerCopyRecipients(d);
    expect(next.tl!.handlerName).toBe("Giovanni Cabrera");
    expect(next.recipients).toEqual([{ id: "tl-handler-copy:cabrera", name: "Giovanni Cabrera", email: "geovanni.cabrera@drivewhip.com", role: "cc", order: 100, authentication: "email" }]);
    expect(syncTLHandlerCopyRecipients(next)).toBe(next); expect(validateTLHandlerCopy(next)).toEqual([]);
  });
  it("corrects only the managed legacy copy name on explicit sync, retaining email, placement and original draft", () => {
    const d = draft(); d.tl!.handlerName = "Gioni Cabrera";
    const legacy = syncTLHandlerCopyRecipients(d);
    legacy.recipients[0].name = "Gioni Cabrera";
    const before = structuredClone(legacy);
    const next = syncTLHandlerCopyRecipients(legacy);
    expect(legacy).toEqual(before);
    expect(next.recipients).toEqual([{ ...before.recipients[0], name: "Giovanni Cabrera" }]);
    expect(next.tl!.handlerName).toBe("Gioni Cabrera");
    expect(next.recipients[0].email).toBe("geovanni.cabrera@drivewhip.com");
    expect(syncTLHandlerCopyRecipients(next)).toBe(next);
    expect(validateTLHandlerCopy(next)).toEqual([]);
  });
  it("adds exactly one strict native copy-only row without fields or literal wording changes", () => {
    const d = draft(), before = structuredClone(d), next = syncTLHandlerCopyRecipients(d);
    expect(next.recipients).toEqual([{ id: "tl-handler-copy:monique-scott", name: "Monique Scott", email, role: "cc", order: 100, authentication: "email" }]);
    expect(workspaceDraftSchema.parse(next)).toEqual(next);
    expect(next.fields).toEqual([]); expect(next.tl).toBe(d.tl); expect(next.attachments).toBe(d.attachments);
    expect(d).toEqual(before); expect(syncTLHandlerCopyRecipients(next)).toBe(next); expect(validateTLHandlerCopy(next)).toEqual([]);
  });
  it("keeps an unchanged managed copy before the co-owner in place without triggering another save", () => {
    const d = syncTLHandlerCopyRecipients(draft());
    d.recipients.unshift(contact("claimant", "signer", "claimant@example.test"));
    d.recipients.push({ ...contact("co-owner", "signer", "co-owner@example.test"), tlOwner: "co-owner" });
    const before = structuredClone(d);
    expect(syncTLHandlerCopyRecipients(d)).toBe(d); expect(d).toEqual(before);
    expect(d.recipients.map(r => r.id)).toEqual(["claimant", "tl-handler-copy:monique-scott", "co-owner"]);
    const requester = syncTLHandlerCopyRecipients(d, email.toUpperCase());
    expect(requester.recipients.map(r => r.id)).toEqual(["claimant", "co-owner"]);
    d.recipients.push(contact("manual", "cc", email.toUpperCase()));
    expect(syncTLHandlerCopyRecipients(d).recipients.map(r => r.id)).toEqual(["claimant", "co-owner", "manual"]);
  });
  it.each(["manual", "signer", "requester"])("deduplicates %s case-insensitively and preserves manual identities", mode => {
    const d = draft();
    if (mode !== "requester") d.recipients.push(contact("manual", mode === "signer" ? "signer" : "cc", email.toUpperCase()));
    const next = syncTLHandlerCopyRecipients(d, mode === "requester" ? email.toUpperCase() : undefined);
    expect(next.recipients).toEqual(d.recipients); expect(validateTLHandlerCopy(next, mode === "requester" ? email : undefined)).toEqual([]);
  });
  it("retires only the prior managed copy, retaining every manual partial and custom field", () => {
    const d = syncTLHandlerCopyRecipients(draft());
    d.recipients.push(contact("manual", "cc", "copy@"), { ...contact("partial", "signer", ""), name: "" });
    d.fields.push({ id: "manual-field", recipientId: "partial", type: "text", page: 12, x: 10, y: 10, width: 10, height: 2, required: false, label: "Custom manual field" });
    d.tl!.handlerName = "Gioni Cabrera";
    const next = syncTLHandlerCopyRecipients(d);
    expect(next.recipients.slice(0, -1)).toEqual(d.recipients.slice(1));
    expect(next.recipients.at(-1)).toMatchObject({ id: "tl-handler-copy:cabrera", role: "cc", email: "geovanni.cabrera@drivewhip.com" });
    expect(next.fields).toBe(d.fields); expect(next.attachments.poa).toEqual(["retained-original"]);
  });
  it("does not delete a managed-ID signer, owner or field-bound malformed row", () => {
    for (const mode of ["signer", "owner", "field"]) {
      const d = syncTLHandlerCopyRecipients(draft());
      if (mode === "signer") d.recipients[0].role = "signer";
      if (mode === "owner") d.recipients[0].tlOwner = "claimant";
      if (mode === "field") d.fields.push({ id: "field", recipientId: d.recipients[0].id, type: "text", page: 1, x: 0, y: 0, width: 1, height: 1, required: false, label: "Manual" });
      const next = syncTLHandlerCopyRecipients(d);
      expect(next.recipients).toEqual(d.recipients); expect(validateTLHandlerCopy(next).join(" ")).toMatch(/stale or malformed/);
    }
  });
  it("never exceeds 20 copies or 30 recipients, and explains capacity without dropping a contact", () => {
    const d = draft(); d.recipients = Array.from({ length: 20 }, (_, i) => contact(`copy${i}`, "cc", `copy${i}@example.test`));
    expect(syncTLHandlerCopyRecipients(d)).toBe(d); expect(validateTLHandlerCopy(d).join(" ")).toMatch(/missing/);
    const full = draft(); full.recipients = Array.from({ length: 30 }, (_, i) => contact(`signer${i}`, "signer", `signer${i}@example.test`));
    expect(syncTLHandlerCopyRecipients(full)).toBe(full);
    d.recipients.push(contact("overflow")); expect(validateTLHandlerCopy(d).join(" ")).toMatch(/at most 20/);
  });
  it("does not treat malformed partial manual addresses as approved destinations", () => {
    const d = draft(); d.recipients.push({ ...contact(), name: "" });
    const next = syncTLHandlerCopyRecipients(d); expect(next.recipients).toHaveLength(2); expect(next.recipients[0]).toEqual(d.recipients[0]);
    const missing = draft(); missing.recipients = [{ ...contact(), email: " monique.scott@drivewhip.com " }];
    expect(validateTLHandlerCopy(missing).join(" ")).toMatch(/missing/);
  });
  it("requires a deliberate new handler choice and detects stale/duplicate managed rows", () => {
    const d = syncTLHandlerCopyRecipients(draft()); d.tl!.handlerName = "Legacy historical handler";
    expect(validateTLHandlerCopy(d).join(" ")).toMatch(/select deliberately/);
    d.tl!.handlerName = "Monique Scott"; d.recipients.push(contact());
    expect(validateTLHandlerCopy(d).join(" ")).toMatch(/duplicates/);
  });
  it("deduplicates only the chosen handler in the native completion queue, retaining requester priority", () => {
    const d = draft(); d.recipients = [contact("handler-signer", "signer"), contact("manual-copy", "cc", email.toUpperCase()), contact("other", "cc", "other@example.test")];
    expect(tlHandlerCompletionRecipientIds(d, "requester@example.test")).toEqual(["handler-signer", "other"]);
    expect(tlHandlerCompletionRecipientIds(d, email.toUpperCase())).toEqual(["other"]);
    d.tl = null; expect(tlHandlerCompletionRecipientIds(d, email)).toEqual(d.recipients.map(r => r.id));
  });
});

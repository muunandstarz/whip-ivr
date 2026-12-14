import { describe, expect, it } from "vitest";
import { avowDraftValidationMessage, emptyAttachments, initialTLDraft, recipientDraftSchema, recipientSchema, validateSigningFields, workspaceDraftSchema, type AvowDraft, type AvowField } from "../shared/avowprint";

const recipient = { id: "synthetic", name: "", email: "", role: "signer" as const, order: 1, authentication: "email" as const };
const field: AvowField = { id: "signature", recipientId: recipient.id, type: "signature", page: 1, x: 10, y: 10, width: 50, height: 8, required: true, label: "Signature" };
const draft = (): AvowDraft => ({ tl: null, recipients: [{ ...recipient }], fields: [field], routing: "sequential", attachments: emptyAttachments() });

describe("recipient draft versus strict send contract", () => {
  it.each([{ name: "", email: "" }, { name: "  Synthetic partial  ", email: "synthetic@" }, { name: "", email: "partial" }])("preserves unfinished contacts exactly through draft parsing: %j", contact => {
    const input = { ...draft(), recipients: [{ ...recipient, ...contact }] };
    expect(workspaceDraftSchema.parse(input)).toEqual(input);
    expect(recipientDraftSchema.parse(input.recipients[0])).toEqual(input.recipients[0]);
    expect(validateSigningFields(input.recipients, input.fields, 1).join(" ")).toMatch(/Recipient 1:/);
    expect(JSON.stringify(input)).not.toContain("tlRepresentative");
  });
  it("keeps strict recipient schema, optional representative binding and exact canonical sends", () => {
    expect(recipientSchema.safeParse(recipient).success).toBe(false);
    const valid = { ...recipient, name: "Synthetic Signer", email: "synthetic@example.invalid", tlRepresentative: true };
    expect(recipientSchema.parse(valid)).toEqual(valid);
    expect(validateSigningFields([valid], [field], 1)).toEqual([]);
    const spaced = { ...valid, name: " Synthetic Signer ", email: " synthetic@example.invalid " };
    expect(workspaceDraftSchema.parse({ ...draft(), recipients: [spaced] }).recipients).toEqual([spaced]);
    expect(validateSigningFields([spaced], [field], 1).join(" ")).toMatch(/fresh preview/);
  });
  it("blocks invalid copy recipients rather than dropping them", () => {
    const signer = { ...recipient, name: "Synthetic Signer", email: "signer@example.invalid" };
    const cc = { ...recipient, id: "copy", role: "cc" as const, name: "Synthetic Copy", email: "not-an-email" };
    const input = { ...draft(), recipients: [signer, cc] };
    expect(workspaceDraftSchema.parse(input)).toEqual(input);
    expect(validateSigningFields(input.recipients, input.fields, 1)).toEqual([expect.stringMatching(/Recipient 2 \(copy only\): Enter a valid email/)]);
  });
  it.each([{ authentication: "sms" }, { role: "admin" }, { order: 0 }, { token: "invented" }, { name: "Bad\nName" }, { email: "bad\r@example.invalid" }])("rejects unsupported routing/authentication/contact settings: %j", patch => {
    const result = workspaceDraftSchema.safeParse({ ...draft(), recipients: [{ ...recipient, ...patch }] });
    expect(result.success).toBe(false);
    if (!result.success) {
      const message = avowDraftValidationMessage(result.error);
      expect(message).toContain("Recipient 1:");
      expect(message).not.toMatch(/\"code\"|\"path\"|invalid_format/);
    }
  });
  it("preserves immutable legacy TL snapshots without adding optional contact properties", () => {
    const tl = initialTLDraft("2026-12-08"); delete tl.hasCoOwner; delete tl.coOwnerEmail; delete tl.poaMode;
    delete tl.titleReturnInstructions;
    const input = { ...draft(), tl, recipients: [{ ...recipient, name: "Synthetic", email: "synthetic@example.invalid" }] };
    const before = JSON.stringify(input);
    expect(JSON.stringify(workspaceDraftSchema.parse(input))).toBe(before);
    expect(JSON.stringify(input)).toBe(before);
  });
  it("retains signing-field ownership, unique IDs and page constraints", () => {
    const valid = { ...recipient, name: "Synthetic", email: "synthetic@example.invalid" };
    expect(validateSigningFields([valid, valid], [field], 1)).toContain("Recipient IDs must be unique.");
    expect(validateSigningFields([valid], [{ ...field, recipientId: "unknown", page: 2 }], 1)).toEqual(expect.arrayContaining(["Every field must belong to a signing recipient, not a copy-only recipient.", "A field is outside this PDF."]));
    expect(validateSigningFields([], [], 1)).toEqual(["Add at least one signer."]);
  });
});

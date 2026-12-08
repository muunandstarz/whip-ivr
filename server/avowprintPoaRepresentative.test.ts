import { describe, expect, it } from "vitest";
import { addSuggestedTLOwnerFields, emptyAttachments, hasTLPoaRepresentative, initialTLDraft, syncTLOwnerRecipients, TL_POA_REPRESENTATIVE, validateTLCoOwnerSigning, validateTLDraft, workspaceDraftSchema, type AvowDraft, type AvowField } from "../shared/avowprint";

type Suggestion = Omit<AvowField, "id" | "recipientId">;
const suggestions: Suggestion[] = [
  { type: "signature", page: 1, x: 10, y: 50, width: 40, height: 3, required: true, label: "Settlement letter — owner signature" },
  ...(["signature", "date", "text"] as const).map((type, i) => ({ type, page: 3, x: 10, y: 40 + i * 5, width: 40, height: 3, required: true, label: `Maryland POA — Representative ${type === "text" ? "execution capacity" : type}` })),
];
function workspace(): AvowDraft {
  return { tl: { ...initialTLDraft("2026-12-08"), claimantName: "Taylor Example", claimantEmail: "taylor@example.test", street: "100 Example Street", city: "Rockville", state: "MD", zip: "20850", salutation: "Taylor", claimNumber: "SYNTHETIC-POA-REP", dateOfLoss: "2026-11-12", vehicle: "2019 Honda Civic", vin: "1HGCV1F14KA123456", adjustedValue: "10000", taxRate: "6", operatorName: "Jordan Sample", poaRepresentativeEmail: "representative@example.test" }, recipients: [], fields: [], routing: "sequential", attachments: emptyAttachments() };
}

describe("Maryland POA representative execution", () => {
  it("keeps absent contact absent in legacy immutable snapshots", () => {
    const d = workspace(); delete d.tl!.poaRepresentativeEmail;
    expect(workspaceDraftSchema.parse(d)).toEqual(d);
    expect(Object.hasOwn(workspaceDraftSchema.parse(d).tl!, "poaRepresentativeEmail")).toBe(false);
    expect(hasTLPoaRepresentative(d.tl!)).toBe(false);
    expect(addSuggestedTLOwnerFields(d, suggestions).fields.map(f => f.recipientId)).toEqual(["claimant"]);
    expect(validateTLCoOwnerSigning(d, suggestions, 7)).toEqual([]);
  });
  it("adds a distinct signer for the supplied email without assigning representative fields to the claimant", () => {
    const d = workspace(), next = addSuggestedTLOwnerFields(d, suggestions);
    expect(next.recipients).toHaveLength(2);
    expect(next.recipients[1]).toMatchObject({ id: "poa-representative", name: TL_POA_REPRESENTATIVE.name, email: "representative@example.test", role: "signer", order: 2, tlRepresentative: true });
    expect(next.fields.filter(f => /Representative/.test(f.label)).every(f => f.recipientId === "poa-representative")).toBe(true);
    expect(next.fields.filter(f => !/Representative/.test(f.label)).every(f => f.recipientId === "claimant")).toBe(true);
    expect(validateTLCoOwnerSigning(next, suggestions, 7)).toEqual([]);
    expect(addSuggestedTLOwnerFields(next, suggestions)).toEqual(next);
    expect(d.recipients).toEqual([]);
  });
  it("reuses an exact custom recipient and preserves stage, custom fields and routing across email corrections", () => {
    const d = workspace(); d.routing = "mixed";
    d.recipients = [{ id: "custom-representative", name: TL_POA_REPRESENTATIVE.name, email: d.tl!.poaRepresentativeEmail!, role: "cc", order: 8, authentication: "email" }];
    const first = addSuggestedTLOwnerFields(d, suggestions), fields = structuredClone(first.fields);
    first.tl!.poaRepresentativeEmail = "corrected@example.test";
    const next = syncTLOwnerRecipients(first);
    expect(next.recipients[0]).toMatchObject({ id: "custom-representative", email: "corrected@example.test", role: "signer", order: 8, tlRepresentative: true });
    expect(next.fields).toEqual(fields); expect(next.routing).toBe("mixed");
    expect(validateTLCoOwnerSigning(next, suggestions, 7)).toEqual([]);
  });
  it.each(["cc", "wrong-name", "wrong-email", "missing-signature", "missing-date", "missing-capacity", "wrong-owner", "wrong-page", "wrong-position", "optional", "duplicate"]) ("blocks representative %s bypass", mode => {
    const d = addSuggestedTLOwnerFields(workspace(), suggestions), rep = d.recipients.find(r => r.tlRepresentative)!;
    if (mode === "cc") rep.role = "cc";
    if (mode === "wrong-name") rep.name = "Another Person";
    if (mode === "wrong-email") rep.email = "other@example.test";
    if (mode.startsWith("missing-")) d.fields = d.fields.filter(f => !(f.recipientId === rep.id && f.type === ({ "missing-signature": "signature", "missing-date": "date", "missing-capacity": "text" } as Record<string,string>)[mode]));
    const signature = d.fields.find(f => f.recipientId === rep.id && f.type === "signature");
    if (mode === "wrong-owner") signature!.recipientId = "claimant";
    if (mode === "wrong-page") signature!.page = 1;
    if (mode === "wrong-position") signature!.x += 4;
    if (mode === "optional") signature!.required = false;
    if (mode === "duplicate") d.recipients.push({ ...rep, id: "duplicate" });
    expect(validateTLCoOwnerSigning(d, suggestions, 7).length).toBeGreaterThan(0);
  });
  it("requires fresh renderer evidence rather than trusting labels from an old preview", () => {
    const d = addSuggestedTLOwnerFields(workspace(), suggestions);
    expect(validateTLCoOwnerSigning(d, [], 7).join(" ")).toContain("Generate a fresh packet");
  });
  it.each(["", "   "]) ("removes only managed representative recipients and fields when contact is cleared to %j", email => {
    const d = addSuggestedTLOwnerFields(workspace(), suggestions); d.tl!.poaRepresentativeEmail = email;
    const next = syncTLOwnerRecipients(d);
    expect(next.recipients.map(r => r.id)).toEqual(["claimant"]);
    expect(next.fields.map(f => f.recipientId)).toEqual(["claimant"]);
  });
  it("never adds Maryland representative boxes to an uploaded alternative POA", () => {
    const d = addSuggestedTLOwnerFields(workspace(), suggestions); d.tl!.poaMode = "uploaded";
    const next = syncTLOwnerRecipients(d);
    expect(next.recipients.map(r => r.id)).toEqual(["claimant"]);
    expect(hasTLPoaRepresentative(next.tl!)).toBe(false);
    expect(next.tl!.poaRepresentativeEmail).toBe("representative@example.test");
    expect(validateTLCoOwnerSigning(next, [], 7)).toEqual([]);
  });
  it("does not promote an owner into the representative even if name and mailbox match", () => {
    const d = workspace(); d.tl!.claimantName = TL_POA_REPRESENTATIVE.name; d.tl!.claimantEmail = d.tl!.poaRepresentativeEmail!;
    const next = addSuggestedTLOwnerFields(d, suggestions);
    expect(next.recipients).toHaveLength(2);
    expect(next.fields.filter(f => /Representative/.test(f.label)).every(f => f.recipientId !== "claimant")).toBe(true);
  });
  it("validates a supplied email but allows saving an unfinished draft", () => {
    const d = workspace(); d.tl!.poaRepresentativeEmail = "bad";
    expect(workspaceDraftSchema.safeParse(d).success).toBe(true);
    expect(validateTLDraft(d.tl!)).toContain("Enter a valid Maryland POA representative email.");
    expect(syncTLOwnerRecipients(d).recipients.some(r => r.tlRepresentative)).toBe(false);
  });
});

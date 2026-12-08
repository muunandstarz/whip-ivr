import { describe, expect, it } from "vitest";
import {
  initialTLDraft, tlDraftSchema, workspaceDraftSchema, emptyAttachments,
  hasTLCoOwner, validateTLDraft, syncTLOwnerRecipients,
  addSuggestedTLOwnerFields, resolveTLPoaMode, validateTLCoOwnerSigning,
  type AvowDraft, type AvowField, type TLDraft,
} from "../shared/avowprint";

type Suggested = Omit<AvowField, "id" | "recipientId">;
function joint(): TLDraft {
  return { ...initialTLDraft("2026-12-08"), hasCoOwner: true,
    claimantName: "Taylor Example", claimantEmail: "taylor@example.test",
    street: "100 Example Street", city: "Rockville", state: "MD", zip: "20850",
    coOwnerName: "Casey Example", coOwnerEmail: "casey@example.test",
    coOwnerStreet: "200 Example Road", coOwnerCity: "Rockville", coOwnerState: "MD", coOwnerZip: "20850",
    salutation: "Taylor and Casey", claimNumber: "SYNTHETIC-CO-OWNER", dateOfLoss: "2026-11-12",
    vehicle: "2019 Honda Civic", vin: "1HGCV1F14KA123456", adjustedValue: "10000.00", taxRate: "6", operatorName: "Jordan Sample" };
}
function workspace(tl = joint()): AvowDraft { return { tl, recipients: [], fields: [], attachments: emptyAttachments(), routing: "sequential" }; }
function suggestions(): Suggested[] {
  const fields: Suggested[] = [];
  for (const page of [1, 2, 3]) for (const co of [false, true]) for (const type of (page < 3 ? ["signature", "date", "name"] : ["signature", "date"]) as AvowField["type"][]) {
    fields.push({ type, page, x: type === "date" ? 65 : 10, y: (co ? 50 : 20) + (type === "name" ? 7 : 0), width: type === "date" ? 25 : 40, height: 3, required: true, label: `${page === 1 ? "Settlement letter" : page === 2 ? "General Release" : "Maryland POA"} — ${co ? "co-owner" : "owner"} ${type}` });
  }
  return fields;
}
const complete = () => addSuggestedTLOwnerFields(workspace(), suggestions());

describe("explicit and legacy Total Loss co-owner details", () => {
  it("starts single-owner and requires no co-owner information", () => {
    const d = joint(); d.hasCoOwner = false;
    expect(hasTLCoOwner(initialTLDraft())).toBe(false);
    expect(validateTLDraft(d)).toEqual([]);
    d.coOwnerEmail = "not an email"; d.coOwnerName = "";
    expect(validateTLDraft(d)).toEqual([]);
  });
  it("parses legacy immutable drafts without injecting new keys or losing data", () => {
    const d = joint(); delete d.hasCoOwner; delete d.coOwnerEmail;
    expect(tlDraftSchema.parse(d)).toEqual(d);
    expect(workspaceDraftSchema.parse(workspace(d))).toEqual(workspace(d));
    expect(hasTLCoOwner(d)).toBe(true);
    expect(validateTLDraft(d)).toContain("A valid co-owner email is required.");
    d.coOwnerName = ""; // Address-only historical drafts are not silently discarded.
    expect(hasTLCoOwner(d)).toBe(true);
  });
  it.each(["coOwnerName", "coOwnerStreet", "coOwnerCity", "coOwnerState", "coOwnerZip"] as const)("requires enabled %s", key => {
    const d = joint(); d[key] = " ";
    expect(validateTLDraft(d).some(e => /Co-owner/.test(e))).toBe(true);
  });
  it("requires valid co-owner email without forbidding a shared legal name", () => {
    const d = joint(); d.coOwnerEmail = "bad"; d.coOwnerName = " taylor   EXAMPLE ";
    expect(validateTLDraft(d)).toContain("A valid co-owner email is required.");
    d.coOwnerEmail = "casey@example.test";
    expect(validateTLDraft(d)).toEqual([]);
  });
  it("honors explicit false and retains all cached co-owner details", () => {
    const d = joint(); d.hasCoOwner = false;
    const before = structuredClone(d);
    expect(hasTLCoOwner(d)).toBe(false);
    expect(syncTLOwnerRecipients(workspace(d)).tl).toEqual(before);
  });
  it("rejects unknown fields and malformed flag types", () => {
    expect(tlDraftSchema.safeParse({ ...joint(), hasCoOwner: "yes" }).success).toBe(false);
    expect(tlDraftSchema.safeParse({ ...joint(), unexpectedOwner: "x" }).success).toBe(false);
  });
});

describe("owner carry-over and exact signing ownership", () => {
  it("carries both owners, leaves routing and custom signers/copies intact", () => {
    const d = workspace(); d.routing = "mixed";
    d.recipients = [{ id: "lawyer", name: "Alex Attorney", email: "alex@example.test", role: "signer", order: 3, authentication: "email" }];
    const next = syncTLOwnerRecipients(d);
    expect(next.recipients.map(r => r.id)).toEqual(["lawyer", "claimant", "co-owner"]);
    expect(next.recipients[2]).toMatchObject({ role: "signer", name: "Casey Example", email: "casey@example.test", order: 2 });
    expect(next.routing).toBe("mixed");
    expect(syncTLOwnerRecipients(next)).toEqual(next);
    expect(d.recipients).toHaveLength(1);
  });
  it("reuses an exact existing CC identity and promotes it to signer", () => {
    const d = workspace(); d.recipients = [{ id: "existing", name: "casey example", email: "CASEY@example.test", role: "cc", order: 9, authentication: "email" }];
    const next = syncTLOwnerRecipients(d);
    expect(next.recipients).toHaveLength(2);
    expect(next.recipients[0]).toMatchObject({ id: "existing", role: "signer", order: 9 });
  });
  it("assigns all16fields to exact owners rather than arbitrary first signer", () => {
    const d = workspace(); d.recipients = [{ id: "lawyer", name: "Alex Attorney", email: "alex@example.test", role: "signer", order: 3, authentication: "email" }];
    const next = addSuggestedTLOwnerFields(d, suggestions());
    expect(next.fields).toHaveLength(16);
    expect(next.fields.every(f => f.recipientId === (/co-owner/.test(f.label) ? "co-owner" : "claimant"))).toBe(true);
    expect(addSuggestedTLOwnerFields(next, suggestions())).toEqual(next);
    expect(validateTLCoOwnerSigning(next, suggestions(), 7)).toEqual([]);
  });
  it("repairs a formerly misassigned suggested field without duplicates", () => {
    const d = complete(); d.fields[0].recipientId = "co-owner";
    const next = addSuggestedTLOwnerFields(d, suggestions());
    expect(next.fields).toHaveLength(16);
    expect(next.fields.find(f => f.id === d.fields[0].id)?.recipientId).toBe("claimant");
  });
  it("removes a disabled managed co-owner and their fields but retains cached info", () => {
    const d = complete(); d.tl!.hasCoOwner = false;
    const next = syncTLOwnerRecipients(d);
    expect(next.recipients.map(r => r.id)).toEqual(["claimant"]);
    expect(next.fields).toHaveLength(8);
    expect(next.tl!.coOwnerName).toBe("Casey Example");
    expect(validateTLCoOwnerSigning(next, [], 7)).toEqual([]);
  });
  it.each([1, 2, 3])("cannot omit the co-owner signature on page %s", page => {
    const d = complete(); d.fields = d.fields.filter(f => !(f.recipientId === "co-owner" && f.page === page && f.type === "signature"));
    expect(validateTLCoOwnerSigning(d, suggestions(), 7).some(e => /Co-owner needs a required signature/.test(e))).toBe(true);
  });
  it.each(["cc", "wrong-email", "same-recipient", "optional", "wrong-owner", "wrong-place", "wrong-page", "missing-name", "missing-date", "duplicate-identity"])("blocks %s bypass", mode => {
    const d = complete();
    if (mode === "cc") d.recipients[1].role = "cc";
    if (mode === "wrong-email") d.recipients[1].email = "other@example.test";
    if (mode === "same-recipient") d.fields.forEach(f => f.recipientId = "claimant");
    if (mode === "optional") d.fields.find(f => f.recipientId === "co-owner" && f.type === "signature")!.required = false;
    if (mode === "wrong-owner") d.fields.find(f => f.recipientId === "co-owner" && f.type === "signature")!.recipientId = "claimant";
    if (mode === "wrong-place") d.fields.find(f => f.recipientId === "co-owner" && f.type === "signature")!.x += 3;
    if (mode === "wrong-page") d.fields.find(f => f.recipientId === "co-owner" && f.type === "signature")!.page = 7;
    if (mode === "missing-name") d.fields = d.fields.filter(f => !(f.recipientId === "claimant" && f.type === "name"));
    if (mode === "missing-date") d.fields = d.fields.filter(f => !(f.recipientId === "co-owner" && f.page === 3 && f.type === "date"));
    if (mode === "duplicate-identity") d.recipients.push({ ...d.recipients[1], id: "duplicate" });
    expect(validateTLCoOwnerSigning(d, suggestions(), 7).length).toBeGreaterThan(0);
  });
  it("requires a new preview when an older manifest lacks settlement co-owner fields", () => {
    const d = complete();
    const old = suggestions().filter(s => !(/co-owner/.test(s.label) && s.page === 1));
    expect(validateTLCoOwnerSigning(d, old, 7)).toContain("Generate a fresh co-owner packet with separate owner fields on all three documents.");
  });
  it("requires manually placed POA signature/date fields for both owners in uploaded mode", () => {
    const d = complete(); d.tl!.claimState = "VA"; d.tl!.poaMode = "uploaded";
    const known = suggestions().filter(s => s.page !== 3);
    expect(validateTLCoOwnerSigning(d, known, 7)).toEqual([]);
    d.fields = d.fields.filter(f => !(f.page === 3 && f.recipientId === "co-owner"));
    expect(validateTLCoOwnerSigning(d, known, 7).filter(e => /approved state form/.test(e))).toHaveLength(2);
  });
  it("allows a shared mailbox only as separate named signing recipients", () => {
    const d = workspace(); d.tl!.coOwnerEmail = d.tl!.claimantEmail;
    const next = addSuggestedTLOwnerFields(d, suggestions());
    expect(next.recipients).toHaveLength(2);
    expect(validateTLCoOwnerSigning(next, suggestions(), 7)).toEqual([]);
  });
  it("leaves standalone and solo workflows untouched", () => {
    const d = workspace(); d.tl = null;
    expect(syncTLOwnerRecipients(d)).toBe(d);
    expect(addSuggestedTLOwnerFields(d, suggestions())).toBe(d);
    expect(validateTLCoOwnerSigning(d, [], 1)).toEqual([]);
  });
});

describe("explicit POA choice and historical compatibility", () => {
  it.each(["MD", "NJ", "VA", "New York", "CA"])("new %s drafts keep the Maryland default", claimState => {
    const d = { ...initialTLDraft(), claimState };
    expect(d.poaMode).toBe("maryland");
    expect(resolveTLPoaMode(tlDraftSchema.parse(d))).toBe("maryland");
  });
  it.each(["maryland", "uploaded"] as const)("round-trips explicit %s choice without affecting any other data", poaMode => {
    const d = workspace({ ...joint(), claimState: "NJ", poaMode });
    expect(workspaceDraftSchema.parse(JSON.parse(JSON.stringify(d)))).toEqual(d);
    const changed = { ...d.tl!, claimState: "MD" };
    expect(resolveTLPoaMode(changed)).toBe(poaMode);
    expect(changed).toEqual({ ...d.tl!, claimState: "MD" });
  });
  it.each([["MD", "maryland"], ["Maryland", "maryland"], ["NJ", "uploaded"], ["VA", "uploaded"]] as const)("preserves legacy %s snapshots without injecting a %s choice", (claimState, expected) => {
    const d = joint(); d.claimState = claimState; delete d.poaMode;
    const manifest = workspace(d), json = JSON.stringify(manifest);
    const parsed = workspaceDraftSchema.parse(JSON.parse(json));
    expect(parsed).toEqual(manifest);
    expect(Object.hasOwn(parsed.tl!, "poaMode")).toBe(false);
    expect(resolveTLPoaMode(parsed.tl!)).toBe(expected);
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(JSON.parse(json));
  });
  it("rejects invalid explicit choices", () => {
    expect(tlDraftSchema.safeParse({ ...joint(), poaMode: "claim-state" }).success).toBe(false);
    expect(tlDraftSchema.safeParse({ ...joint(), poaMode: null }).success).toBe(false);
  });
  it.each(["MD", "NJ", "VA"])("requires Maryland suggested POA lines for both owners in %s when Maryland is selected", claimState => {
    const d = complete(); d.tl!.claimState = claimState;
    expect(validateTLCoOwnerSigning(d, suggestions(), 7)).toEqual([]);
    expect(validateTLCoOwnerSigning(d, suggestions().filter(s => s.page !== 3), 7)).toContain("Generate a fresh co-owner packet with separate owner fields on all three documents.");
    d.fields.find(f => f.page === 3 && f.recipientId === "co-owner" && f.type === "signature")!.x += 5;
    expect(validateTLCoOwnerSigning(d, suggestions(), 7)).toContain("Co-owner needs a required signature field on the Power of attorney at its suggested signing line.");
  });
  it.each(["MD", "NJ"])("requires manual fields for both owners in uploaded mode even on a %s claim", claimState => {
    const d = complete(); d.tl!.claimState = claimState; d.tl!.poaMode = "uploaded";
    const known = suggestions().filter(s => s.page !== 3);
    d.fields.filter(f => f.page === 3).forEach(f => f.x += 5);
    expect(validateTLCoOwnerSigning(d, known, 7)).toEqual([]);
    d.fields = d.fields.filter(f => !(f.page === 3 && f.type === "date"));
    expect(validateTLCoOwnerSigning(d, known, 7).filter(e => /approved state form/.test(e))).toHaveLength(2);
  });
  it.each(["MD", "VA"])("retains legacy co-owner signing behavior for %s", claimState => {
    const d = complete(); d.tl!.claimState = claimState; delete d.tl!.poaMode;
    const known = suggestions().filter(s => s.page !== 3);
    expect(validateTLCoOwnerSigning(d, known, 7).length > 0).toBe(claimState === "MD");
    expect(d.tl!.poaMode).toBeUndefined();
  });
});

describe("owner identity correction compatibility", () => {
  it("updates reused custom owner IDs in place and retains fields and stages", () => {
    const d = workspace();
    d.recipients = [
      { id: "custom-taylor", name: d.tl!.claimantName, email: d.tl!.claimantEmail, role: "signer", order: 4, authentication: "email" },
      { id: "custom-casey", name: d.tl!.coOwnerName, email: d.tl!.coOwnerEmail!, role: "signer", order: 8, authentication: "email" },
    ];
    const first = addSuggestedTLOwnerFields(d, suggestions());
    const before = structuredClone(first.fields);
    first.tl!.claimantName = "Taylor Corrected"; first.tl!.claimantEmail = "corrected-taylor@example.test";
    first.tl!.coOwnerName = "Casey Corrected"; first.tl!.coOwnerEmail = "corrected-casey@example.test";
    const next = syncTLOwnerRecipients(first);
    expect(next.recipients.map(r => r.id)).toEqual(["custom-taylor", "custom-casey"]);
    expect(next.recipients.map(r => r.order)).toEqual([4, 8]);
    expect(next.recipients.map(r => r.email)).toEqual(["corrected-taylor@example.test", "corrected-casey@example.test"]);
    expect(next.fields).toEqual(before);
    expect(validateTLCoOwnerSigning(next, suggestions(), 7)).toEqual([]);
    expect(workspaceDraftSchema.parse(next)).toEqual(next);
    next.tl!.hasCoOwner = false;
    const solo = syncTLOwnerRecipients(next);
    expect(solo.recipients.map(r => r.id)).toEqual(["custom-taylor"]);
    expect(solo.fields.every(f => f.recipientId === "custom-taylor")).toBe(true);
  });
  it("preserves legacy solo suggestions when email exists only in the recipient panel", () => {
    const d = workspace(); d.tl!.hasCoOwner = false; d.tl!.claimantEmail = "";
    d.recipients = [{ id: "legacy-owner", name: "Taylor Example", email: "taylor@example.test", role: "signer", order: 1, authentication: "email" }];
    const next = addSuggestedTLOwnerFields(d, suggestions());
    expect(next.fields).toHaveLength(8);
    expect(next.fields.every(f => f.recipientId === "legacy-owner")).toBe(true);
    expect(next.tl!.claimantEmail).toBe("");
  });
  it("never falls back to an arbitrary first signer for a legacy solo owner", () => {
    const d = workspace(); d.tl!.hasCoOwner = false; d.tl!.claimantEmail = "";
    d.recipients = [{ id: "lawyer", name: "Alex Attorney", email: "alex@example.test", role: "signer", order: 1, authentication: "email" }];
    expect(addSuggestedTLOwnerFields(d, suggestions()).fields).toHaveLength(0);
  });
  it("supports the same legal name for separate owners with distinct emails", () => {
    const d = workspace(); d.tl!.coOwnerName = d.tl!.claimantName;
    const next = addSuggestedTLOwnerFields(d, suggestions());
    expect(next.recipients.map(r => r.id)).toEqual(["claimant", "co-owner"]);
    expect(next.fields).toHaveLength(16);
    expect(validateTLCoOwnerSigning(next, suggestions(), 7)).toEqual([]);
  });
});

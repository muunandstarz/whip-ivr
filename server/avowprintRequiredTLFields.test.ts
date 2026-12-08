import { describe, expect, it } from "vitest";
import { addSuggestedTLOwnerFields, emptyAttachments, initialTLDraft, validateTLRequiredSigning, workspaceDraftSchema, type AvowDraft, type AvowField } from "../shared/avowprint";

type Suggestion = Omit<AvowField, "id" | "recipientId">;
const suggestions: Suggestion[] = [1, 2, 3].flatMap(page => (page < 3 ? ["signature", "date", "name"] as const : ["signature", "date"] as const).map((type, i) => ({ type, page, x: 10 + i * 20, y: 55, width: 18, height: 3, required: true, label: `Document ${page} — owner ${type}` })));
function workspace(): AvowDraft {
  return { tl: { ...initialTLDraft("2026-12-08"), claimantName: "Taylor Example", claimantEmail: "taylor@example.test", state: "MD" }, recipients: [], fields: [], routing: "sequential", attachments: emptyAttachments() };
}
const full = () => addSuggestedTLOwnerFields(workspace(), suggestions);

describe("required Total Loss owner field checkpoint", () => {
  it("accepts all eight required solo-owner lines without changing the draft", () => {
    const d = full(), before = JSON.stringify(d);
    expect(d.fields).toHaveLength(8);
    expect(validateTLRequiredSigning(d, suggestions, 7)).toEqual([]);
    expect(JSON.stringify(d)).toBe(before);
  });
  it.each(suggestions.map(s => [s.page, s.type] as const))("blocks omitted page %s %s even with another signature present", (page, type) => {
    const d = full(); d.fields = d.fields.filter(f => !(f.page === page && f.type === type));
    expect(validateTLRequiredSigning(d, suggestions, 7).join(" ")).toContain(type === "name" ? "printed name" : type);
  });
  it.each(["optional", "other-recipient", "wrong-geometry", "wrong-page", "cc", "ambiguous-owner"])("blocks %s owner-field bypass", mode => {
    const d = full(), f = d.fields[0];
    if (mode === "optional") f.required = false;
    if (mode === "other-recipient") f.recipientId = "other";
    if (mode === "wrong-geometry") f.x += 1;
    if (mode === "wrong-page") f.page = 6;
    if (mode === "cc") d.recipients[0].role = "cc";
    if (mode === "ambiguous-owner") d.recipients.push({ ...d.recipients[0], id: "duplicate" });
    expect(validateTLRequiredSigning(d, suggestions, 7).length).toBeGreaterThan(0);
  });
  it("requires a fresh manifest when required owner suggestions are absent", () => {
    expect(validateTLRequiredSigning(full(), [], 7).join(" ")).toContain("Generate a fresh Total Loss packet");
  });
  it("allows manually placed required signature and date on an uploaded POA, never another page", () => {
    const d = full(); d.tl!.poaMode = "uploaded";
    d.fields.filter(f => f.page === 3).forEach(f => { f.x += 10; });
    const partial = suggestions.filter(s => s.page !== 3);
    expect(validateTLRequiredSigning(d, partial, 7)).toEqual([]);
    d.fields.find(f => f.page === 3 && f.type === "date")!.page = 4;
    expect(validateTLRequiredSigning(d, partial, 7).join(" ")).toContain("approved state form");
  });
  it("accepts the established solo-recipient email fallback in legacy drafts without rewriting them", () => {
    const d = full(); d.tl!.claimantEmail = ""; const before = JSON.stringify(d);
    expect(validateTLRequiredSigning(d, suggestions, 7)).toEqual([]);
    expect(workspaceDraftSchema.parse(d)).toEqual(d);
    expect(JSON.stringify(d)).toBe(before);
  });
  it("does not impose Total Loss lines on standalone signing", () => {
    const d = full(); d.tl = null; d.fields = [];
    expect(validateTLRequiredSigning(d, [], 1)).toEqual([]);
  });
});

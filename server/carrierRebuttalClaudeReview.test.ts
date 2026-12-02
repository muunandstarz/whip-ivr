import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ require: vi.fn(), invoke: vi.fn(), pdf: vi.fn(), section: vi.fn(), write: vi.fn(), mail: vi.fn() }));
vi.mock("./claimsAdviceClaude", () => ({ CLAIMS_ADVICE_CLAUDE_MODEL: "claude-sonnet-4-6", requireClaimsAdviceClaude: m.require, invokeClaimsAdviceClaude: m.invoke, claimsAdviceProvenance: vi.fn() }));
vi.mock("./carrierRebuttalAnalysis", () => ({ extractCarrierPdfText: m.pdf }));
vi.mock("./carrierRebuttalOemSources", async importOriginal => ({ ...await importOriginal<typeof import("./carrierRebuttalOemSources")>(), retrieveCarrierOemSection: m.section }));
vi.mock("./db", () => ({ createCarrierRebuttalAiReview: m.write, listCarrierRebuttalClaimSources: m.mail, getCarrierRebuttalClaimSourceMaterial: m.mail }));
import { docgenRouter } from "./routers/docgen";
const url = "https://service.tesla.com/docs/BodyRepair/Body_Repair_Procedures/Model_3_2024/HTML/en-us/GUID-AA.html";
function input() { return { claimNumber: "FICTIONAL-001", vehicleYear: 2024, vehicleMake: "Tesla", vehicleModel: "Model 3", vin: "5YJ3E1EA0RF000001", carrier: "Fictional Carrier", adjuster: "Example", dateOfLoss: "2026-11-10", selectedSourceKeys: ["tesla-m3-2024-plus-collision-index"], selectedClaimSourceIds: [], ourEstimateTotal: 1000, carrierEstimateTotal: 750, existingNarrative: "Handler notes preserved", disputedLines: [{ id: "test-line-1", item: "Synthetic inspection", carrierReason: "No support", ours: 250, theirs: 0, ourLine: "12", carrierLine: "9", sourceKey: "tesla-m3-2024-plus-collision-index", sectionUrl: url, exhibitLetter: "A", exhibitMarkedPage: "1", basis: "Fictional marked collision report", evidenceConfirmed: true as const }], exhibits: [{ letter: "A", title: "Synthetic report", source: "Local test", markedPage: "1", revisionDate: "2026-11-15" }], localDocuments: [{ kind: "ourEstimate" as const, fileName: "estimate.pdf", pdfBase64: Buffer.from("%PDF- synthetic estimate").toString("base64") }, { kind: "carrierResponse" as const, fileName: "carrier.pdf", pdfBase64: Buffer.from("%PDF- synthetic carrier").toString("base64") }] }; }
const output = { factGaps: [], citationApplicabilityWarnings: [], neutralDisputeRows: [{ lineId: "test-line-1", wording: "Compare the existing marked exhibit to the exact inspection condition." }], draftNarrative: "Advisory fictional review only", handlerVerificationRequired: false };
function caller() { return docgenRouter.createCaller({ user: { id: 1, name: "Synthetic User", role: "user", handlerProfileId: 1 }, req: {}, res: {} } as any); }
describe("Carrier Claude review request-only contract", () => {
  beforeEach(() => {
    Object.values(m).forEach(mock => mock.mockReset());
    m.require.mockResolvedValue("claude-sonnet-4-6");
    m.pdf.mockResolvedValue("ACTUAL SYNTHETIC LOCAL PDF TEXT: inspection line 12, carrier allowance 0 and reason no support");
    m.section.mockResolvedValue({ sourceKey: "tesla-m3-2024-plus-collision-index", sourceUrl: url, title: "Synthetic exact inspection section", sectionTitles: ["Conditions"], retrievedAt: "2026-12-02T04:00:00Z", revisionDisplay: "Not independently stated", text: "ACTUAL SYNTHETIC OEM SECTION TEXT. Inspect only when recorded collision conditions apply.", status: "retrieved", warning: "Verify diagrams/build", truncated: false });
    m.invoke.mockResolvedValue({ result: { choices: [{ message: { content: JSON.stringify(output) } }] }, modelId: "claude-sonnet-4-6" });
  });
  it("sends actual PDF/OEM text, reasons, totals and exhibits; returns source basis without any DB/mail call", async () => {
    const r = await caller().reviewCarrierRebuttalWithClaude(input());
    expect(r.status).toBe("claude_completed"); expect(r.retained).toBe(false); expect(r.reviewId).toBe(0);
    expect(r.sourceBasis[0].sourceUrl).toBe(url);
    const context = JSON.stringify(m.invoke.mock.calls[0][0]);
    for (const value of ["ACTUAL SYNTHETIC LOCAL PDF TEXT", "ACTUAL SYNTHETIC OEM SECTION TEXT", "No support", "ourEstimateTotal", "Synthetic report", url]) expect(context).toContain(value);
    expect(r.output.handlerVerificationRequired).toBe(true); expect(m.write).not.toHaveBeenCalled(); expect(m.mail).not.toHaveBeenCalled();
  });
  it("fails closed without successful saved review when Claude or official source is unavailable", async () => {
    m.require.mockRejectedValue(new Error("Claude catalog unsupported"));
    const r = await caller().reviewCarrierRebuttalWithClaude(input());
    expect(r.status).toBe("claude_unavailable"); expect(r.output.draftNarrative).toBe(""); expect(m.invoke).not.toHaveBeenCalled(); expect(m.write).not.toHaveBeenCalled();
    m.require.mockReset().mockResolvedValue("claude-sonnet-4-6");
    m.section.mockResolvedValue({ sourceUrl: url, title: "", status: "unavailable", text: "", retrievedAt: "2026-12-02T04:00:00Z", warning: "403" });
    const sourceFailure = await caller().reviewCarrierRebuttalWithClaude(input());
    expect(sourceFailure.status).toBe("manual_review_required"); expect(m.invoke).not.toHaveBeenCalled();
    m.require.mockReset();
  });
  it("rejects stale mail source IDs and unreconciled amounts before provider calls", async () => {
    await expect(caller().reviewCarrierRebuttalWithClaude({ ...input(), selectedClaimSourceIds: ["mail:1:body"] })).rejects.toThrow();
    await expect(caller().reviewCarrierRebuttalWithClaude({ ...input(), ourEstimateTotal: 1001 })).rejects.toThrow("reconcile");
    expect(m.invoke).not.toHaveBeenCalled(); expect(m.mail).not.toHaveBeenCalled(); expect(m.write).not.toHaveBeenCalled();
  });
  it("returns no mail sources and refuses selected mail material", async () => {
    expect(await caller().carrierRebuttalClaimSources({ claimNumber: "FICTIONAL" })).toEqual([]);
    await expect(caller().analyzeCarrierRebuttalClaimSource({ claimNumber: "FICTIONAL", sourceId: "mail:1:body", kind: "carrierResponse" })).rejects.toThrow("disabled");
    expect(m.mail).not.toHaveBeenCalled(); expect(m.invoke).not.toHaveBeenCalled();
  });
  it("malformed Claude output remains empty advisory failure without writes", async () => {
    m.invoke.mockResolvedValue({ result: { choices: [{ message: { content: "not JSON" } }] } });
    const r = await caller().reviewCarrierRebuttalWithClaude(input());
    expect(r.status).toBe("claude_malformed"); expect(r.output.draftNarrative).toBe(""); expect(m.write).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("./claimsAdviceClaude", () => ({ invokeClaimsAdviceClaude: mocks.invoke }));
import { analyzeCarrierRebuttalUpload, analyzeCarrierRebuttalClaimTextMaterial, extractCarrierPdfText } from "./carrierRebuttalAnalysis";
import { carrierOemCatalog, extractCarrierOemHtml, retrieveCarrierOemSection, validateCarrierOemUrl } from "./carrierRebuttalOemSources";
const vehicle = { vehicleYear: 2024, vehicleMake: "Tesla", vehicleModel: "Model 3" };
const key = "tesla-m3-2024-plus-collision-index";
const base = "https://service.tesla.com/docs/BodyRepair/Body_Repair_Procedures/Model_3_2024/HTML/en-us/";
const html = '<main><article><h1>Synthetic Component Inspection</h1><nav>Irrelevant sidebar</nav><h2>Inspection conditions</h2><p>For this fictional test inspect the recorded component only when its documented collision condition is met. This synthetic text is not an OEM quotation.</p></article></main>';
async function pdf(text: string) { const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica); d.addPage().drawText(text, { font: f, size: 12 }); return Buffer.from(await d.save()); }
describe("Carrier Rebuttal actual source context", () => {
  beforeEach(() => mocks.invoke.mockReset());
  it("matches fleet manual families and rejects unsupported models", () => {
    expect(carrierOemCatalog(vehicle).applicableSources.map(s => s.sourceKey)).toEqual([key]);
    expect(carrierOemCatalog({ ...vehicle, vehicleModel: "Model S" }).applicableSources).toEqual([]);
    expect(carrierOemCatalog({ vehicleYear: 2026, vehicleMake: "Tesla", vehicleModel: "Model Y" }).applicableSources[0].sourceKey).toBe("tesla-my-2025-plus-collision-index");
  });
  it("rejects SSRF, auth, redirect targets, index and wrong model/year URLs before fetch", () => {
    for (const url of ["http://127.0.0.1/GUID-AA.html", "https://service.tesla.com.evil.test/GUID-AA.html", `${base}index.html`, `${base}GUID-AA.html?q=1`, `${base.replace("Model_3_2024", "Model_Y_2025")}GUID-AA.html`, "https://user:pass@service.tesla.com" + new URL(base).pathname + "GUID-AA.html", "https://www.tesla.com/ownersmanual/model3/en_us/GUID-AA.html"]) expect(() => validateCarrierOemUrl(vehicle, key, url)).toThrow();
    expect(validateCarrierOemUrl(vehicle, key, `${base}GUID-AA.html#section`)).toBe(`${base}GUID-AA.html`);
  });
  it("extracts actual bounded main content and exact section titles, never sidebar/scripts", () => {
    const value = extractCarrierOemHtml(html);
    expect(value.title).toBe("Synthetic Component Inspection");
    expect(value.sectionTitles).toEqual(["Inspection conditions"]);
    expect(value.text).toContain("documented collision condition");
    expect(value.text).not.toContain("Irrelevant sidebar");
    expect(() => extractCarrierOemHtml('<html><h1>Login required</h1></html>')).toThrow();
  });
  it("retrieves only a bounded section and uses memory cache with provenance", async () => {
    const fetcher = vi.fn(async () => new Response(html, { headers: { "content-type": "text/html" } }));
    const url = `${base}GUID-ABC1.html`;
    const result = await retrieveCarrierOemSection(vehicle, key, url, fetcher);
    expect(result.status).toBe("retrieved"); expect(result.text).toContain("fictional test");
    expect(result.retrievedAt).toMatch(/^20/); expect(result.revisionDisplay).toContain("not independently stated");
    expect(fetcher.mock.calls[0][1]).toMatchObject({ redirect: "error" });
    await retrieveCarrierOemSection(vehicle, key, url, fetcher); expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("reports unavailable and oversized content honestly without fake OEM text", async () => {
    const denied = await retrieveCarrierOemSection(vehicle, key, `${base}GUID-ABC2.html`, vi.fn(async () => new Response("Login", { status: 403 })));
    expect(denied.status).toBe("unavailable"); expect(denied.text).toBe(""); expect(denied.warning).toContain("403");
    const oversized = await retrieveCarrierOemSection(vehicle, key, `${base}GUID-ABC3.html`, vi.fn(async () => new Response(html, { headers: { "content-type": "text/html", "content-length": "1000001" } })));
    expect(oversized.status).toBe("unavailable"); expect(oversized.text).toBe("");
  });
  it("passes actual local PDF text to Claude and clears source bytes", async () => {
    const text = "FICTIONAL estimate LINE 12 Component inspection amount 250.00";
    const bytes = await pdf(text);
    expect(await extractCarrierPdfText(bytes)).toContain("FICTIONAL estimate");
    mocks.invoke.mockResolvedValue({ result: { choices: [{ message: { content: JSON.stringify({ vehicle: "2024 Tesla Model 3", repairTotal: "250", lineItems: [{ description: "Component inspection", amount: "250", estimateLine: "12" }] }) } }] } });
    const result = await analyzeCarrierRebuttalUpload({ bytes, kind: "ourEstimate", fileName: "synthetic.pdf", mimeType: "application/pdf" });
    expect(result.estimate?.repairTotal).toBe("250.00");
    expect(JSON.stringify(mocks.invoke.mock.calls[0][0])).toContain(text);
    expect(JSON.stringify(mocks.invoke.mock.calls[0][0])).not.toContain("image_url");
    expect(bytes.every(b => b === 0)).toBe(true);
  });
  it("never ingests screenshots or mail text, and fails closed on Claude failure", async () => {
    const image = Buffer.from("synthetic image");
    expect((await analyzeCarrierRebuttalUpload({ bytes: image, kind: "supportingEvidence", fileName: "screen.png", mimeType: "image/png" })).warning).toContain("Screenshots");
    expect(mocks.invoke).not.toHaveBeenCalled(); expect(image.every(b => b === 0)).toBe(true);
    expect((await analyzeCarrierRebuttalClaimTextMaterial({ text: "DO NOT INGEST MAIL", kind: "carrierResponse" })).warning).toContain("disabled"); expect(mocks.invoke).not.toHaveBeenCalled();
    const bytes = await pdf("FICTIONAL carrier response");
    mocks.invoke.mockImplementation(() => { throw new Error("Claude advice is unavailable; no substitute model"); });
    const result = await analyzeCarrierRebuttalUpload({ bytes, kind: "carrierResponse", fileName: "carrier.pdf", mimeType: "application/pdf" });
    mocks.invoke.mockReset();
    expect(result.carrier).toBeUndefined(); expect(result.warning).toContain("Claude advice is unavailable"); expect(bytes.every(b => b === 0)).toBe(true);
  });
});

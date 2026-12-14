import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { calculateTL, initialTLDraft, tlMoney, type TLDraft } from "../shared/avowprint";
import { buildTLContent } from "../shared/tlSettlementContent";

// Fabricated stationery/POA only; never loads customer/source images or approved PDFs.
const assets = vi.hoisted(() => Object.fromEntries(["stationery", "marylandPoa", "regularFont", "boldFont"].map(id => [id, { key: `synthetic-money/${id}`, sha256: "", size: 0 }])) as Record<"stationery" | "marylandPoa" | "regularFont" | "boldFont", { key: string; sha256: string; size: number }>);
vi.mock("./tlSettlementAssets", () => ({ tlSettlementAssets: assets }));
vi.mock("./storage", () => ({ storageGetSignedUrl: vi.fn(async (key: string) => `https://synthetic-money.test/${key}`) }));
import { renderTotalLossPacket } from "./tlSettlementPdf";

const temp = mkdtempSync(join(tmpdir(), "tl-money-render-"));
const sources = new Map<string, Uint8Array>();
let sequence = 0;
// This source/order/geometry fixture represents a saved packet before title-return opt-in.
function draft(variant: TLDraft["variant"], joint: boolean): TLDraft {
  return { ...initialTLDraft("2026-12-08"), titleReturnInstructions: undefined, variant, claimantName: "Taylor Example", claimantEmail: "taylor@example.test", street: "100 Example Street", city: "Newark", state: "NJ", zip: "07102", claimState: "NJ", salutation: "Taylor", claimNumber: "SYNTHETIC-MONEY-RENDER", dateOfLoss: "2026-11-12", vehicle: "2019 Honda Civic", vin: "1HGCV1F14KA123456", adjustedValue: "10000.00", taxRate: "6.625", dmvFee: "35.00", salvage: "100.00", operatorName: "Jordan Sample", vehicleMake: "Honda", modelYear: "2019", titleNumber: "SYNTHETIC-TITLE", mileage: "123456", storageFacility: "Synthetic Yard", hasCoOwner: joint, coOwnerName: "Casey Example", coOwnerEmail: "casey@example.test", coOwnerStreet: "200 Example Road", coOwnerCity: "Richmond", coOwnerState: "VA", coOwnerZip: "23219", unavailable: { ccc: "Synthetic unavailable", license: "Synthetic unavailable", registration: "Synthetic unavailable", title: "Synthetic unavailable" }, settlementAdjustments: [
    { id: "towing", label: "Towing reimbursement", type: "addition", amount: "125.37" },
    { id: "offset", label: "Agreed separate deduction", type: "deduction", amount: "20.12" },
  ] };
}
async function fixtures() {
  const stationery = await PDFDocument.create();
  stationery.addPage([612, 792]).drawText("SYNTHETIC STATIONERY", { x: 54, y: 740, size: 10 });
  const poa = await PDFDocument.create(), page = poa.addPage([612, 792]), form = poa.getForm(), font = await poa.embedFont(StandardFonts.Helvetica);
  page.drawText("SYNTHETIC MARYLAND POA FIXTURE VR-470 (12-25)", { x: 20, y: 775, size: 8 });
  const fixed = { "Legal First Name": "Whip Inc - Samantha Stone", "Business Name": "Whip Inc.", Representative: "Samantha Stone", Capacity: "Title Clerk", "Power of Attorney Street Address": "14670 Southlawn Lane", "Power of Attorney City": "Rockville", "Power of Attorney State": "MD", "Power of Attorney Zip Code": "20850" };
  const variable = ["Owner's First Name", "Owner's Street Address", "Owner's City", "Owner's State", "Owner's Zip Code", "Co-Owner's First Name", "co-Owner's Street Address", "Co-Owner's City", "Co-Owner's State", "Co-Owner's Zip Code", "Vehicle Make", "Model Year", "Vehicle Identification Number", "Title Number", "Vehicle Mileage"];
  const blank = ["Owner's Signature", "Owner's Signature Date", "Co-Owner's Signature", "co-Owner's Signature Date", "Representative Signature", "Capcaity 2", "Owner's Signature Date 5"];
  for (const [i, name] of [...Object.keys(fixed), ...variable, ...blank].entries()) {
    const field = form.createTextField(name); field.setText(fixed[name as keyof typeof fixed] ?? "");
    field.addToPage(page, { x: 20, y: 740 - i * 20, width: 320, height: 17, font });
  }
  for (const [i, name] of ["Titling Check Box", "Mileage in Excess of Mechanical Limits Check Box", "Odometer Discrepancy Check Box"].entries()) {
    const field = form.createCheckBox(name); field.addToPage(page, { x: 400, y: 700 - i * 25, width: 15, height: 15 }); if (!i) field.check();
  }
  return { stationery: await stationery.save(), marylandPoa: await poa.save(), regularFont: readFileSync("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"), boldFont: readFileSync("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf") };
}
beforeAll(async () => {
  const data = await fixtures();
  for (const id of Object.keys(assets) as (keyof typeof assets)[]) {
    sources.set(assets[id].key, data[id]); assets[id].size = data[id].byteLength; assets[id].sha256 = createHash("sha256").update(data[id]).digest("hex");
  }
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.origin !== "https://synthetic-money.test" || !sources.has(url.pathname.slice(1))) throw new Error("Unexpected network access in synthetic money render tests");
    return new Response(Buffer.from(sources.get(url.pathname.slice(1))!));
  }));
});
afterAll(() => { vi.unstubAllGlobals(); rmSync(temp, { recursive: true, force: true }); });
const compact = (value: string) => value.replace(/\s+/g, " ").trim();
describe("actual two-row monetary packet rendering", () => {
  it.each([["1", false], ["2", false], ["3", false], ["4", false], ["1", true], ["2", true], ["3", true], ["4", true]] as const)("renders addition+deduction variant %s co-owner=%s without overlap or extra pages", async (variant, joint) => {
      const d = draft(variant, joint), content = buildTLContent(d), money = calculateTL(d);
      const result = await renderTotalLossPacket(d, {});
      const path = join(temp, `${++sequence}.pdf`); writeFileSync(path, result.bytes);
      const pages = execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" }).split("\f").filter(page => page.trim());
      expect(result.pages, `variant ${variant}`).toBe(variant === "1" ? 7 : 6); expect(pages).toHaveLength(variant === "1" ? 7 : 6);
      expect(compact(pages[0])).toContain("Towing reimbursement (post-tax)");
      expect(compact(pages[0])).toContain("+$125.37");
      expect(compact(pages[0])).toContain("Agreed separate deduction (post-tax)");
      expect(compact(pages[0])).toContain("−$20.12");
      expect(compact(pages[0])).toContain(compact(content.value));
      expect(compact(pages[0])).toContain(compact(content.acceptance));
      expect(compact(pages[1])).toContain(compact(content.release1));
      expect(pages[0]).toContain(tlMoney(money.total)); expect(pages[1]).toContain(tlMoney(money.total));
      if (variant === "1") expect(pages[2]).toContain("SYNTHETIC MARYLAND POA FIXTURE");
      else expect(pages.join(" ")).not.toMatch(/SYNTHETIC MARYLAND POA|VR-470|Power of Attorney/);
      for (const [i, label] of ["CCC valuation", "Driver’s license", "Registration", "Title"].entries()) expect(pages[i + (variant === "1" ? 3 : 2)]).toContain(label);
      const fields = result.suggestedFields.filter(field => field.page === 1);
      expect(fields).toHaveLength(joint ? 6 : 3);
      const bbox = execFileSync("pdftotext", ["-bbox", "-f", "1", "-l", "1", path, "-"], { encoding: "utf8" });
      for (const match of Array.from(bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g))) {
        const [x, y, right, bottom] = match.slice(1, 5).map(Number);
        expect(bottom, `${variant}: ${match[5]} below footer`).toBeLessThan(762);
        for (const f of fields) {
          const fx = f.x * 612 / 100, fy = f.y * 792 / 100, fr = fx + f.width * 612 / 100, fb = fy + f.height * 792 / 100;
          expect(x < fr - 0.001 && fx < right - 0.001 && y < fb - 0.001 && fy < bottom - 0.001, `${variant}: ${match[5]} overlaps ${f.label}`).toBe(false);
        }
      }
  });
  it("retains exact text coordinates and field geometry when optional rows are absent or empty", async () => {
    const d = draft("4", true); delete d.settlementAdjustments;
    const before = structuredClone(d);
    const absent = await renderTotalLossPacket(d, {}), empty = await renderTotalLossPacket({ ...d, settlementAdjustments: [] }, {});
    const coordinates = (bytes: Uint8Array) => {
      const path = join(temp, `${++sequence}.pdf`); writeFileSync(path, bytes);
      return execFileSync("pdftotext", ["-bbox", "-f", "1", "-l", "2", path, "-"], { encoding: "utf8" }).match(/<page\b[\s\S]*<\/page>/)?.[0];
    };
    expect(coordinates(empty.bytes)).toBe(coordinates(absent.bytes));
    expect(empty.suggestedFields).toEqual(absent.suggestedFields);
    expect(d).toEqual(before); expect(Object.hasOwn(d, "settlementAdjustments")).toBe(false);
  });
  it("rejects a four-row joint variant 4 packet that cannot fit, instead of shrinking or adding a page", async () => {
    const d = draft("4", true);
    d.settlementAdjustments = [...d.settlementAdjustments!, { id: "extra-one", label: "Separate reimbursement", type: "addition", amount: "1" }, { id: "extra-two", label: "Separate offset", type: "deduction", amount: "1" }];
    await expect(renderTotalLossPacket(d, {})).rejects.toThrow(/cannot fit on one Letter page at the approved font size.*Shorten.*no text was clipped, shrunk, or moved to an extra page/);
  });
});

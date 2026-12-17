import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import {
  buildStandardRelease, createStandardReleaseInput, DEFAULT_RELEASE_STATE_RULES,
  type ReleaseKind, type ReleaseStateCode, type StandardReleaseInput,
} from "../shared/standardRelease";
import { createStandardReleasePdf, generateStandardReleasePdf, type StandardReleaseFonts } from "../client/src/lib/standardReleasePdf";

const fontDir = resolve(import.meta.dirname, "../client/src/assets/fonts");
const fonts: StandardReleaseFonts = {
  regular: readFileSync(join(fontDir, "LiberationSans-Regular.ttf")).toString("base64"),
  bold: readFileSync(join(fontDir, "LiberationSans-Bold.ttf")).toString("base64"),
};
const temp = mkdtempSync(join(tmpdir(), "standard-release-pdf-"));
let sequence = 0;
const compact = (text: string) => text.replace(/\s+/g, " ").trim();
const execution = "IN WITNESS WHEREOF, Claimant has executed this Release on the date set forth below.";
const entities = "Whip Inc., Metrocars Leasing Corp., Assurant LLC, and Whip Claims Management";
const states: [ReleaseStateCode, string][] = [
  ["MD", "State of Maryland"], ["GA", "State of Georgia"], ["FL", "State of Florida"],
  ["IL", "State of Illinois"], ["VA", "Commonwealth of Virginia"], ["PA", "Commonwealth of Pennsylvania"],
  ["NJ", "State of New Jersey"], ["MA", "Commonwealth of Massachusetts"], ["TX", "State of Texas"],
];
function input(kind: ReleaseKind, patch: Partial<StandardReleaseInput> = {}): StandardReleaseInput {
  return { ...createStandardReleaseInput(kind), claimantName: "Alex Morgan", settlementAmount: "12345.67", dateOfLoss: "2026-10-21", state: "MD", operatorName: "Jordan Lee", ...patch };
}
function render(kind: ReleaseKind, patch: Partial<StandardReleaseInput> = {}) {
  const content = buildStandardRelease(input(kind, patch));
  const result = createStandardReleasePdf(content, fonts);
  const bytes = new Uint8Array(result.doc.output("arraybuffer"));
  const path = join(temp, `${++sequence}.pdf`);
  writeFileSync(path, bytes);
  const pages = execFileSync("pdftotext", ["-raw", path, "-"], { encoding: "utf8" }).split("\f").filter(p => p.trim());
  return { ...result, content, bytes, path, pages };
}
function bbox(path: string) {
  const xml = execFileSync("pdftotext", ["-bbox", path, "-"], { encoding: "utf8" });
  return Array.from(xml.matchAll(/<page\b[^>]*>([\s\S]*?)<\/page>/g), page =>
    Array.from(page[1].matchAll(/<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">([^<]*)<\/word>/g), word => ({
      xMin: Number(word[1]), yMin: Number(word[2]), xMax: Number(word[3]), yMax: Number(word[4]), text: word[5],
    })),
  );
}
async function inspect(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes);
  const streams = pdf.getPages().map(page => {
    const contents = page.node.Contents();
    const entries = contents instanceof PDFArray ? contents.asArray() : [contents];
    return entries.map(entry => {
      const raw = pdf.context.lookup(entry!);
      if (!(raw instanceof PDFRawStream)) throw new Error("Expected an actual PDF content stream");
      return Buffer.from(decodePDFRawStream(raw).decode()).toString("latin1");
    }).join("\n");
  });
  return { pdf, streams };
}
function signingText(entity = false, witness = false, attorney = false) {
  return `Claimant Signature: Date: ${entity ? "Printed Name and Title:" : "Printed Name:"}${witness ? " Witness Signature: Date: Printed Name:" : ""}${attorney ? " Attorney for Claimant Signature: Date: Printed Name:" : ""}`;
}
function assertText(result: ReturnType<typeof render>) {
  // Whole-output round trip, not keyword-only assertions. Independent whole-paragraph
  // source transcripts are also verified in standardReleaseContent.test.ts.
  expect(compact(result.pages.join(" "))).toBe(compact(`${result.content.title} ${result.content.paragraphs.join(" ")} ${signingText(result.content.entityClaimant, result.content.witness, result.content.attorney)}`));
  expect(compact(result.pages.join(" "))).toContain(entities);
  expect(compact(result.pages.join(" "))).toContain("$12,345.67");
  expect(compact(result.pages.join(" "))).toContain("October 21, 2026");
  expect(result.pages.join(" ")).not.toMatch(/[\[\]]|Klutch|Metro Cars|MetroCars|d\/b\/a|Claim Number|claims@|855-|watermark|Guardian|Notary|approved as to form|§ 5-401.1/);
  const claimantPage = result.pages.find(page => page.includes("Claimant Signature:") && page.includes(execution));
  expect(claimantPage).toBeDefined();
  expect(claimantPage).toContain(result.content.entityClaimant ? "Printed Name and Title:" : "Printed Name:");
  for (const page of result.pages.filter(page => !page.includes(execution))) expect(page.replace(/Attorney for\s+Claimant Signature:/g, "")).not.toMatch(/(?:^|\n)Claimant Signature:/);
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
afterAll(() => rmSync(temp, { recursive: true, force: true }));

describe("standard release actual PDFs — owner-approved example geometry", () => {
  it.each(["pd", "bi", "limited"] as const)("%s has exact text order, real embedded fonts, black 11/12 pt type and Letter geometry", async kind => {
    const result = render(kind);
    assertText(result);
    const expectedPages = kind === "limited" ? 2 : 1;
    const { pdf, streams } = await inspect(result.bytes);
    expect(pdf.getPageCount()).toBe(expectedPages);
    expect(result.layout.pageCount).toBe(expectedPages);
    expect(pdf.getForm().getFields()).toHaveLength(0); // Blank drawn rules, no prefilled execution fields.
    for (const page of pdf.getPages()) {
      expect(page.getSize()).toEqual({ width: 612, height: 792 });
      expect(page.getRotation().angle).toBe(0);
      const resources = page.node.Resources()!.lookup(PDFName.of("Font"), PDFDict);
      for (const [, value] of resources.entries()) {
        const font = pdf.context.lookup(value, PDFDict);
        expect(font.lookup(PDFName.of("Subtype"), PDFName).asString()).toBe("/Type0");
        expect(font.lookup(PDFName.of("BaseFont"), PDFName).asString()).toMatch(/^\/LiberationSans/);
        const descendants = font.lookup(PDFName.of("DescendantFonts"), PDFArray);
        const cid = descendants.lookup(0, PDFDict);
        const descriptor = cid.lookup(PDFName.of("FontDescriptor"), PDFDict);
        expect(descriptor.lookup(PDFName.of("FontFile2"))).toBeInstanceOf(PDFRawStream);
        expect(font.lookup(PDFName.of("ToUnicode"))).toBeInstanceOf(PDFRawStream);
      }
    }
    const fontReport = execFileSync("pdffonts", [result.path], { encoding: "utf8" });
    expect(fontReport).toContain("LiberationSans");
    expect(fontReport).not.toMatch(/Helvetica|Times|Courier/);
    const fontRows = fontReport.split("\n").slice(2).filter(line => line.trim());
    expect(fontRows).toHaveLength(2);
    for (const row of fontRows) expect(row).toMatch(/yes\s+(?:yes|no)\s+yes/); // embedded and Unicode map
    const all = streams.join("\n");
    const sizes = Array.from(all.matchAll(/\/F\d+ ([\d.]+) Tf/g), match => Number(match[1]));
    expect(new Set(sizes)).toEqual(new Set([11, 12]));
    expect(sizes.filter(size => size === 12)).toHaveLength(result.layout.lines.filter(line => line.section === "title").length);
    // F16=second embedded (bold), F15=first (regular); decode the actual stream.
    for (const stream of streams) for (const block of Array.from(stream.matchAll(/BT\s*([\s\S]*?)ET/g))) {
      const run = block[1];
      expect(run).toMatch(/0\.?(?: 0\.? 0\.? rg| g)/);
      const size = Number(run.match(/\/F\d+ ([\d.]+) Tf/)?.[1]);
      expect(run).toContain(size === 12 ? "/F16 12 Tf" : "/F15 11 Tf");
    }
    const bounds = bbox(result.path);
    expect(bounds).toHaveLength(expectedPages);
    for (const words of bounds) for (const word of words) {
      expect(word.xMin, word.text).toBeGreaterThanOrEqual(72 - 0.001);
      expect(word.xMax, word.text).toBeLessThanOrEqual(540 + 0.001);
      expect(word.yMin, word.text).toBeGreaterThanOrEqual(64.8 - 0.001);
      expect(word.yMax, word.text).toBeLessThanOrEqual(727.2 + 0.001);
    }
    const ruleMatches = Array.from(all.matchAll(/([\d.-]+) ([\d.-]+) m\s*([\d.-]+) ([\d.-]+) l\s*S/g));
    expect(ruleMatches).toHaveLength(3);
    ruleMatches.forEach((match, index) => expect(Number(match[3]) - Number(match[1])).toBeCloseTo([210.75, 105.75, 216][index], 5));
    for (const rule of ruleMatches) {
      expect(rule[2]).toBe(rule[4]);
      expect(Number(rule[1])).toBeGreaterThanOrEqual(72);
      expect(Number(rule[3])).toBeLessThanOrEqual(540);
    }
    // Inspect the actual text baselines in PDF coordinates: 13.2 leading and 19.8
    // between ordinary paragraphs, plus the approved example's signature pitch.
    const positions = streams.map(stream => Array.from(stream.matchAll(/([\d.-]+) ([\d.-]+) Td/g), match => ({ x: Number(match[1]), y: 792 - Number(match[2]) })));
    expect(positions.flat().every(position => Number.isFinite(position.y))).toBe(true);
    for (let number = 1; number <= expectedPages; number += 1) {
      const planned = result.layout.lines.filter(line => line.page === number);
      expect(positions[number - 1]).toHaveLength(planned.length);
      planned.forEach((line, index) => {
        expect(positions[number - 1][index].x).toBeCloseTo(line.x, 5);
        expect(positions[number - 1][index].y).toBeCloseTo(line.baseline, 5);
      });
      for (let index = 1; index < planned.length; index += 1) {
        const before = planned[index - 1], current = planned[index];
        if (before.section !== "body" || current.section !== "body") continue;
        expect(positions[number - 1][index].y - positions[number - 1][index - 1].y).toBeCloseTo(current.paragraph === before.paragraph ? 13.2 : 19.8, 5);
      }
    }
    const actualSignatureY = 792 - Number(ruleMatches[0][2]);
    const actualPrintedY = 792 - Number(ruleMatches[2][2]);
    expect(actualPrintedY - actualSignatureY).toBeCloseTo(kind === "limited" ? 32.25 : 33, 5);
    const executionLine = result.layout.lines.filter(line => line.paragraph === result.content.paragraphs.length - 1).at(-1)!;
    // The execution line is read from the PDF stream, not assumed present from the plan.
    expect(positions[executionLine.page - 1].some(position => Math.abs(position.y - executionLine.baseline) < 0.001)).toBe(true);
    expect(actualSignatureY - executionLine.baseline).toBeCloseTo(kind === "pd" ? 33 : kind === "bi" ? 33 : 33.75, 5);
    expect(positions[0][0].y).toBeCloseTo(75.75, 5);
    expect(positions[0][1].y).toBeCloseTo(99, 5);
    expect(Number(ruleMatches[0][1])).toBeCloseTo(173.25, 5);
    expect(Number(ruleMatches[0][3])).toBeCloseTo(384, 5);
    expect(Number(ruleMatches[1][1])).toBeCloseTo(429.75, 5);
    expect(Number(ruleMatches[1][3])).toBeCloseTo(535.5, 5);
    expect(Number(ruleMatches[2][1])).toBeCloseTo(147, 5);
    expect(Number(ruleMatches[2][3])).toBeCloseTo(363, 5);
    expect(result.pages.join(" ")).not.toMatch(/Witness Signature:|Attorney for Claimant/);
  });

  it.each(["individual", "carrier-direct", "carrier-vendor"] as const)("PD %s merges permitted wording and the correct blank printed-name caption", claimantMode => {
    const result = render("pd", { claimantMode, insuredName: "Taylor Reed", subrogationFirm: "Example Recovery LLC" });
    assertText(result);
    const text = compact(result.pages[0]);
    expect(text.includes("as subrogee of Taylor Reed")).toBe(claimantMode !== "individual");
    expect(text.includes("by and through its authorized representative Example Recovery LLC")).toBe(claimantMode === "carrier-vendor");
    expect(text).toContain("successors, and assigns, together with Jordan Lee, the operator of the vehicle involved in the Incident (collectively, the “Releasees”)");
    expect(result.pages).toHaveLength(1);
    const suffix = text.slice(text.indexOf("Claimant Signature:"));
    expect(suffix).toBe(signingText(claimantMode !== "individual"));
  });

  it("PD unnamed operator is literal only after deliberate selection", () => {
    const result = render("pd", { unnamedOperator: true, operatorName: "" });
    assertText(result);
    expect(compact(result.pages[0])).toContain("together with the operator of the vehicle involved in the Incident (collectively, the “Releasees”)");
    expect(() => buildStandardRelease(input("pd", { operatorName: "" }))).toThrow("operator's full name");
  });

  it.each(["bodily injury", "uninsured motorist bodily injury", "underinsured motorist bodily injury"] as const)("BI claim type %s survives the real PDF without an operator", claimType => {
    const result = render("bi", { claimType });
    assertText(result);
    expect(compact(result.pages[0])).toContain(`paid in full and final settlement of Claimant’s claim for ${claimType} benefits arising from the Incident,`);
    expect(result.pages[0]).not.toMatch(/Jordan Lee|operator/);
    expect(result.pages).toHaveLength(1);
  });

  for (const kind of ["pd", "bi", "limited"] as const) {
    it.each(states)(`${kind}: %s real PDF has the correct state law and no silent placeholders`, (state, law) => {
      const result = render(kind, { state });
      assertText(result);
      expect(compact(result.pages.join(" "))).toContain(`This Release shall be governed by and construed in accordance with the laws of the ${law}.`);
      expect(result.pages.join(" ").includes("O.C.G.A. § 51-12-33")).toBe(kind === "limited" && state === "GA");
      expect(result.pages).toHaveLength(kind === "limited" ? 2 : 1);
    });
  }

  it.each([
    ["MD", false], ["MD", true], ["GA", false], ["GA", true],
  ] as const)("limited %s policy-limits %s preserves its conditional paragraphs on two pages", (state, policyLimitsPayment) => {
    const result = render("limited", { state, policyLimitsPayment, policyLimitDescription: "uninsured and underinsured motorist", limitedBenefit: "UNINSURED AND UNDERINSURED MOTORIST BENEFITS" });
    assertText(result);
    const text = compact(result.pages.join(" "));
    expect(result.pages).toHaveLength(2);
    expect(text.includes("O.C.G.A. § 51-12-33")).toBe(state === "GA");
    expect(text.includes("The Settlement Payment represents the full uninsured and underinsured motorist limit available to Claimant through the Released Parties for the Incident. Upon payment, that limit is exhausted.")).toBe(policyLimitsPayment);
    expect(text).not.toMatch(/Releasees|Releasor|GEORGIA LOSSES ONLY|INCLUDE ONLY IF/);
    expect(result.layout.lines.filter(line => line.section === "title")).toHaveLength(2);
  });

  it("limited optional witness is stacked and the entire execution/signature unit stays on page two", async () => {
    const result = render("limited", { state: "GA", policyLimitsPayment: true, policyLimitDescription: "uninsured and underinsured motorist", witness: true });
    assertText(result);
    const { streams } = await inspect(result.bytes);
    const final = compact(result.pages[1]);
    expect(final.slice(final.indexOf("Claimant Signature:"))).toBe(signingText(false, true));
    expect(result.pages[0]).not.toMatch(/Claimant Signature|Witness Signature|Printed Name|IN WITNESS WHEREOF/);
    const rules = Array.from(streams[1].matchAll(/([\d.-]+) ([\d.-]+) m\s*([\d.-]+) ([\d.-]+) l\s*S/g));
    expect(rules).toHaveLength(6);
    rules.forEach((match, index) => expect(Number(match[3]) - Number(match[1])).toBeCloseTo([210.75, 105.75, 216, 210.75, 105.75, 216][index], 5));
    expect(Number(rules[2][2]) - Number(rules[3][2])).toBeCloseTo(33.75, 5);
    expect(result.layout.signatureGroups.map(group => [group.page, group.role])).toEqual([[2, "claimant"], [2, "witness"]]);
    for (const word of bbox(result.path)[1]) expect(word.yMax).toBeLessThanOrEqual(727.2);
  });

  it.each(["pd", "bi", "limited"] as const)("%s optional blocks stay atomic, stack witness before attorney and get at most one extra page", async kind => {
    const result = render(kind, { witness: true, attorney: true, claimantMode: kind === "pd" ? "carrier-vendor" : "individual", insuredName: "Taylor Reed", subrogationFirm: "Example Recovery LLC" });
    assertText(result);
    expect(result.pages.length).toBeLessThanOrEqual(kind === "limited" ? 3 : 2);
    expect(result.layout.basePageLimit).toBe(kind === "limited" ? 2 : 1);
    expect(result.layout.pageLimit).toBe(kind === "limited" ? 3 : 2);
    expect(result.layout.signatureGroups.map(group => group.role)).toEqual(["claimant", "witness", "attorney"]);
    for (const group of result.layout.signatureGroups) {
      const pageText = result.pages[group.page - 1];
      expect(compact(pageText)).toContain(group.role === "claimant" ? "Claimant Signature:" : group.role === "witness" ? "Witness Signature:" : "Attorney for Claimant Signature:");
      expect(pageText).toContain(group.role === "claimant" && result.content.entityClaimant ? "Printed Name and Title:" : "Printed Name:");
      const rules = result.layout.rules.filter(rule => rule.role === group.role);
      expect(rules).toHaveLength(3);
      expect(rules.every(rule => rule.page === group.page)).toBe(true);
    }
    const attorney = result.layout.signatureGroups.find(group => group.role === "attorney")!;
    expect(attorney.labelAbove).toBe(true);
    const caption = result.layout.lines.find(line => line.role === "attorney" && line.text === "Attorney for")!;
    const firstRule = result.layout.rules.find(rule => rule.role === "attorney")!;
    expect(firstRule.y - caption.baseline).toBeCloseTo(kind === "pd" ? 13.2 : 13.95, 5);
    const actual = await inspect(result.bytes);
    expect(Array.from(actual.streams.join("\n").matchAll(/ m\s*[\d.-]+ [\d.-]+ l\s*S/g))).toHaveLength(9);
    for (const words of bbox(result.path)) for (const word of words) {
      expect(word.xMin).toBeGreaterThanOrEqual(72);
      expect(word.xMax).toBeLessThanOrEqual(540);
      expect(word.yMin).toBeGreaterThanOrEqual(64.8 - 0.001);
      expect(word.yMax).toBeLessThanOrEqual(727.2);
    }
  });

  it.each(["pd", "bi", "limited"] as const)("%s leaves usable attorney signing space without moving claimant or witness blocks", kind => {
    const prior = render(kind, { witness: true });
    const result = render(kind, { witness: true, attorney: true });
    assertText(result);
    expect(result.layout.lines.filter(line => line.role !== "attorney")).toEqual(prior.layout.lines);
    expect(result.layout.rules.filter(rule => rule.role !== "attorney")).toEqual(prior.layout.rules);
    const group = result.layout.signatureGroups.find(item => item.role === "attorney")!;
    const rules = result.layout.rules.filter(item => item.role === "attorney");
    const captions = result.layout.lines.filter(line => line.role === "attorney" && ["Attorney for", "Claimant Signature:"].includes(line.text));
    const date = result.layout.lines.find(line => line.role === "attorney" && line.text === "Date:")!;
    expect(captions.map(line => line.text).join(" ")).toBe("Attorney for Claimant Signature:");
    expect(date.baseline - captions[0].baseline).toBeCloseTo(13.2, 5);
    expect(captions[1].baseline).toBe(date.baseline);
    expect(captions.every(line => line.x === 72 && line.x + line.width + 4.5 <= 173.25)).toBe(true);
    expect(rules.map(rule => rule.width)).toEqual([210.75, 105.75, 216]);
    expect(rules.every(rule => rule.page === group.page)).toBe(true);
    const occupiedSigningArea = bbox(result.path)[group.page - 1].filter(word => word.xMin < 384 && word.xMax > 173.25 && word.yMin < rules[0].y && word.yMax > date.baseline - 36);
    expect(occupiedSigningArea).toEqual([]);
    expect(result.pages.length).toBeLessThanOrEqual(kind === "limited" ? 3 : 2);
  });

  for (const kind of ["pd", "bi", "limited"] as const) {
    it.each([[true, false], [false, true]] as const)(`${kind} witness=%s attorney=%s preserves the unchanged base layout and blank rules`, async (witness, attorney) => {
      const base = render(kind);
      const result = render(kind, { witness, attorney });
      assertText(result);
      expect(result.layout.lines.filter(line => !line.role || line.role === "claimant")).toEqual(base.layout.lines);
      expect(result.layout.rules.filter(rule => rule.role === "claimant")).toEqual(base.layout.rules);
      expect(result.layout.signatureGroups.map(group => group.role)).toEqual(["claimant", witness ? "witness" : "attorney"]);
      for (let page = base.layout.basePageLimit; page < result.pages.length; page += 1) {
        expect(result.pages[page].replace(/Attorney for\s+Claimant Signature:/g, "")).not.toMatch(/KNOW ALL|This Release|IN WITNESS WHEREOF|(?:^|\n)Claimant Signature:\s*Date:/);
      }
      const actual = await inspect(result.bytes);
      const words = bbox(result.path);
      actual.streams.forEach((stream, page) => {
        const rules = Array.from(stream.matchAll(/([\d.-]+) ([\d.-]+) m\s*([\d.-]+) ([\d.-]+) l\s*S/g));
        for (const rule of rules) for (const word of words[page]) {
          const y = 792 - Number(rule[2]);
          const overlaps = word.xMin < Number(rule[3]) - 0.001 && word.xMax > Number(rule[1]) + 0.001 && word.yMin < y + 0.375 && word.yMax > y - 0.375;
          expect(overlaps, `${word.text} overlaps a blank signing rule`).toBe(false);
        }
      });
    });
  }

  it("many ordinary words can overflow valid PD fields without splitting, resizing, altering inputs or returning a PDF", () => {
    const value = input("pd", { claimantMode: "carrier-vendor", claimantName: "Very Long Synthetic Insurance Company ".repeat(5).trim(), insuredName: "Long Synthetic Insured Full Legal Name ".repeat(5).trim(), subrogationFirm: "Long Synthetic Authorized Recovery Firm ".repeat(5).trim(), operatorName: "Long Synthetic Vehicle Operator Legal Name ".repeat(3).trim() });
    const before = structuredClone(value);
    const content = buildStandardRelease(value);
    let result: ReturnType<typeof createStandardReleasePdf> | undefined;
    expect(() => { result = createStandardReleasePdf(content, fonts); }).toThrow(/required 1-page limit/);
    // The optional extra page cannot be used to accommodate excessive BASE text.
    expect(() => createStandardReleasePdf({ ...content, witness: true }, fonts)).toThrow(/required 1-page limit/);
    expect(() => createStandardReleasePdf({ ...content, attorney: true }, fonts)).toThrow(/required 1-page limit/);
    expect(() => createStandardReleasePdf({ ...content, witness: true, attorney: true }, fonts)).toThrow(/required 1-page limit/);
    expect(result).toBeUndefined();
    expect(value).toEqual(before);
  });

  it("a single wide token is rejected rather than split, truncated or clipped", () => {
    const content = buildStandardRelease(input("bi", { claimantName: "W".repeat(100) }));
    expect(() => createStandardReleasePdf(content, fonts)).toThrow(/word or entered name is too wide/);
    expect(content.paragraphs[0]).toContain("W".repeat(100));
  });

  it("supported accented names and smart punctuation round-trip, unsupported glyphs never become zeros or missing text", () => {
    const result = render("bi", { claimantName: "María O’Neil – André Łukasz" });
    assertText(result);
    expect(compact(result.pages.join(" "))).toContain("María O’Neil – André Łukasz");
    for (const claimantName of ["Alex 漢", "Alex 😀", "Alex \u0378"]) {
      expect(() => createStandardReleasePdf(buildStandardRelease(input("bi", { claimantName })), fonts)).toThrow(/font cannot display the character/);
    }
  });

  it("unresolved fields, incomplete execution and invalid title never return a final artifact", () => {
    const content = buildStandardRelease(input("bi"));
    expect(() => createStandardReleasePdf({ ...content, paragraphs: ["[Claimant]", execution] }, fonts)).toThrow(/unresolved field/);
    expect(() => createStandardReleasePdf({ ...content, paragraphs: content.paragraphs.slice(0, -1) }, fonts)).toThrow(/incomplete/);
    expect(() => createStandardReleasePdf({ ...content, title: "not uppercase" }, fonts)).toThrow(/uppercase/);
    expect(() => createStandardReleasePdf(content, { ...fonts, regular: "invalid" })).toThrow(/fonts could not be loaded/);
  });

  it("source text and state defaults contain no automatic witness or attorney choices", () => {
    expect(DEFAULT_RELEASE_STATE_RULES).toHaveLength(9);
    for (const row of DEFAULT_RELEASE_STATE_RULES) expect([row.witness, row.attorney]).toEqual([false, false]);
  });

  it("validates six purely synthetic PDF exports and actual geometry metrics in temporary storage unless retained exports are explicitly requested", async () => {
    const directory = resolve(process.env.STANDARD_RELEASE_PDF_SAMPLE_DIR || join(temp, "samples"));
    expect(directory.startsWith(resolve(import.meta.dirname, "..") + "/")).toBe(false);
    mkdirSync(directory, { recursive: true });
    const metrics: unknown[] = [];
    for (const kind of ["pd", "bi", "limited"] as const) for (const optionals of [false, true]) {
      const result = render(kind, {
        claimantMode: kind === "pd" ? "carrier-vendor" : "individual",
        insuredName: "Taylor Reed", subrogationFirm: "Example Recovery LLC",
        state: kind === "limited" ? "GA" : "MD", claimType: "underinsured motorist bodily injury",
        limitedBenefit: "UNINSURED AND UNDERINSURED MOTORIST BENEFITS",
        policyLimitsPayment: kind === "limited", policyLimitDescription: "uninsured and underinsured motorist",
        witness: optionals, attorney: optionals,
      });
      assertText(result);
      const name = `synthetic-${kind}-${optionals ? "both-optionals" : "base"}`;
      writeFileSync(join(directory, `${name}.pdf`), result.bytes);
      writeFileSync(join(directory, `${name}.layout.json`), JSON.stringify(result.layout, null, 2) + "\n");
      const { streams } = await inspect(result.bytes);
      const actualPositions = streams.map(stream => Array.from(stream.matchAll(/([\d.-]+) ([\d.-]+) Td/g), match => ({ x: Number(match[1]), baseline: 792 - Number(match[2]) })));
      metrics.push({ name, pages: result.pages.length, bytes: result.bytes.length, bounds: bbox(result.path).map(words => ({
        xMin: Math.min(...words.map(word => word.xMin)), xMax: Math.max(...words.map(word => word.xMax)),
        yMin: Math.min(...words.map(word => word.yMin)), yMax: Math.max(...words.map(word => word.yMax)),
      })), actualTextPositions: actualPositions, fonts: execFileSync("pdffonts", [result.path], { encoding: "utf8" }) });
    }
    writeFileSync(join(directory, "actual-pdf-metrics.json"), JSON.stringify(metrics, null, 2) + "\n");
  });
});

describe("static browser font loader", () => {
  it("failed loads clear the cache for retry; success shares two static asset requests and never sends release data", async () => {
    const regular = readFileSync(join(fontDir, "LiberationSans-Regular.ttf"));
    const bold = readFileSync(join(fontDir, "LiberationSans-Bold.ttf"));
    let fail = true;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(init).toBeUndefined();
      expect(url).toMatch(/LiberationSans-(?:Regular|Bold)\.ttf/);
      expect(url).not.toMatch(/Alex|12345|Claimant/);
      if (fail) return new Response("unavailable", { status: 503 });
      return new Response(url.includes("Bold") ? bold : regular, { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const content = buildStandardRelease(input("bi"));
    await expect(generateStandardReleasePdf(content)).rejects.toThrow(/fonts could not be loaded.*try generating.*again/);
    fail = false;
    const result = await generateStandardReleasePdf(content);
    expect(result.doc.getNumberOfPages()).toBe(1);
    const count = fetchMock.mock.calls.length;
    await generateStandardReleasePdf(content);
    expect(fetchMock).toHaveBeenCalledTimes(count);
    expect(count).toBe(4);
  });
});

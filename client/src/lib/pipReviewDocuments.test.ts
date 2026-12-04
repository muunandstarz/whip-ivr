import { describe, expect, it, vi } from "vitest";
import { jsPDF } from "jspdf";
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { money, type PipReviewLine } from "./pipBillReviewRules";
import { pipBreakdown, pipDate, pipLineAmounts, pipLineStatus, type PipDocumentInput } from "./pipDocumentModel";
import { renderPipEor, renderPipLog } from "./pipReviewDocuments";

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
const decode = (text: string) => text.replace(/\\([0-7]{1,3})/g, (_, octal: string) => String.fromCharCode(parseInt(octal, 8))).replace(/\\([()\\])/g, "$1");
const strings = (text: string) => Array.from(text.matchAll(/\(((?:\\[\s\S]|[^\\)])*)\)\s*Tj/g), match => decode(match[1]));

/** No source PDFs, customer facts, live assets, mocks of jsPDF, network or AI calls. */
function fixture(count = 53): PipDocumentInput {
  const lines: PipReviewLine[] = Array.from({ length: count }, (_, index) => {
    const bundled = index % 9 === 0;
    const limited = !bundled && index % 7 === 0;
    const coordinated = !bundled && !limited && index % 5 === 0;
    const preLimitAllowed = bundled ? 0 : 78.25;
    const limitReduction = limited ? 58.25 : 0;
    const coordinationReduction = coordinated ? 18.25 : 0;
    return {
      id: `synthetic-line-${index}`, provider: ["Synthetic Provider Alpha Full Name", "Synthetic Provider Beta Extended Name", "Synthetic Provider Gamma Complete Name"][index % 3],
      providerType: "other", dos: `2026-${String(1 + Math.floor((count - index - 1) / 28)).padStart(2, "0")}-${String(1 + (count - index - 1) % 28).padStart(2, "0")}`,
      pos: "11", cpt: `S${String(index).padStart(4, "0")}`, modifier: "XY", units: 2, billed: 103.75, dxPointer: "1",
      description: `Source supplied service description ${index} with complete finalword${index}`,
      codeName: `Lookup description must not replace source ${index}`,
      medicareRate: index % 8 === 0 ? null : 23.5, scheduleCap: null,
      preLimitAllowed, limitReduction, coordinationReduction,
      allowed: preLimitAllowed - limitReduction - coordinationReduction,
      status: "partial",
      reason: `${index % 11 === 0 ? "Manual review is required. " : ""}Synthetic supplied explanation ${index} includes every detail without clipped ending reasonend${index}.`,
      appliedReductions: bundled ? ["Bundled service"] : ["Synthetic review adjustment"],
    };
  });
  const totalBilled = lines.reduce((sum, line) => sum + line.billed, 0);
  const totalAllowed = lines.reduce((sum, line) => sum + line.allowed, 0);
  return {
    result: { lines, flags: [{ severity: "warn", title: "Synthetic internal flag", detail: "Exact internal detail with preserved finalflagword." }], totalBilled, totalAllowed, totalReduced: totalBilled - totalAllowed, pipRemaining: 12345 - 123 - totalAllowed, providerSummaries: [] },
    state: "PA", claimNumber: "SYNTHETIC-PIP-REVIEW-CLAIM", memberName: "Synthetic Member Placeholder", dateOfLoss: "2026-01-01", pipLimit: 12345, pipUsed: 123,
    localityLabel: "Synthetic locality supplied by test",
    correspondence: {
      preparedDate: "2026-03-01", delivery: "", recipient: "", recipientAddress: "", attention: "", greeting: "", payees: "", paymentAddress: "",
      reviewBasis: "Synthetic handler supplied review basis with exact basisendword.", reconsideration: "Synthetic reconsideration instructions with reconsiderationendword.",
      additionalText: "", cc: "", issued: false, issuedDate: "", handlerName: "Synthetic Handler", handlerTitle: "Synthetic Claims Role", handlerPhone: "555-0100", handlerEmail: "synthetic@example.invalid",
    },
    addLetterhead: vi.fn((doc: jsPDF) => {
      doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(230, 90, 25);
      doc.text("SYNTHETIC COLOR LOGO", 42, 30);
      doc.setDrawColor(180); doc.line(42, 58, doc.internal.pageSize.getWidth() - 42, 58);
      return 76;
    }),
    addFooter: vi.fn((doc: jsPDF) => {
      const height = doc.internal.pageSize.getHeight();
      doc.setDrawColor(180); doc.line(42, height - 26, doc.internal.pageSize.getWidth() - 42, height - 26);
      doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(100);
      doc.text("SYNTHETIC FOOTER", doc.internal.pageSize.getWidth() / 2, height - 15, { align: "center" });
    }),
  };
}

type TextRecord = { text: string; x: number; y: number; size: number; bold: boolean; page: number; block: string };
async function inspect(doc: jsPDF) {
  const bytes = doc.output("arraybuffer");
  expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
  const pdf = await PDFDocument.load(bytes);
  const streams = pdf.getPages().map(page => {
    const contents = pdf.context.lookup(page.node.get(PDFName.of("Contents"))!);
    return (contents instanceof PDFArray ? contents.asArray().map(ref => pdf.context.lookup(ref)) : [contents])
      .map(stream => Buffer.from(decodePDFRawStream(stream as PDFRawStream).decode()).toString("latin1")).join("\n");
  });
  const records: TextRecord[] = [];
  streams.forEach((stream, page) => {
    for (const [, block] of stream.matchAll(/BT\n([\s\S]*?)\nET/g)) {
      const position = /(-?[\d.]+) (-?[\d.]+) Td/.exec(block)!;
      const size = Number(/\/F\d+ ([\d.]+) Tf/.exec(block)![1]);
      records.push({ text: strings(block).join(" "), x: Number(position[1]), y: pdf.getPage(page).getHeight() - Number(position[2]), size, bold: /\/F2 /.test(block), page, block });
    }
  });
  return { pdf, streams, records, text: normalize(records.map(record => record.text).join(" ")) };
}

function assertSafe(doc: jsPDF, inspected: Awaited<ReturnType<typeof inspect>>) {
  for (const record of inspected.records) {
    const width = inspected.pdf.getPage(record.page).getWidth();
    const height = inspected.pdf.getPage(record.page).getHeight();
    doc.setFont("helvetica", record.bold ? "bold" : "normal"); doc.setFontSize(record.size);
    const textWidth = doc.getTextWidth(record.text);
    expect(record.x, record.text).toBeGreaterThanOrEqual(41.8);
    expect(record.x + textWidth, record.text).toBeLessThanOrEqual(width - 41.5);
    if (record.text === "SYNTHETIC FOOTER") {
      expect(record.y).toBeCloseTo(height - 15, 2);
    } else if (/^Page \d+ of \d+$/.test(record.text)) {
      expect(record.y).toBeCloseTo(height - 32, 2);
      expect(record.y).toBeLessThan(height - 26);
    } else {
      expect(record.y + record.size * 0.25, record.text).toBeLessThanOrEqual(height - 46 + 0.1);
      if (record.page > 0) expect(record.y).toBeGreaterThanOrEqual(29.9);
      if (record.y >= 60) expect(record.size, record.text).toBeGreaterThanOrEqual(7.5);
    }
  }
  inspected.streams.forEach((stream, page) => {
    expect(strings(stream).filter(text => text === "SYNTHETIC FOOTER")).toHaveLength(1);
    expect(strings(stream).filter(text => text === `Page ${page + 1} of ${inspected.streams.length}`)).toHaveLength(1);
    expect(stream).not.toMatch(/NaN|undefined/);
    if (page) expect(stream).not.toContain("SYNTHETIC COLOR LOGO");
    // Only the first-page supplied color logo is colored; document status stays gray.
    const colors = Array.from(stream.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) rg/g));
    if (page) expect(colors).toHaveLength(0);
    else expect(colors).toHaveLength(1);
  });
}

function assertSummary(input: PipDocumentInput, text: string) {
  const b = pipBreakdown(input.result);
  for (const [label, value] of [
    ["Charge / other review adjustments", b.chargeAdjustments],
    ["Services not separately payable (bundled / NCCI)", b.bundled],
    ["Benefit-limit allocation", b.limit],
    ["Health-insurance coordination", b.coordination],
    ["Total not paid (all categories)", b.notPaid],
  ] as const) expect(text).toContain(`${label}: ${money(value)}.`);
  expect(text).toContain(`Coverage limit: ${money(input.pipLimit)}`);
  expect(text).toContain(`Prior benefits used: ${money(input.pipUsed)}`);
  expect(text).toContain(`Current proposed payment: ${money(b.paid)}`);
  expect(text).toContain(`Remaining benefit: ${money(input.result.pipRemaining)}`);
  expect(text).toContain("PAID means a proposed allocation, not confirmation of actual payment.");
  expect(text).toContain("not a source-verified authoritative Medicare rate");
  expect(text).toContain("basisendword");
  expect(text).toContain("reconsiderationendword");
  expect(text).toContain("Synthetic Handler");
  expect(text).not.toMatch(/250%|Baltimore|payment has been issued/i);
}

describe("PIP EOR and log real jsPDF documents", () => {
  it.each(["eor", "internal", "log"])("retains long custom Prepared by name/title with measured wrapping and unchanged line data (%s)", async kind => {
    const input = fixture(3);
    input.correspondence.handlerName = "Fictional Avery Alexandra Sample " + "Extended Attribution ".repeat(5) + "NameEnd";
    input.correspondence.handlerTitle = "Senior Medical Resolution Coordinator " + "Custom Handler Role ".repeat(5) + "TitleEnd";
    const before = structuredClone(input.result);
    const doc = kind === "log" ? renderPipLog(input) : renderPipEor(input, kind === "internal");
    const output = await inspect(doc);
    expect(output.text).toContain(input.correspondence.handlerName);
    expect(output.text).toContain(input.correspondence.handlerTitle);
    expect(output.text).not.toContain("Synthetic Handler");
    expect(input.result).toEqual(before); assertSafe(doc, output);
    input.correspondence.handlerName = "\u0000 undefined\u202e "; input.correspondence.handlerTitle = "\t\r\n";
    const missing = await inspect(kind === "log" ? renderPipLog(input) : renderPipEor(input, kind === "internal"));
    expect(missing.text).toContain("Handler: [Name not provided]. Title: [Title not provided].");
    expect(missing.text).not.toContain("undefined");
  });

  it("renders 53 complete service lines in three provider groups with landscape pages and repeated table headers", async () => {
    const input = fixture();
    const before = structuredClone({ result: input.result, correspondence: input.correspondence });
    const doc = renderPipEor(input);
    const output = await inspect(doc);
    expect(output.pdf.getPageCount()).toBeGreaterThan(2);
    output.pdf.getPages().forEach(page => { expect(page.getWidth()).toBe(792); expect(page.getHeight()).toBe(612); });
    expect(input.addLetterhead).toHaveBeenCalledTimes(1);
    expect(input.addFooter).toHaveBeenCalledTimes(output.pdf.getPageCount());
    for (let index = 0; index < 53; index++) {
      expect(output.text).toContain(`finalword${index}`);
      expect(output.text).toContain(`reasonend${index}`);
      expect(output.text).toContain(`S${String(index).padStart(4, "0")}`);
    }
    expect(output.text).not.toContain("Lookup description must not replace source");
    for (let provider = 1; provider <= 3; provider++) expect(output.text).toContain(`Provider group ${provider} subtotal`);
    expect(output.text).toContain("18 service lines");
    expect(output.text).toContain("17 service lines");
    expect(output.text).toContain("Grand totals - all providers");
    expect(output.streams.filter(stream => strings(stream).includes("DOS")).length).toBeGreaterThan(3);
    expect(output.text).toContain("continued");
    for (const line of input.result.lines) expect(output.text).toContain(pipLineStatus(line));
    for (const code of output.records.filter(record => /^S\d{4}$/.test(record.text))) {
      const source = input.result.lines[Number(code.text.substring(1))];
      const row = output.records.filter(record => record.page === code.page && Math.abs(record.y - code.y) < 0.01);
      expect(row.map(record => record.text)).toEqual(expect.arrayContaining([money(source.billed), money(pipLineAmounts(source).reasonable), money(pipLineAmounts(source).paid)]));
    }
    assertSummary(input, output.text); assertSafe(doc, output);
    expect({ result: input.result, correspondence: input.correspondence }).toEqual(before);
  });

  it("renders the same supplied allocations in strict chronological portrait log order", async () => {
    const input = fixture();
    input.result.lines[0].dos = "2026-02-30";
    input.result.lines[1].dos = "";
    input.result.lines[2].dos = "1/1/2026";
    const doc = renderPipLog(input);
    const output = await inspect(doc);
    output.pdf.getPages().forEach(page => { expect(page.getWidth()).toBe(612); expect(page.getHeight()).toBe(792); });
    expect(output.pdf.getPageCount()).toBeGreaterThan(2);
    expect(output.streams.filter(stream => strings(stream).includes("DOS")).length).toBeGreaterThan(2);
    const codes = output.records.filter(record => /^S\d{4}$/.test(record.text));
    expect(codes).toHaveLength(53);
    expect(codes[0].text).toBe("S0002");
    expect(codes[codes.length - 2].text).toBe("S0000");
    expect(codes[codes.length - 1].text).toBe("S0001");
    for (const record of codes) {
      const source = input.result.lines[Number(record.text.substring(1))];
      const row = output.records.filter(candidate => candidate.page === record.page && Math.abs(candidate.y - record.y) < 0.01);
      const amount = pipLineAmounts(source);
      expect(row.map(candidate => candidate.text)).toEqual(expect.arrayContaining([record.text, money(source.billed), money(amount.paid), money(amount.notPaid)]));
    }
    for (let index = 0; index < 53; index++) expect(output.text).toContain(`reasonend${index}`);
    expect(output.text).toContain("Synthetic Provider Alpha Full Name");
    expect(output.text).toContain("Synthetic Provider Beta Extended Name");
    expect(output.text).toContain("Synthetic Provider Gamma Complete Name");
    assertSummary(input, output.text); assertSafe(doc, output);
  });

  it.each(["eor", "log"])("paginates huge claim, provider and reason text without clipped final words or footer collisions (%s)", async kind => {
    const input = fixture(3);
    const fullProvider = Array(180).fill("Long synthetic provider name content preserved").join(" ") + " providerfinalmarker";
    const fullReason = Array(300).fill("Every synthetic reason word survives measured row continuation").join(" ") + " reasonfinalmarker";
    input.claimNumber = Array(120).fill("Huge synthetic claim identifier section").join(" ") + " claimfinalmarker";
    input.result.lines[0].provider = fullProvider;
    input.result.lines[0].reason = fullReason;
    input.result.lines[0].description = Array(160).fill("Full source description content remains readable").join(" ") + " descriptionfinalmarker";
    const doc = kind === "eor" ? renderPipEor(input) : renderPipLog(input);
    const output = await inspect(doc);
    expect(output.pdf.getPageCount()).toBeGreaterThan(5);
    for (const marker of ["providerfinalmarker", "reasonfinalmarker", "claimfinalmarker"]) expect(output.text).toContain(marker);
    if (kind === "eor") expect(output.text).toContain("descriptionfinalmarker");
    expect(output.text).toContain("Service line 1 - continued; amounts appear on its first segment.");
    const textsAtX = (x: number) => normalize(output.records.filter(record => !record.bold && Math.abs(record.x - x) < 0.01).map(record => record.text).join(" "));
    if (kind === "eor") {
      const descriptionRecord = output.records.find(record => record.text.includes("descriptionfinalmarker"))!;
      expect(textsAtX(descriptionRecord.x).replace(/\s/g, "")).toContain(input.result.lines[0].description!.replace(/\s/g, ""));
    }
    const reasonRecord = output.records.find(record => record.text.includes("reasonfinalmarker"))!;
    const reasonColumn = textsAtX(reasonRecord.x);
    expect(reasonColumn.replace(/\s/g, "")).toContain(fullReason.replace(/\s/g, ""));
    if (kind === "log") {
      const providerRecord = output.records.find(record => record.text.includes("providerfinalmarker"))!;
      expect(textsAtX(providerRecord.x).replace(/\s/g, "")).toContain(fullProvider.replace(/\s/g, ""));
    } else {
      const providerFlow = normalize(output.records.filter(record => record.bold && record.size === 9 && record.x === 42).map(record => record.text).join(" "));
      expect(providerFlow).toContain(normalize(fullProvider));
    }
    const claimFlow = normalize(output.records.filter(record => !record.bold && record.size === 9.5 && record.x === 42).map(record => record.text).join(" "));
    expect(claimFlow).toContain(normalize(input.claimNumber));
    assertSafe(doc, output);
  });

  it("retains exact optional internal flag details only in the internal variant and respects issued metadata", async () => {
    const input = fixture(2);
    input.result.flags[0].detail = Array(80).fill("Exact synthetic internal detail paragraph.").join(" ") + " internalfinalmarker";
    const external = await inspect(renderPipEor(input));
    const internalDoc = renderPipEor(input, true);
    const internal = await inspect(internalDoc);
    expect(external.text).not.toContain("internalfinalmarker");
    expect(external.text).not.toContain("Synthetic internal flag");
    expect(internal.text).toContain("INTERNAL REVIEW - not for external distribution.");
    expect(internal.text).toContain(normalize(input.result.flags[0].detail));
    expect(internal.text).toContain("Synthetic review adjustment");
    assertSafe(internalDoc, internal);
    input.correspondence.issued = true; input.correspondence.issuedDate = "2026-03-02";
    const issued = await inspect(renderPipLog(input));
    expect(issued.text).toContain(`on ${pipDate(input.correspondence.issuedDate)}`);
    expect(issued.text).toContain("workspace does not issue or transmit payment");
    expect(issued.text).not.toContain("PAID means a proposed allocation");
  });

  it("retains unbroken identifiers, handles missing descriptions/references and includes zero adjustment categories", async () => {
    const input = fixture(1);
    input.claimNumber = "SYN" + "ABCDEFGHIJ".repeat(180) + "CLAIMEND";
    input.result.lines[0].description = undefined; input.result.lines[0].codeName = null;
    const doc = renderPipEor(input);
    const output = await inspect(doc);
    expect(output.text.replace(/\s/g, "")).toContain(input.claimNumber);
    expect(output.text).toContain("Description not supplied");
    expect(output.text).toContain("N/A");
    expect(output.text).toContain("Health-insurance coordination: $0.00.");
    expect(output.text).toContain("Benefit-limit allocation: $0.00.");
    assertSafe(doc, output);
  });
});

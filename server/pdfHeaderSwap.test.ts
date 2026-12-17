import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { pdfHeaderSwapInputSchema, type PdfHeaderSwapInput } from "../shared/pdfHeaderSwap";
import { analyzePdfHeaders, transformPdfHeaders } from "./pdfHeaderSwap";

const blankDbEnv = {
  ...process.env,
  DATABASE_URL: "", DRIZZLE_DATABASE_URL: "", TEST_DATABASE_URL: "",
  MYSQL_URL: "", TIDB_DATABASE_URL: "", DB_URL: "",
};
const python = process.env.ESTIMATE_HEADER_PYTHON || "python3";
let fixture: PdfHeaderSwapInput;
let unknown: PdfHeaderSwapInput;
const hash = (base64: string) => createHash("sha256").update(Buffer.from(base64, "base64")).digest("hex");
const extract = (files: { base64: string }[]) => JSON.parse(execFileSync(python, ["-c", "import base64,fitz,json,sys; print(json.dumps([[p.get_text() for p in fitz.open(stream=base64.b64decode(f['base64']),filetype='pdf')] for f in json.load(sys.stdin)]))"], { input: JSON.stringify(files), env: blankDbEnv, encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 })) as string[][];

beforeAll(() => {
  fixture = JSON.parse(execFileSync(python, [resolve("server/pdf/pdf_header_swap_test.py"), "--fixture"], { env: blankDbEnv, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }));
  unknown = JSON.parse(execFileSync(python, [resolve("server/pdf/pdf_header_swap_test.py"), "--fixture", "--unknown"], { env: blankDbEnv, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }));
});

describe("additive flexible native PDF header service", () => {
  it("analyzes independent PartsList PDFs with exact source receipts and per-page shop-only suggestions", async () => {
    const original = structuredClone(fixture);
    const analysis = await analyzePdfHeaders(fixture);
    expect(fixture).toEqual(original);
    expect(analysis.documents).toHaveLength(1);
    const doc = analysis.documents[0];
    expect(doc).toMatchObject({ id: "parts", filename: "PartsList.pdf", pages: 2, detectedTitle: "PartsList", recognized: true, sha256: hash(fixture.documents[0].base64) });
    expect(doc.size).toBe(Buffer.from(fixture.documents[0].base64, "base64").length);
    expect(doc.suggestions.map(s => s.page)).toEqual([1, 2]);
    expect(doc.suggestions.every(s => s.rect && s.rect.x + s.rect.width <= 420 / 612)).toBe(true);
  }, 30_000);

  it("accepts a single document and six independent documents without claim or RO matching", async () => {
    const one = { documents: [fixture.documents[0]] };
    expect((await transformPdfHeaders(one)).files).toHaveLength(1);
    const six = { documents: Array.from({ length: 6 }, (_, index) => ({ ...fixture.documents[0], id: `parts_${index}`, filename: `Parts-${index}.pdf` })) };
    const result = await transformPdfHeaders(six);
    expect(result.files.map(f => f.id)).toEqual(six.documents.map(d => d.id));
    expect(result.report.originals.map(f => f.pages)).toEqual([2, 2, 2, 2, 2, 2]);
  }, 30_000);

  it("returns deterministic fresh-process bytes and verified original/output receipts without mutating inputs", async () => {
    const unchanged = structuredClone(fixture);
    const first = await transformPdfHeaders(fixture);
    const second = await transformPdfHeaders(fixture);
    expect(first).toEqual(second);
    expect(fixture).toEqual(unchanged);
    expect(first.report).toMatchObject({ numericVerified: true, photosVerified: true, protectedVerified: true });
    expect(first.files[0]).toMatchObject({ id: "parts", filename: "PartsList - Whip.pdf", pages: 2 });
    expect(first.report.originals[0].sha256).toBe(hash(fixture.documents[0].base64));
    for (const file of first.files) {
      expect(file.sha256).toBe(hash(file.base64));
      expect(file.size).toBe(Buffer.from(file.base64, "base64").length);
    }
    for (const text of extract(first.files)[0]) {
      expect(text.match(/PartsList/g)).toHaveLength(1);
      expect(text).toContain("Whip Claims Management");
      expect(text).not.toContain("Total Recon- Example");
      for (const protectedValue of ["Workfile ID:", "testabcd", "Federal ID:", "22-3334444", "RO Number: 654321", "Claim: SYN-1234", "123.45", "42.00", "guarantees the repairs"])
        expect(text).toContain(protectedValue);
    }
  }, 30_000);

  it("reports unknown native A4 as manual, never recognizes by filename or title alone", async () => {
    const noSelection = { documents: unknown.documents.map(({ selection, ...document }) => document) };
    const analysis = await analyzePdfHeaders(noSelection);
    expect(analysis.documents[0].recognized).toBe(false);
    expect(analysis.documents[0].suggestions).toEqual([{ page: 1, rect: null }, { page: 2, rect: null }]);
    await expect(transformPdfHeaders(noSelection)).rejects.toThrow("reviewed manual selections");
    const result = await transformPdfHeaders(unknown);
    expect(result.files[0].pages).toBe(2);
    expect(extract(result.files)[0].every(text => text.includes("Unfamiliar Owner Review") && text.includes("Whip Claims Management"))).toBe(true);
  }, 30_000);

  it("requires an explicit whole-title manual selection before overriding; default does not rename", async () => {
    const requested = { documents: fixture.documents.map(d => ({ ...d, title: "Owner Review #4" })) };
    await expect(transformPdfHeaders(requested)).rejects.toThrow("include the entire existing title");
    const manual = { documents: requested.documents.map(d => ({ ...d, selection: { sourceSha256: hash(d.base64), reviewed: true as const, pages: [{ page: 1, rect: { x: 0, y: 0, width: .685, height: .115 } }, { page: 2, rect: { x: 0, y: 0, width: .685, height: .115 } }] } })) };
    const result = await transformPdfHeaders(manual);
    expect(extract(result.files)[0].every(text => text.includes("Owner Review #4") && !text.includes("PartsList"))).toBe(true);
    const preserve = { documents: manual.documents.map(({ title, ...d }) => d) };
    expect(extract((await transformPdfHeaders(preserve)).files)[0].every(text => text.match(/PartsList/g)?.length === 1)).toBe(true);
  }, 30_000);

  it("requires reviewed byte-bound every-page manual selections and at least one edited page per document", async () => {
    const badHash = structuredClone(unknown);
    badHash.documents[0].selection!.sourceSha256 = "0".repeat(64);
    await expect(transformPdfHeaders(badHash)).rejects.toThrow("Source hash changed");
    const missing = structuredClone(unknown);
    missing.documents[0].selection!.pages.pop();
    await expect(transformPdfHeaders(missing)).rejects.toThrow("every source page exactly once");
    const duplicate = structuredClone(unknown);
    duplicate.documents[0].selection!.pages[1].page = 1;
    expect(pdfHeaderSwapInputSchema.safeParse(duplicate).success).toBe(false);
    const allNull = structuredClone(unknown);
    allNull.documents[0].selection!.pages.forEach(page => { page.rect = null; });
    await expect(transformPdfHeaders(allNull)).rejects.toThrow("At least one edited");
    const noHeader = structuredClone(unknown);
    noHeader.documents[0].selection!.pages[1].rect = null;
    const result = await transformPdfHeaders(noHeader);
    const text = extract(result.files)[0];
    expect(text[0]).toContain("Whip Claims Management");
    expect(text[1]).toContain("Total Recon- Example");
  }, 30_000);

  it("rejects invalid base64, non-PDFs, filenames, rectangles and duplicate IDs before spawning", async () => {
    await expect(analyzePdfHeaders({ documents: [{ ...fixture.documents[0], base64: Buffer.from("Not a PDF").toString("base64") }] })).rejects.toThrow("actual PDFs");
    for (const document of [
      { ...fixture.documents[0], base64: `data:application/pdf;base64,${fixture.documents[0].base64}` },
      { ...fixture.documents[0], filename: "../private.pdf" },
      { ...unknown.documents[0], selection: { ...unknown.documents[0].selection!, reviewed: false } },
      { ...unknown.documents[0], selection: { ...unknown.documents[0].selection!, pages: [{ page: 1, rect: { x: 0, y: .3, width: 1, height: .1 } }] } },
    ]) await expect(analyzePdfHeaders({ documents: [document] } as PdfHeaderSwapInput)).rejects.toThrow();
    expect(pdfHeaderSwapInputSchema.safeParse({ documents: [fixture.documents[0], fixture.documents[0]] }).success).toBe(false);
  });

  it("uses credential-free operation requests and fixed safe process bounds", () => {
    const source = readFileSync(resolve("server/pdfHeaderSwap.ts"), "utf8");
    expect(source).toContain('JSON.stringify({ operation, ...parsed })');
    expect(source).toContain("MAX_WORKERS = 2");
    expect(source).toContain("TIMEOUT_MS = 75_000");
    expect(source).toContain("MAX_STDOUT_BYTES = 96 * 1024 * 1024");
    expect(source).not.toContain("...process.env");
    for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"])
      expect(source).toContain(`${key}: ""`);
    expect(source).toContain("shell: false");
    expect(source).toContain("ESTIMATE_HEADER_FONT_DIR");
    expect(source).toContain("ESTIMATE_HEADER_PYTHON");
  });

  it("bounds analysis and transform concurrency together with no unbounded queue", async () => {
    const first = analyzePdfHeaders(fixture);
    const second = transformPdfHeaders(fixture);
    await expect(analyzePdfHeaders(fixture)).rejects.toThrow("busy");
    await Promise.all([first, second]);
    expect((await analyzePdfHeaders(fixture)).documents[0].recognized).toBe(true);
  }, 30_000);

  it("handles unavailable Python without returning partial output and restores worker slots", async () => {
    const previous = process.env.ESTIMATE_HEADER_PYTHON;
    process.env.ESTIMATE_HEADER_PYTHON = "/nonexistent/pdf-python";
    try { await expect(transformPdfHeaders(fixture)).rejects.toThrow("runtime is unavailable"); }
    finally {
      if (previous === undefined) delete process.env.ESTIMATE_HEADER_PYTHON;
      else process.env.ESTIMATE_HEADER_PYTHON = previous;
    }
    expect((await analyzePdfHeaders(fixture)).documents[0].recognized).toBe(true);
  }, 30_000);

  it("runs persistent native synthetic safety, exact geometry/photo/numeric and retransform tests", () => {
    expect(() => execFileSync(python, [resolve("server/pdf/pdf_header_swap_test.py"), "-v"], { env: blankDbEnv, encoding: "utf8", timeout: 50_000, maxBuffer: 1024 * 1024 })).not.toThrow();
  }, 60_000);
});

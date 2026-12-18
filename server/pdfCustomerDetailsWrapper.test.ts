import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { type PdfHeaderSwapInput } from "../shared/pdfHeaderSwap";
import { type EstimateHeaderSwapInput } from "../shared/estimateHeaderSwap";
import { pdfCustomerFilename } from "../shared/pdfCustomerDetails";
import { analyzePdfHeaders, transformPdfHeaders } from "./pdfHeaderSwap";
import { transformEstimateHeaders } from "./estimateHeaderSwap";
const env = { ...process.env, DATABASE_URL: "", DRIZZLE_DATABASE_URL: "", TEST_DATABASE_URL: "", MYSQL_URL: "", TIDB_DATABASE_URL: "", DB_URL: "" };
const python = process.env.ESTIMATE_HEADER_PYTHON || "python3";
const hash = (base64: string) => createHash("sha256").update(Buffer.from(base64, "base64")).digest("hex");
const details = (base64: string) => ({ sourceSha256: hash(base64), reviewed: true as const, values: { customerName: "New Name", insuranceCompany: "New Insurer", adjusterName: "New Adjuster", customerPhone: "555-0100", adjusterPhone: "555-0200" } });
const naming = (base64: string, lastName = "Smith") => ({ sourceSha256: hash(base64), reviewed: true as const, lastName, vin: "1HGCM82633A004352" });
const extract = (files: { base64: string }[]) => JSON.parse(execFileSync(python, ["-c", "import base64,fitz,json,sys; print(json.dumps([[p.get_text() for p in fitz.open(stream=base64.b64decode(f['base64']),filetype='pdf')] for f in json.load(sys.stdin)]))"], { input: JSON.stringify(files), env, encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 })) as string[][];
let flexible: PdfHeaderSwapInput;
let slots: PdfHeaderSwapInput;
let classic: EstimateHeaderSwapInput;
beforeAll(() => {
  flexible = JSON.parse(execFileSync(python, [resolve("server/pdf/pdf_header_swap_test.py"), "--fixture"], { env, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }));
  classic = JSON.parse(execFileSync(python, [resolve("server/pdf/estimate_header_swap_test.py"), "--fixture"], { env, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }));
  slots = JSON.parse(execFileSync(python, ["-c", "import sys,json; sys.path.insert(0,'server/pdf'); import pdf_customer_details_test as t; print(json.dumps(t.slots()))"], { env, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }));
});
describe("Reviewed customer extension through real native wrappers", () => {
  it("discovers only proven customer fields and replaces five isolated values without a new page", async () => {
    const source = slots.documents[0], unchanged = structuredClone(slots);
    const analysis = await analyzePdfHeaders(slots);
    expect(Object.keys(analysis.documents[0].customerFields ?? {}).sort()).toEqual(Object.keys(details(source.base64).values).sort());
    const input = { documents: [{ ...source, customerDetails: details(source.base64) }] };
    const output = await transformPdfHeaders(input);
    expect(output.report.customerDetails?.[0]).toMatchObject({ id: source.id, sourceSha256: hash(source.base64), addedPages: 0 });
    expect(output.report.customerDetails?.[0].fields).toHaveLength(5);
    expect(output.report.customerDetails?.[0].fields.every(field => field.placement === "existing" && field.page === 1)).toBe(true);
    expect(output.files[0].pages).toBe(output.report.originals[0].pages);
    const text = extract(output.files)[0].join("\n");
    for (const value of Object.values(details(source.base64).values)) expect(text).toContain(value);
    for (const value of ["Original Customer Long", "Original Insurance Long", "Original Adjuster Long", "(301) 555-0198", "(301) 555-0199"]) expect(text).not.toContain(value);
    expect(text).toContain("VIN: 1HGCM82633A004352"); expect(text).toContain("Estimator: DO NOT CHANGE");
    expect(slots).toEqual(unchanged);
  }, 30_000);
  it("appends one explicit fallback page, returns every ordered document receipt, and isolates untouched outputs", async () => {
    const source = flexible.documents[0], untouched = { ...source, id: "untouched", filename: "Untouched.pdf" };
    const input = { documents: [{ ...source, customerDetails: details(source.base64), naming: naming(source.base64) }, untouched] };
    const unchanged = structuredClone(input), baseline = await transformPdfHeaders({ documents: [untouched] });
    const output = await transformPdfHeaders(input);
    expect(input).toEqual(unchanged);
    expect(output.report.customerDetails?.map(receipt => receipt.id)).toEqual([source.id, "untouched"]);
    expect(output.report.customerDetails?.[0]).toMatchObject({ addedPages: 1, sourceSha256: hash(source.base64), naming: { lastName: "Smith", vin8: "3A004352" } });
    expect(output.report.customerDetails?.[0].fields.every(field => field.placement === "details-page" && field.page === output.files[0].pages)).toBe(true);
    expect(output.report.customerDetails?.[1]).toEqual({ id: "untouched", sourceSha256: hash(untouched.base64), addedPages: 0, fields: [] });
    expect(output.files[0].filename).toBe(pdfCustomerFilename(input.documents[0]));
    expect(output.files[0].pages).toBe(output.report.originals[0].pages + 1);
    expect(output.files[1]).toEqual(baseline.files[0]);
    const last = extract(output.files)[0].at(-1)!;
    expect(last).toContain("Customer & Insurance Details"); expect(last).toContain(hash(source.base64));
    for (const value of Object.values(details(source.base64).values)) expect(last).toContain(value);
    expect(await transformPdfHeaders(input)).toEqual(output);
  }, 30_000);
  it("keeps naming-only bytes page counts and baseline omission behavior isolated", async () => {
    const source = flexible.documents[0], baseline = await transformPdfHeaders(flexible);
    expect(baseline.report).not.toHaveProperty("customerDetails");
    const output = await transformPdfHeaders({ documents: [{ ...source, naming: naming(source.base64) }] });
    expect(output.report.customerDetails?.[0]).toMatchObject({ fields: [], addedPages: 0, naming: { lastName: "Smith", vin8: "3A004352" } });
    expect(output.files[0].pages).toBe(baseline.files[0].pages);
    expect(output.files[0].filename).toBe("Smith_3A004352 - PartsList - Whip.pdf");
    expect(extract(output.files)).toEqual(extract(baseline.files));
  }, 30_000);
  it("preserves the exact approved punctuation-bearing last name in receipts while sanitizing filenames", async () => {
    const source = flexible.documents[0], lastName = "O'Neil / Review";
    const output = await transformPdfHeaders({ documents: [{ ...source, naming: naming(source.base64, lastName) }] });
    expect(output.report.customerDetails?.[0].naming).toEqual({ lastName, vin8: "3A004352" });
    expect(output.files[0].filename).toBe("O_Neil_Review_3A004352 - PartsList - Whip.pdf");
    const pair = await transformEstimateHeaders({ ...classic, naming: { estimate: naming(classic.estimate.base64, lastName) } });
    expect(pair.report.customerDetails?.[0].naming).toEqual({ lastName, vin8: "3A004352" });
    expect(pair.files[0].filename).toBe("O_Neil_Review_3A004352 - estimate - Whip.pdf");
  }, 30_000);
  it("preserves classic legacy warranty reduction, original receipts and untouched partner output", async () => {
    const unchanged = structuredClone(classic), baseline = await transformEstimateHeaders(classic);
    const output = await transformEstimateHeaders({ ...classic, customerDetails: { estimate: details(classic.estimate.base64) }, naming: { estimate: naming(classic.estimate.base64) } });
    expect(output.report.customerDetails?.map(receipt => receipt.id)).toEqual(["estimate", "imageReport"]);
    expect(output.report.customerDetails?.[0].addedPages).toBe(1);
    expect(output.files[0].pages).toBe(baseline.files[0].pages + 1);
    expect(output.files[0].filename).toBe("Smith_3A004352 - estimate - Whip.pdf");
    expect(output.report.originals).toEqual(baseline.report.originals);
    expect(output.files[1]).toEqual(baseline.files[1]);
    expect(extract(output.files)[0].at(-1)).toContain("Customer & Insurance Details");
    expect(classic).toEqual(unchanged);
  }, 30_000);
  it("binds both new approvals to the exact bytes before invoking an unavailable worker", async () => {
    const previous = process.env.ESTIMATE_HEADER_PYTHON;
    process.env.ESTIMATE_HEADER_PYTHON = "/nonexistent/synthetic-python";
    try {
      const source = flexible.documents[0];
      for (const key of ["customerDetails", "naming"] as const) {
        const approval = { ...(key === "customerDetails" ? details(source.base64) : naming(source.base64)), sourceSha256: "0".repeat(64) };
        await expect(transformPdfHeaders({ documents: [{ ...source, [key]: approval }] })).rejects.toThrow(/Source hash changed/);
        await expect(transformEstimateHeaders({ ...classic, [key]: { estimate: approval } })).rejects.toThrow(/Source hash changed/);
      }
    } finally { if (previous === undefined) delete process.env.ESTIMATE_HEADER_PYTHON; else process.env.ESTIMATE_HEADER_PYTHON = previous; }
  });
});

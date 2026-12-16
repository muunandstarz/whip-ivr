import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  defaultEstimateHeaderSettings,
  estimateHeaderSettingsSchema,
  estimateHeaderSwapInputSchema,
  type EstimateHeaderSwapInput,
} from "../shared/estimateHeaderSwap";
import { transformEstimateHeaders } from "./estimateHeaderSwap";

const blankDbEnv = {
  ...process.env,
  DATABASE_URL: "", DRIZZLE_DATABASE_URL: "", TEST_DATABASE_URL: "",
  MYSQL_URL: "", TIDB_DATABASE_URL: "", DB_URL: "",
};
const python = process.env.ESTIMATE_HEADER_PYTHON || "python3";
let fixture: EstimateHeaderSwapInput;

beforeAll(() => {
  fixture = JSON.parse(execFileSync(python, [resolve("server/pdf/estimate_header_swap_test.py"), "--fixture"], { env: blankDbEnv, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }));
});

describe("estimate header swap contract", () => {
  it("has mutable request settings, approved defaults and no logo option", () => {
    expect(estimateHeaderSettingsSchema.parse({})).toEqual(defaultEstimateHeaderSettings);
    expect(defaultEstimateHeaderSettings.addressLines).toEqual(["PO BOX 10622", "Rockville, MD 20850"]);
    expect(estimateHeaderSettingsSchema.parse({ companyName: "Klutch Claims" }).companyName).toBe("Klutch Claims");
    expect(estimateHeaderSettingsSchema.safeParse({ logoEnabled: true }).success).toBe(false);
    expect(estimateHeaderSettingsSchema.safeParse({ estimator: "Changed" }).success).toBe(false);
    expect(estimateHeaderSettingsSchema.safeParse({ addressLines: ["one"] }).success).toBe(false);
    expect(estimateHeaderSettingsSchema.safeParse({ phone: "new\nline" }).success).toBe(false);
  });

  it("accepts an optional free-edit per-run title without a forced default or global setting", () => {
    expect(estimateHeaderSwapInputSchema.parse(fixture)).not.toHaveProperty("documentTitle");
    expect(defaultEstimateHeaderSettings).not.toHaveProperty("documentTitle");
    expect(estimateHeaderSettingsSchema.safeParse({ documentTitle: "Supplement1" }).success).toBe(false);
    for (const documentTitle of ["Final Bill", "Estimate of Record", "Supplement1", "Supplement2", "Supplement3", "Custom Owner's Title / #4", "i".repeat(80)]) {
      expect(estimateHeaderSwapInputSchema.parse({ ...fixture, documentTitle }).documentTitle).toBe(documentTitle);
    }
    expect(estimateHeaderSwapInputSchema.parse({ ...fixture, documentTitle: "  Supplement1  " }).documentTitle).toBe("Supplement1");
  });

  it.each(["", " ", "bad\nline", "Final Bill\n", "Final Bill\r", "bad\tline", "bad\0line", "bad\x7fline", "Non-ASCII \u00e9", "W".repeat(81), null, 42, ["Final Bill"]])("rejects invalid per-run document title %j", documentTitle => {
    expect(estimateHeaderSwapInputSchema.safeParse({ ...fixture, documentTitle }).success).toBe(false);
  });

  it("requires both actual canonical PDFs and safe filenames", async () => {
    expect(estimateHeaderSwapInputSchema.safeParse({ estimate: fixture.estimate }).success).toBe(false);
    for (const filename of ["../estimate.pdf", "folder/estimate.pdf", "C:\\estimate.pdf", "x\n.pdf", "estimate.png"])
      expect(estimateHeaderSwapInputSchema.safeParse({ ...fixture, estimate: { ...fixture.estimate, filename } }).success).toBe(false);
    await expect(transformEstimateHeaders({ ...fixture, estimate: { filename: "fake.pdf", base64: Buffer.from("Not a PDF").toString("base64") } })).rejects.toThrow("actual PDFs");
    await expect(transformEstimateHeaders({ ...fixture, estimate: { ...fixture.estimate, base64: `data:application/pdf;base64,${fixture.estimate.base64}` } })).rejects.toThrow();
  });
});

describe("bounded local native transformation", () => {
  it("returns a complete verified pair, immutable original hashes and deterministic fresh-process output", async () => {
    const unchanged = structuredClone(fixture);
    const first = await transformEstimateHeaders(fixture);
    const second = await transformEstimateHeaders(fixture);
    expect(fixture).toEqual(unchanged);
    expect(first).toEqual(second);
    expect(first.files.map(f => [f.kind, f.filename, f.pages])).toEqual([
      ["estimate", "estimate - Whip.pdf", 2], ["imageReport", "imageReport - Whip.pdf", 2],
    ]);
    expect(first.report.claimNumber).toBe("SYN-0000123");
    expect(first.report.numericVerified).toBe(true);
    expect(first.report.photosVerified).toBe(true);
    expect(first.report.removed.join(" ")).toContain("warranty-only");
    first.files.forEach(file => {
      const bytes = Buffer.from(file.base64, "base64");
      expect(bytes.length).toBe(file.size);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(file.sha256);
    });
    first.report.originals.forEach((file, index) => {
      const source = index ? fixture.imageReport : fixture.estimate;
      expect(file.sha256).toBe(createHash("sha256").update(Buffer.from(source.base64, "base64")).digest("hex"));
    });
  }, 30_000);

  it("accepts explicit claim/header overrides without changing shared defaults", async () => {
    const result = await transformEstimateHeaders({ ...fixture, claimNumber: "OVERRIDE-42", settings: { companyName: "Klutch Claims", addressLines: ["PO BOX 222", "Rockville, MD 20850"] } });
    expect(result.report.claimNumber).toBe("OVERRIDE-42");
    expect(defaultEstimateHeaderSettings.companyName).toBe("Whip Claims Management");
  }, 30_000);

  it("passes the per-run title through the real worker only to the estimate and preserves original receipts", async () => {
    const original = structuredClone(fixture);
    const extract = (files: { base64: string }[]) => JSON.parse(execFileSync(python, ["-c", "import base64,fitz,json,sys; files=json.load(sys.stdin); print(json.dumps([[p.get_text() for p in fitz.open(stream=base64.b64decode(f['base64']),filetype='pdf')] for f in files]))"], { input: JSON.stringify(files), env: blankDbEnv, encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 })) as string[][];
    const baseline = await transformEstimateHeaders(fixture);
    expect(extract(baseline.files)[0].every(page => page.includes("Final Bill") && !page.includes("Estimate of Record"))).toBe(true);
    for (const documentTitle of ["Estimate of Record", "Supplement2", "Owner Review #4 / Custom Title"]) {
      const result = await transformEstimateHeaders({ ...fixture, documentTitle });
      const [estimate, image] = extract(result.files);
      expect(estimate.every(page => page.includes(documentTitle) && !page.includes("Final Bill"))).toBe(true);
      expect(image.every(page => page.includes("Image Report") && !page.includes(documentTitle))).toBe(true);
      expect(result.files[1]).toEqual(baseline.files[1]);
      expect(result.report).toEqual(baseline.report);
    }
    await expect(transformEstimateHeaders({ ...fixture, documentTitle: "W".repeat(80) })).rejects.toThrow(/does not fit/);
    expect(fixture).toEqual(original);
    expect(defaultEstimateHeaderSettings).not.toHaveProperty("documentTitle");
  }, 30_000);

  it("accepts a complete ordinary claim override without truncating it or changing the original pair", async () => {
    const unchanged = structuredClone(fixture);
    const claimNumber = "RCK-13995-982000-462315";
    const result = await transformEstimateHeaders({ ...fixture, claimNumber });
    expect(result.report.claimNumber).toBe(claimNumber);
    expect(result.report.numericVerified).toBe(true);
    expect(result.report.photosVerified).toBe(true);
    expect(result.files.map(file => [file.kind, file.pages])).toEqual([["estimate", 2], ["imageReport", 2]]);
    expect(fixture).toEqual(unchanged);
    result.report.originals.forEach((file, index) => {
      const source = index ? fixture.imageReport : fixture.estimate;
      expect(file.sha256).toBe(createHash("sha256").update(Buffer.from(source.base64, "base64")).digest("hex"));
    });
  }, 30_000);

  it("refuses a missing/mismatched second PDF without returning a partial estimate", async () => {
    await expect(transformEstimateHeaders({ ...fixture, imageReport: fixture.estimate })).rejects.toThrow();
    await expect(transformEstimateHeaders({ ...fixture, settings: { companyName: "W".repeat(60) } })).rejects.toThrow(/fit/);
  }, 30_000);

  it("keeps a synthetic compact mixed warranty/totals page through the real service", async () => {
    const compact: EstimateHeaderSwapInput = JSON.parse(execFileSync(python, [resolve("server/pdf/estimate_header_swap_test.py"), "--fixture", "--compact"], { env: blankDbEnv, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }));
    const unchanged = structuredClone(compact);
    const result = await transformEstimateHeaders(compact);
    expect(compact).toEqual(unchanged);
    expect(result.files.map(file => file.pages)).toEqual([2, 2]);
    expect(result.report.originals.map(file => file.pages)).toEqual([2, 2]);
    expect(result.report.claimNumber).toBe("TEST-123456789-00042");
    expect(result.report.removed.join(" ")).toContain("protected totals/version retained");
    expect(result.report.removed.join(" ")).not.toContain("entire warranty-only");
    const overridden = await transformEstimateHeaders({ ...compact, claimNumber: "OVERRIDE-42" });
    expect(overridden.report.claimNumber).toBe("OVERRIDE-42");
  }, 30_000);

  it("bounds concurrency rather than accumulating an unbounded queue", async () => {
    const first = transformEstimateHeaders(fixture);
    const second = transformEstimateHeaders(fixture);
    await expect(transformEstimateHeaders(fixture)).rejects.toThrow("busy");
    await Promise.all([first, second]);
  }, 30_000);

  it("runs persistent native synthetic adverse/preservation tests", () => {
    expect(() => execFileSync(python, [resolve("server/pdf/estimate_header_swap_test.py"), "-v"], { env: blankDbEnv, encoding: "utf8", timeout: 45_000, maxBuffer: 1024 * 1024 })).not.toThrow();
  }, 50_000);
});

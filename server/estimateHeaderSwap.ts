import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pdfCustomerFilename, validatePdfCustomerReceipts } from "../shared/pdfCustomerDetails";
import {
  ESTIMATE_HEADER_MAX_PDF_BYTES,
  ESTIMATE_HEADER_MAX_TOTAL_BYTES,
  estimateHeaderSwapInputSchema,
  estimateHeaderSwapOutputSchema,
  ESTIMATE_HEADER_MAX_OUTPUT_BYTES,
  type EstimateHeaderSwapInput,
  type EstimateHeaderSwapOutput,
} from "../shared/estimateHeaderSwap";

const MAX_WORKERS = 2;
const TIMEOUT_MS = 75_000;
const MAX_STDOUT_BYTES = 96 * 1024 * 1024;
let activeWorkers = 0;
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const DIAGNOSTIC_PREFIX = "HEADER_SWAP_DIAGNOSTIC: ";
const SAFE_VERSION = /^(?:unknown|\d{1,3}\.\d{1,3}(?:\.\d{1,3})?)$/;
const SAFE_FUNCTIONS = new Set([
  "main", "transform", "native_runtime", "validate_input", "fonts", "open_pdf",
  "estimate_plans", "compact_estimate_plans", "warranty_only", "image_plans",
  "apply", "finalize", "shift_native", "forbidden_check", "write_text", "require",
  "rect", "anchor", "baseline", "row", "wrapped_claim", "spans", "chars", "photos",
  "verify_chars", "verify_photos", "digest",
]);

export type EstimateHeaderSwapDiagnostic = {
  schema: 1;
  exceptionType: "unknown" | "native";
  pythonVersion: string;
  pymupdfVersion: string;
  mupdfVersion: string;
  frames: Array<{ function: string; line: number }>;
};

/** Strict parser: diagnostics are telemetry only and can never carry worker input/output data. */
export function parseEstimateHeaderSwapDiagnostic(line: string): EstimateHeaderSwapDiagnostic | undefined {
  if (!line.startsWith(DIAGNOSTIC_PREFIX) || line.length > 4096) return undefined;
  let value: unknown;
  try { value = JSON.parse(line.slice(DIAGNOSTIC_PREFIX.length)); } catch { return undefined; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  if (keys.join(",") !== "exceptionType,frames,mupdfVersion,pymupdfVersion,pythonVersion,schema") return undefined;
  if (record.schema !== 1 || (record.exceptionType !== "unknown" && record.exceptionType !== "native")) return undefined;
  if (![record.pythonVersion, record.pymupdfVersion, record.mupdfVersion].every(v => typeof v === "string" && v.length <= 32 && SAFE_VERSION.test(v))) return undefined;
  if (!Array.isArray(record.frames) || record.frames.length > 8) return undefined;
  const frames = [] as Array<{ function: string; line: number }>;
  for (const frame of record.frames) {
    if (!frame || typeof frame !== "object" || Array.isArray(frame)) return undefined;
    const frameRecord = frame as Record<string, unknown>;
    if (Object.keys(frameRecord).sort().join(",") !== "function,line") return undefined;
    if (typeof frameRecord.function !== "string" || frameRecord.function.length > 40 || !SAFE_FUNCTIONS.has(frameRecord.function)) return undefined;
    if (typeof frameRecord.line !== "number" || !Number.isInteger(frameRecord.line) || frameRecord.line < 1 || frameRecord.line > 10000) return undefined;
    frames.push({ function: frameRecord.function, line: frameRecord.line });
  }
  return {
    schema: 1,
    exceptionType: record.exceptionType,
    pythonVersion: record.pythonVersion as string,
    pymupdfVersion: record.pymupdfVersion as string,
    mupdfVersion: record.mupdfVersion as string,
    frames,
  };
}

function workerSourceSha(script: string): string | undefined {
  try {
    const source = readFileSync(script);
    if (source.length > 512 * 1024) return undefined;
    return sha256(source);
  } catch { return undefined; }
}

/** Pure bytes-in/bytes-out: never stores, overwrites, uploads or signs any document.
 * The caller retains original base64 bytes and persists the receipt with actor/time.
 * Runtime requires a native PyMuPDF Python and DejaVu Sans Condensed fonts.
 */
export async function transformEstimateHeaders(input: EstimateHeaderSwapInput): Promise<EstimateHeaderSwapOutput> {
  const parsed = estimateHeaderSwapInputSchema.parse(input);
  const originals = [parsed.estimate, parsed.imageReport].map(file => {
    const bytes = Buffer.from(file.base64, "base64");
    if (bytes.toString("base64") !== file.base64 || !bytes.subarray(0, 5).equals(Buffer.from("%PDF-")))
      throw new Error("Estimate header swap requires canonical base64 containing actual PDFs.");
    if (!bytes.length || bytes.length > ESTIMATE_HEADER_MAX_PDF_BYTES)
      throw new Error("Estimate header swap PDF exceeds the 20 MiB limit.");
    return { filename: file.filename, size: bytes.length, sha256: sha256(bytes) };
  });
  (["estimate", "imageReport"] as const).forEach((kind, index) => {
    if ([parsed.customerDetails?.[kind], parsed.naming?.[kind]].some(value => value && value.sourceSha256 !== originals[index].sha256)) throw new Error("Source hash changed; review these exact PDF bytes again.");
  });
  if (originals.reduce((total, file) => total + file.size, 0) > ESTIMATE_HEADER_MAX_TOTAL_BYTES)
    throw new Error("Estimate header swap uploads exceed the 30 MiB combined limit.");
  if (activeWorkers >= MAX_WORKERS) throw new Error("Estimate header swap is busy; retry when a current run completes.");
  const candidates = [resolve(process.cwd(), "server/pdf/estimate_header_swap.py"), resolve(dirname(fileURLToPath(import.meta.url)), "pdf/estimate_header_swap.py")];
  const script = candidates.find(existsSync);
  if (!script) throw new Error("Estimate header swap local Python processor is not installed.");
  activeWorkers++;
  try {
    const raw = await new Promise<string>((fulfill, reject) => {
      // Deliberately do not pass application secrets, database URLs or provider tokens.
      const env: NodeJS.ProcessEnv = {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        LANG: "C.UTF-8",
        PYTHONUNBUFFERED: "1",
        DATABASE_URL: "", DRIZZLE_DATABASE_URL: "", TEST_DATABASE_URL: "",
        MYSQL_URL: "", TIDB_DATABASE_URL: "", DB_URL: "",
      };
      if (process.env.ESTIMATE_HEADER_FONT_DIR) env.ESTIMATE_HEADER_FONT_DIR = process.env.ESTIMATE_HEADER_FONT_DIR;
      const child = spawn(process.env.ESTIMATE_HEADER_PYTHON || "python3", [script], { env, stdio: ["pipe", "pipe", "pipe"], shell: false });
      const chunks: Buffer[] = [];
      let size = 0, stderr = "", settled = false;
      const finish = (error?: Error, value?: string) => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (error) { child.kill("SIGKILL"); reject(error); } else fulfill(value!);
      };
      const timer = setTimeout(() => finish(new Error("Estimate header swap timed out; no output was released.")), TIMEOUT_MS);
      child.stdout.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_STDOUT_BYTES) finish(new Error("Estimate header swap output exceeded its safety limit."));
        else chunks.push(chunk);
      });
      child.stderr.on("data", (chunk: Buffer) => { if (stderr.length < 8192) stderr += chunk.toString("utf8").slice(0, 8192 - stderr.length); });
      child.on("error", () => finish(new Error("Estimate header swap Python runtime is unavailable.")));
      child.stdin.on("error", () => { /* Process close reports failure without leaking payloads. */ });
      child.on("close", code => {
        if (code !== 0) {
          const diagnosticLine = stderr.split("\n").find(line => line.startsWith(DIAGNOSTIC_PREFIX));
          const diagnostic = diagnosticLine && parseEstimateHeaderSwapDiagnostic(diagnosticLine);
          if (diagnostic) {
            const sourceSha = workerSourceSha(script);
            console.error("[EstimateHeaderSwap]", JSON.stringify({ diagnostic, ...(sourceSha ? { workerSourceSha256: sourceSha } : {}) }));
          }
          const message = stderr.split("\n").find(line => line.startsWith("HEADER_SWAP_ERROR: "))?.slice(19);
          finish(new Error(message || "Estimate header swap failed; native PyMuPDF and DejaVu fonts are required. No output was released."));
        } else finish(undefined, Buffer.concat(chunks).toString("utf8"));
      });
      child.stdin.end(JSON.stringify(parsed));
    });
    const output = estimateHeaderSwapOutputSchema.parse(JSON.parse(raw));
    validateEstimateHeaderSwapResult(parsed, output);
    return output;
  } finally {
    activeWorkers--;
  }
}

export function estimateHeaderExpectedFilename(source: { filename: string }, naming?: { lastName: string; vin: string }): string {
  return naming ? pdfCustomerFilename({ ...source, naming }) : source.filename.slice(0, -4) + " - Whip.pdf";
}
export function estimateHeaderRemovedPages(report: EstimateHeaderSwapOutput["report"]): number {
  return report.removed.filter(value => /^Estimate page \d+: entire warranty-only page and Customer Total\/Received\/Balance billing block$/.test(value)).length;
}
/** Full validation precedes every storage write, including injected transforms. */
export function validateEstimateHeaderSwapResult(input: EstimateHeaderSwapInput, output: EstimateHeaderSwapOutput): void {
  const parsed = estimateHeaderSwapInputSchema.parse(input), kinds = ["estimate", "imageReport"] as const;
  if (!output.report.customerDetails && output.report.protectedVerified !== undefined) throw new Error("Unexpected customer protection receipt on a legacy response.");
  if (output.report.customerDetails && output.report.protectedVerified !== true) throw new Error("Customer updates require verified protected content.");
  if (output.files.length !== 2 || output.report.originals.length !== 2 || output.report.originals[0].pages > 50 || output.report.originals[1].pages > 100
    || output.report.originals.some(file => file.size > ESTIMATE_HEADER_MAX_PDF_BYTES) || output.report.originals.reduce((sum, file) => sum + file.size, 0) > ESTIMATE_HEADER_MAX_TOTAL_BYTES
    || output.report.originals.reduce((sum, file) => sum + file.pages, 0) > 150 || output.files.reduce((sum, file) => sum + file.pages, 0) > 150
    || output.files.reduce((sum, file) => sum + file.size, 0) > ESTIMATE_HEADER_MAX_OUTPUT_BYTES) throw new Error("Estimate header swap page or size receipt mismatch.");
  const removedPages = estimateHeaderRemovedPages(output.report);
  if (removedPages > 1) throw new Error("Estimate header swap warranty reduction receipt mismatch.");
  validatePdfCustomerReceipts(kinds.map((id, index) => ({ id, sha256: output.report.originals[index].sha256, customerDetails: parsed.customerDetails?.[id], naming: parsed.naming?.[id] })), output.files, output.report.customerDetails);
  kinds.forEach((kind, index) => {
    const source = parsed[kind], original = output.report.originals[index], file = output.files[index];
    const bytes = Buffer.from(source.base64, "base64"), result = Buffer.from(file.base64, "base64");
    try {
      const sourceHash = sha256(bytes);
      if (original.filename !== source.filename || original.size !== bytes.length || original.sha256 !== sourceHash || bytes.toString("base64") !== source.base64 || !bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))) throw new Error("The original PDF changed; original receipt mismatch. Nothing was saved.");
      if (file.kind !== kind || file.filename !== estimateHeaderExpectedFilename(source, parsed.naming?.[kind])
        || file.pages !== original.pages - (index === 0 ? removedPages : 0) + (output.report.customerDetails?.[index].addedPages ?? 0)
        || result.toString("base64") !== file.base64 || result.length !== file.size || sha256(result) !== file.sha256 || !result.subarray(0, 5).equals(Buffer.from("%PDF-"))) throw new Error("Estimate header swap output PDF receipt mismatch; no output was released.");
      if ([parsed.customerDetails?.[kind], parsed.naming?.[kind]].some(value => value && value.sourceSha256 !== sourceHash)) throw new Error("Source hash changed; review these exact PDF bytes again.");
    } finally { bytes.fill(0); result.fill(0); }
  });
}

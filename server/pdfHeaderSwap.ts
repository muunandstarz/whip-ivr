import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ESTIMATE_HEADER_MAX_PDF_BYTES, ESTIMATE_HEADER_MAX_OUTPUT_BYTES } from "../shared/estimateHeaderSwap";
import { pdfCustomerFilename, validatePdfCustomerReceipts } from "../shared/pdfCustomerDetails";
import {
  pdfHeaderSwapInputSchema, pdfHeaderAnalysisSchema, pdfHeaderSwapOutputSchema,
  PDF_HEADER_MAX_TOTAL_BYTES, PDF_HEADER_MAX_TOTAL_PAGES,
  type PdfHeaderSwapInput, type PdfHeaderAnalysis, type PdfHeaderSwapOutput,
} from "../shared/pdfHeaderSwap";

const MAX_WORKERS = 2;
const TIMEOUT_MS = 75_000;
const MAX_STDOUT_BYTES = 96 * 1024 * 1024;
let activeWorkers = 0;
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const failure = "PDF header processing failed; no output was released.";

type Receipt = { id: string; filename: string; sha256: string; size: number; pages: number };

/** Offline bytes-in/bytes-out. Originals remain the caller's exact bytes.
 * No storage, signing, database, provider or credential access is performed.
 */
async function run(operation: "analyze" | "transform", input: PdfHeaderSwapInput) {
  const validation = pdfHeaderSwapInputSchema.safeParse(input);
  if (!validation.success)
    throw new Error("Invalid PDF header request. Check bounded PDF uploads, unique IDs, settings and reviewed page selections.");
  const parsed = validation.data;
  const originals = parsed.documents.map(document => {
    const bytes = Buffer.from(document.base64, "base64");
    if (bytes.toString("base64") !== document.base64 || !bytes.subarray(0, 5).equals(Buffer.from("%PDF-")))
      throw new Error("PDF header processing requires canonical base64 containing actual PDFs.");
    if (!bytes.length || bytes.length > ESTIMATE_HEADER_MAX_PDF_BYTES)
      throw new Error("PDF exceeds the 20 MiB input limit.");
    const hash = sha256(bytes);
    if (document.selection && document.selection.sourceSha256 !== hash)
      throw new Error("Source hash changed; analyze and review these PDF bytes again.");
    if ([document.customerDetails, document.naming].some(value => value && value.sourceSha256 !== hash))
      throw new Error("Source hash changed; review these exact PDF bytes again.");
    return { id: document.id, filename: document.filename, sha256: hash, size: bytes.length };
  });
  if (originals.reduce((sum, item) => sum + item.size, 0) > PDF_HEADER_MAX_TOTAL_BYTES)
    throw new Error("Combined PDF uploads exceed 30 MiB.");
  if (activeWorkers >= MAX_WORKERS) throw new Error("PDF header processing is busy; retry when a current run completes.");
  const script = [resolve(process.cwd(), "server/pdf/pdf_header_swap.py"), resolve(dirname(fileURLToPath(import.meta.url)), "pdf/pdf_header_swap.py")].find(existsSync);
  if (!script) throw new Error("Local PDF header Python processor is not installed.");
  activeWorkers++;
  try {
    const raw = await new Promise<string>((fulfill, reject) => {
      // Allowlist only. Never spread process.env into a document subprocess.
      const env: NodeJS.ProcessEnv = {
        PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C.UTF-8", PYTHONUNBUFFERED: "1",
        DATABASE_URL: "", DRIZZLE_DATABASE_URL: "", TEST_DATABASE_URL: "",
        MYSQL_URL: "", TIDB_DATABASE_URL: "", DB_URL: "",
      };
      if (process.env.ESTIMATE_HEADER_FONT_DIR) env.ESTIMATE_HEADER_FONT_DIR = process.env.ESTIMATE_HEADER_FONT_DIR;
      const child = spawn(process.env.ESTIMATE_HEADER_PYTHON || "python3", [script], { env, stdio: ["pipe", "pipe", "pipe"], shell: false });
      const chunks: Buffer[] = [];
      let size = 0, stderr = "", settled = false;
      const finish = (error?: Error, value?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) { child.kill("SIGKILL"); reject(error); }
        else fulfill(value!);
      };
      const timer = setTimeout(() => finish(new Error("PDF header processing timed out; no output was released.")), TIMEOUT_MS);
      child.stdout.on("data", (chunk: Buffer) => {
        if (settled) return;
        size += chunk.length;
        if (size > MAX_STDOUT_BYTES) finish(new Error("PDF header processing output exceeded its safety limit."));
        else chunks.push(chunk);
      });
      child.stderr.on("data", (chunk: Buffer) => { if (stderr.length < 8192) stderr += chunk.toString("utf8").slice(0, 8192 - stderr.length); });
      child.on("error", () => finish(new Error("PDF header Python runtime is unavailable.")));
      child.stdin.on("error", () => { /* Close reports failure; never expose the payload. */ });
      child.on("close", code => {
        if (code !== 0) {
          const line = stderr.split("\n").find(value => value.startsWith("PDF_HEADER_SWAP_ERROR: "));
          const message = line?.slice("PDF_HEADER_SWAP_ERROR: ".length, "PDF_HEADER_SWAP_ERROR: ".length + 300);
          finish(new Error(message && /^[\x20-\x7e]+$/.test(message) ? message : failure));
        } else finish(undefined, Buffer.concat(chunks).toString("utf8"));
      });
      child.stdin.end(JSON.stringify({ operation, ...parsed }));
    });
    let result: unknown;
    try { result = JSON.parse(raw); } catch { throw new Error(failure); }
    const checkOriginals = (receipts: Receipt[]) => {
      if (receipts.length !== originals.length || receipts.reduce((sum, item) => sum + item.pages, 0) > PDF_HEADER_MAX_TOTAL_PAGES)
        throw new Error("PDF original count or total pages mismatch; no output was released.");
      receipts.forEach((receipt, index) => {
        const original = originals[index];
        if (receipt.id !== original.id || receipt.filename !== original.filename || receipt.size !== original.size || receipt.sha256 !== original.sha256)
          throw new Error("PDF original receipt mismatch; no output was released.");
        const selected = parsed.documents[index].selection;
        if (selected && (selected.pages.length !== receipt.pages || selected.pages.some(page => page.page > receipt.pages)))
          throw new Error("Select every source page exactly once; use null for pages with no header.");
      });
    };
    if (operation === "analyze") {
      const validated = pdfHeaderAnalysisSchema.safeParse(result);
      if (!validated.success) throw new Error(failure);
      const analysis = validated.data;
      checkOriginals(analysis.documents);
      analysis.documents.forEach(document => {
        const pages = new Set(document.suggestions.map(suggestion => suggestion.page));
        if (pages.size !== document.pages || document.suggestions.length !== document.pages || Array.from(pages).some(page => page > document.pages)
          || (!document.recognized && document.suggestions.some(suggestion => suggestion.rect !== null))
          || (document.recognized && !document.suggestions.some(suggestion => suggestion.rect !== null)))
          throw new Error("Invalid PDF header analysis suggestions; no output was released.");
      });
      return analysis;
    }
    const validated = pdfHeaderSwapOutputSchema.safeParse(result);
    if (!validated.success) throw new Error(failure);
    const output = validated.data;
    checkOriginals(output.report.originals);
    if (output.files.length !== originals.length || output.files.reduce((sum, file) => sum + file.size, 0) > ESTIMATE_HEADER_MAX_OUTPUT_BYTES)
      throw new Error("PDF output count or size mismatch; no output was released.");
    validatePdfHeaderSwapResult(parsed, output);
    return output;
  } finally {
    activeWorkers--;
  }
}

export async function analyzePdfHeaders(input: PdfHeaderSwapInput): Promise<PdfHeaderAnalysis> {
  return await run("analyze", input) as PdfHeaderAnalysis;
}

export async function transformPdfHeaders(input: PdfHeaderSwapInput): Promise<PdfHeaderSwapOutput> {
  return await run("transform", input) as PdfHeaderSwapOutput;
}

/** Re-run all source, customer, name, byte and page guards even for injected storage transforms. */
export function validatePdfHeaderSwapResult(input: PdfHeaderSwapInput, output: PdfHeaderSwapOutput): void {
  const parsed = pdfHeaderSwapInputSchema.parse(input);
  if (output.files.length !== parsed.documents.length || output.report.originals.length !== parsed.documents.length
    || output.report.originals.reduce((sum, file) => sum + file.pages, 0) > PDF_HEADER_MAX_TOTAL_PAGES
    || output.files.reduce((sum, file) => sum + file.pages, 0) > PDF_HEADER_MAX_TOTAL_PAGES
    || output.files.reduce((sum, file) => sum + file.size, 0) > ESTIMATE_HEADER_MAX_OUTPUT_BYTES) throw new Error("PDF count or total page/size receipt mismatch.");
  validatePdfCustomerReceipts(parsed.documents.map((source, index) => ({ ...source, sha256: output.report.originals[index].sha256 })), output.files, output.report.customerDetails);
  parsed.documents.forEach((source, index) => {
    const original = output.report.originals[index], file = output.files[index];
    const bytes = Buffer.from(source.base64, "base64"), result = Buffer.from(file.base64, "base64");
    try {
      const sourceHash = sha256(bytes), added = output.report.customerDetails?.[index].addedPages ?? 0;
      if (original.id !== source.id || original.filename !== source.filename || original.size !== bytes.length || original.sha256 !== sourceHash
        || file.id !== source.id || file.filename !== pdfCustomerFilename(source) || file.pages !== original.pages + added
        || bytes.toString("base64") !== source.base64 || !bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))
        || result.toString("base64") !== file.base64 || result.length !== file.size || sha256(result) !== file.sha256 || !result.subarray(0, 5).equals(Buffer.from("%PDF-"))
        || [source.selection, source.customerDetails, source.naming].some(value => value && value.sourceSha256 !== sourceHash)
        || (source.selection && (source.selection.pages.length !== original.pages || source.selection.pages.some(page => page.page > original.pages)))) throw new Error("PDF output or original receipt mismatch; no output was released.");
    } finally { bytes.fill(0); result.fill(0); }
  });
}

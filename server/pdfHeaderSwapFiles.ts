import { createHash, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { docgenDrafts } from "../drizzle/schema";
import { getDb } from "./db";
import { storagePut, storageGetSignedUrl } from "./storage";
import { transformPdfHeaders, validatePdfHeaderSwapResult } from "./pdfHeaderSwap";
import { HEADER_SWAP_TAB } from "./estimateHeaderSwapFiles";
import { pdfHeaderSwapOutputSchema, savePdfHeaderSwapSchema, type PdfHeaderSwapOutput } from "../shared/pdfHeaderSwap";
import { pdfCustomerFilename, validatePdfCustomerSavedReceipts } from "../shared/pdfCustomerDetails";

type Actor = { id: number; role: string; name?: string | null; email?: string | null };
export type PdfHeaderSwapRow = { id: number; userId: number; tabKey: string; status: string; formData: unknown; createdAt: Date };
const keySchema = z.string().min(1).max(300);
const outputInfoSchema = pdfHeaderSwapOutputSchema.shape.files.element.omit({ base64: true }).extend({ storageKey: keySchema }).strict();
const originalInfoSchema = pdfHeaderSwapOutputSchema.shape.report.shape.originals.element.extend({ storageKey: keySchema, filename: z.string().min(5).max(180).regex(/^[^/\\\x00-\x1f\x7f]+\.pdf$/i) }).strict();
const savedSchema = z.object({
  version: z.literal(2), createdAt: z.string().datetime(), createdBy: z.object({ id: z.number().int().positive(), name: z.string().nullable() }).strict(),
  report: pdfHeaderSwapOutputSchema.shape.report.omit({ customerDetails: true }).strict(), files: z.array(outputInfoSchema).min(1).max(6), originals: z.array(originalInfoSchema).min(1).max(6),
}).strict();
const savedCustomerSchema = savedSchema.extend({ version: z.literal(3), report: pdfHeaderSwapOutputSchema.shape.report.extend({ customerDetails: pdfHeaderSwapOutputSchema.shape.report.shape.customerDetails.unwrap() }).strict() }).strict();
export type SavedPdfHeaderSwap = z.infer<typeof savedSchema> | z.infer<typeof savedCustomerSchema>;
export type PdfHeaderSwapFileDependencies = {
  transform: typeof transformPdfHeaders;
  put: typeof storagePut;
  sign: (key: string) => Promise<string>;
  insert: (actor: Actor, record: SavedPdfHeaderSwap) => Promise<number>;
  list: (userId: number) => Promise<PdfHeaderSwapRow[]>;
  find: (userId: number, id: number) => Promise<PdfHeaderSwapRow | undefined>;
  now: () => Date;
};
const fail = (message: string) => new TRPCError({ code: "PRECONDITION_FAILED", message });
const conflict = () => new TRPCError({ code: "CONFLICT", message: "The current PDF receipts changed. Generate and review the current documents before saving." });
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
function matchesStoredPdfKey(key: string, expected: string): boolean {
  // storagePut adds exactly one lowercase 8-hex suffix; old fixtures omit it.
  return key.replace(/_[a-f0-9]{8}(?=\.pdf$)/, "") === expected;
}
function checkedBytes(base64: string, receipt: { size: number; sha256: string }) {
  const bytes = Buffer.from(base64, "base64");
  if (bytes.toString("base64") !== base64 || bytes.length !== receipt.size || sha(bytes) !== receipt.sha256 || bytes.subarray(0, 5).toString() !== "%PDF-") { bytes.fill(0); throw conflict(); }
  return bytes;
}
function readRecord(row: PdfHeaderSwapRow, actor: Actor): SavedPdfHeaderSwap {
  if (row.userId !== actor.id || row.tabKey !== HEADER_SWAP_TAB || row.status !== "finalized") throw new TRPCError({ code: "NOT_FOUND", message: "This saved PDF run is not available to your account." });
  const version = (row.formData as { version?: unknown } | null)?.version;
  const parsed = (version === 3 ? savedCustomerSchema : savedSchema).safeParse(row.formData);
  if (!parsed.success || parsed.data.createdBy.id !== actor.id) throw fail("The saved PDF receipt is incomplete. No download links were released.");
  const record = parsed.data;
  const receipts = record.version === 3 ? record.report.customerDetails : undefined;
  try { validatePdfCustomerSavedReceipts(record.originals, record.files, receipts); } catch { throw fail("The saved customer PDF receipt could not be verified."); }
  if (record.files.length !== record.originals.length || record.originals.length !== record.report.originals.length || new Set(record.files.map(file => file.id)).size !== record.files.length) throw fail("The saved PDF order or receipt could not be verified.");
  for (let index = 0; index < record.files.length; index++) {
    const file = record.files[index], original = record.originals[index], report = record.report.originals[index];
    const naming = receipts?.[index].naming;
    if (file.id !== original.id || file.pages !== original.pages + (receipts?.[index].addedPages ?? 0) || file.filename !== pdfCustomerFilename({ filename: original.filename, naming: naming && { lastName: naming.lastName, vin: naming.vin8 } }) || original.id !== report.id || original.filename !== report.filename || original.sha256 !== report.sha256 || original.size !== report.size || original.pages !== report.pages) throw fail("The saved PDF order or original receipt could not be verified.");
  }
  const keys = [...record.files, ...record.originals].map(file => file.storageKey);
  if (new Set(keys).size !== keys.length || keys.some(key => !key.startsWith(`private/docgen-header-swap/${actor.id}/`) || !/^private\/docgen-header-swap\/\d+\/[a-f0-9-]+\/(?:original|output)-\d+(?:_[a-f0-9]{8})?\.pdf$/.test(key))) throw fail("The private saved PDF receipt could not be verified.");
  const prefix = record.originals[0].storageKey.slice(0, record.originals[0].storageKey.lastIndexOf("/"));
  for (let index = 0; index < record.files.length; index++) {
    if (!matchesStoredPdfKey(record.originals[index].storageKey, `${prefix}/original-${index}.pdf`) || !matchesStoredPdfKey(record.files[index].storageKey, `${prefix}/output-${index}.pdf`)) throw fail("The private saved PDF order receipt could not be verified.");
  }
  if (record.originals.reduce((sum, file) => sum + file.size, 0) > 30 * 1024 * 1024 || record.files.reduce((sum, file) => sum + file.size, 0) > 40 * 1024 * 1024 || record.originals.reduce((sum, file) => sum + file.pages, 0) > 150 || record.files.reduce((sum, file) => sum + file.pages, 0) > 150) throw fail("The saved PDF run exceeds its receipt limits.");
  return record;
}
function metadata(record: SavedPdfHeaderSwap) {
  return { version: record.version, createdAt: record.createdAt, report: record.report, files: record.files.map(({ storageKey: _key, ...file }) => file) };
}
export function createPdfHeaderSwapFilesService(deps: PdfHeaderSwapFileDependencies) {
  return {
    async save(actor: Actor, raw: z.input<typeof savePdfHeaderSwapSchema>) {
      const request = savePdfHeaderSwapSchema.parse(raw);
      const result: PdfHeaderSwapOutput = pdfHeaderSwapOutputSchema.parse(await deps.transform(request.input));
      const ids = request.input.documents.map(document => document.id);
      if (result.files.length !== ids.length || result.report.originals.length !== ids.length || Object.keys(request.expectedHashes).length !== ids.length) throw conflict();
      const originals: Buffer[] = [], outputs: Buffer[] = [];
      try {
        try { validatePdfHeaderSwapResult(request.input, result); } catch { throw conflict(); }
        // Verify the ENTIRE run before any private storage or finalized index write.
        for (let index = 0; index < ids.length; index++) {
          const source = request.input.documents[index], original = result.report.originals[index], file = result.files[index];
          if (original.id !== source.id || file.id !== source.id || original.filename !== source.filename || request.expectedHashes[source.id] !== file.sha256) throw conflict();
          originals.push(checkedBytes(source.base64, original));
          outputs.push(checkedBytes(file.base64, file));
        }
        const prefix = `private/docgen-header-swap/${actor.id}/${randomUUID()}`;
        const storedOriginals: SavedPdfHeaderSwap["originals"] = [], storedFiles: SavedPdfHeaderSwap["files"] = [];
        for (let index = 0; index < ids.length; index++) {
          const originalPut = await deps.put(`${prefix}/original-${index}.pdf`, originals[index], "application/pdf");
          if (!matchesStoredPdfKey(originalPut.key, `${prefix}/original-${index}.pdf`)) throw fail("The private saved PDF receipt could not be verified.");
          storedOriginals.push({ ...result.report.originals[index], storageKey: originalPut.key });
          const outputPut = await deps.put(`${prefix}/output-${index}.pdf`, outputs[index], "application/pdf");
          if (!matchesStoredPdfKey(outputPut.key, `${prefix}/output-${index}.pdf`)) throw fail("The private saved PDF receipt could not be verified.");
          const { base64: _base64, ...info } = result.files[index];
          storedFiles.push({ ...info, storageKey: outputPut.key });
        }
        const common = { createdAt: deps.now().toISOString(), createdBy: { id: actor.id, name: actor.name ?? actor.email ?? null }, files: storedFiles, originals: storedOriginals };
        const record: SavedPdfHeaderSwap = result.report.customerDetails ? { ...common, version: 3, report: { ...result.report, customerDetails: result.report.customerDetails } } : { ...common, version: 2, report: result.report };
        // Check returned storage keys before an index can make the run visible.
        readRecord({ id: 1, userId: actor.id, tabKey: HEADER_SWAP_TAB, status: "finalized", formData: record, createdAt: deps.now() }, actor);
        const id = await deps.insert(actor, record);
        if (!Number.isSafeInteger(id) || id <= 0) throw fail("The saved index response could not be confirmed. Refresh saved files before trying again.");
        return { id, status: "saved_to_claims_desk" as const };
      } finally { originals.forEach(bytes => bytes.fill(0)); outputs.forEach(bytes => bytes.fill(0)); }
    },
    async list(actor: Actor) {
      const rows = await deps.list(actor.id);
      return rows.filter(row => [2, 3].includes((row.formData as { version?: number } | null)?.version ?? 0)).map(row => ({ id: row.id, ...metadata(readRecord(row, actor)) }));
    },
    async open(actor: Actor, id: number) {
      const row = await deps.find(actor.id, id);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "The saved PDF run was not found." });
      const record = readRecord(row, actor);
      // Validate owner, every receipt and every key BEFORE issuing ANY capability.
      const originals = await Promise.all(record.originals.map(async ({ storageKey, ...file }) => ({ ...file, url: await deps.sign(storageKey) })));
      const files = await Promise.all(record.files.map(async ({ storageKey, ...file }) => ({ ...file, url: await deps.sign(storageKey) })));
      return { id, ...metadata(record), originals, files };
    },
  };
}
async function database() {
  const db = await getDb();
  if (!db) throw fail("Saved PDF files are temporarily unavailable. Your current originals and reviewed PDFs are retained.");
  return db;
}
export const pdfHeaderSwapFilesService = createPdfHeaderSwapFilesService({
  transform: transformPdfHeaders, put: storagePut, sign: key => storageGetSignedUrl(key, 300), now: () => new Date(),
  async insert(actor, record) {
    const db = await database();
    const result = await db.insert(docgenDrafts).values({ userId: actor.id, tabKey: HEADER_SWAP_TAB, tabLabel: "PDF Header Swap", claimNumber: null, status: "finalized", formData: record });
    return Number(result[0].insertId);
  },
  async list(userId) {
    const db = await database();
    return db.select().from(docgenDrafts).where(and(eq(docgenDrafts.userId, userId), eq(docgenDrafts.tabKey, HEADER_SWAP_TAB), eq(docgenDrafts.status, "finalized"))).orderBy(desc(docgenDrafts.createdAt)).limit(50);
  },
  async find(userId, id) {
    const db = await database();
    return (await db.select().from(docgenDrafts).where(and(eq(docgenDrafts.userId, userId), eq(docgenDrafts.id, id), eq(docgenDrafts.tabKey, HEADER_SWAP_TAB), eq(docgenDrafts.status, "finalized"))).limit(1))[0];
  },
});

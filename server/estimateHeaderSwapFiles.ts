import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, like } from "drizzle-orm";
import { z } from "zod";
import { docgenDrafts, mailSettings } from "../drizzle/schema";
import { getDb } from "./db";
import { storagePut, storageGetSignedUrl } from "./storage";
import { transformEstimateHeaders, validateEstimateHeaderSwapResult, estimateHeaderExpectedFilename, estimateHeaderRemovedPages } from "./estimateHeaderSwap";
import { defaultEstimateHeaderSettings, estimateHeaderSettingsSchema, estimateHeaderSwapInputSchema, estimateHeaderSwapOutputSchema, type EstimateHeaderSettings } from "../shared/estimateHeaderSwap";
import { validatePdfCustomerSavedReceipts } from "../shared/pdfCustomerDetails";

type Result = Awaited<ReturnType<typeof transformEstimateHeaders>>;
type Input = Parameters<typeof transformEstimateHeaders>[0];
type Settings = EstimateHeaderSettings;
type Actor = { id: number; role: string; name?: string | null; email?: string | null };
type File = Omit<Result["files"][number], "base64"> & { storageKey: string };
type Original = Result["report"]["originals"][number] & { storageKey: string };
export type SavedHeaderSwap = {
  version: 1 | 4;
  createdAt: string;
  createdBy: { id: number; name: string | null };
  report: Result["report"];
  files: File[];
  originals: Original[];
};
type Row = { id: number; userId: number; tabKey: string; status: string; claimNumber: string | null; formData: unknown; createdAt: Date };
export const HEADER_SWAP_TAB = "estimate-header-swap";
const SETTING_PREFIX = "docgen.estimateHeader.";
const keySchema = z.string().min(1).max(300);
const originalInfoSchema = estimateHeaderSwapOutputSchema.shape.report.shape.originals.element.extend({ storageKey: keySchema, filename: z.string().min(5).max(180).regex(/^[^/\\\x00-\x1f\x7f]+\.pdf$/i), size: z.number().int().positive().max(20 * 1024 * 1024) }).strict();
const outputInfoSchema = estimateHeaderSwapOutputSchema.shape.files.element.omit({ base64: true }).extend({ storageKey: keySchema }).strict();
// Keep shared field validation; the versioned schemas enforce the conditional
// customer protection rule without omitting/extending a refined Zod object.
const reportSchema = z.object(estimateHeaderSwapOutputSchema.shape.report.shape).strict();
const savedSchema = z.object({
  version: z.literal(1), createdAt: z.string().datetime(), createdBy: z.object({ id: z.number().int().positive(), name: z.string().nullable() }).strict(),
  report: reportSchema.omit({ customerDetails: true }).strict(), files: z.array(outputInfoSchema).length(2), originals: z.array(originalInfoSchema).length(2),
}).strict();
const savedCustomerSchema = savedSchema.extend({ version: z.literal(4), report: reportSchema.extend({ customerDetails: reportSchema.shape.customerDetails.unwrap(), protectedVerified: z.literal(true) }).strict() }).strict();

function matchesStoredPdfKey(key: string, expected: string): boolean {
  // storagePut adds exactly one lowercase 8-hex suffix; old fixtures omit it.
  return key.replace(/_[a-f0-9]{8}(?=\.pdf$)/, "") === expected;
}

export type HeaderSwapFileDependencies = {
  transform: typeof transformEstimateHeaders;
  put: typeof storagePut;
  sign: (key: string) => Promise<string>;
  insert: (actor: Actor, record: SavedHeaderSwap) => Promise<number>;
  list: (userId: number) => Promise<Row[]>;
  find: (userId: number, id: number) => Promise<Row | undefined>;
  settings: () => Promise<Array<{ key: string; value: string }>>;
  writeSettings: (entries: Array<{ key: string; value: string }>) => Promise<void>;
  now: () => Date;
};

function readRecord(row: Row, actor: Actor): SavedHeaderSwap {
  if (row.userId !== actor.id || row.tabKey !== HEADER_SWAP_TAB || row.status !== "finalized") {
    throw new TRPCError({ code: "NOT_FOUND", message: "This saved Claims Desk file is not available to your account." });
  }
  const version = (row.formData as { version?: unknown } | null)?.version;
  const parsed = (version === 4 ? savedCustomerSchema : savedSchema).safeParse(row.formData);
  if (!parsed.success || parsed.data.createdBy.id !== actor.id) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The saved file receipt is incomplete. No files were released." });
  }
  const value = parsed.data;
  const failure = () => new TRPCError({ code: "PRECONDITION_FAILED", message: "The saved file receipt could not be verified." });
  const receipts = value.version === 4 ? value.report.customerDetails : undefined;
  const kinds = ["estimate", "imageReport"] as const;
  const removedPages = estimateHeaderRemovedPages(value.report);
  if (removedPages > 1 || value.originals[0].pages > 50 || value.originals[1].pages > 100 || value.originals.reduce((sum, file) => sum + file.pages, 0) > 150 || value.files.reduce((sum, file) => sum + file.pages, 0) > 150 || value.originals.reduce((sum, file) => sum + file.size, 0) > 30 * 1024 * 1024 || value.files.reduce((sum, file) => sum + file.size, 0) > 40 * 1024 * 1024) throw failure();
  try { validatePdfCustomerSavedReceipts(value.originals.map((source, index) => ({ id: kinds[index], sha256: source.sha256 })), value.files, receipts); } catch { throw failure(); }
  const prefix = value.originals[0].storageKey.slice(0, value.originals[0].storageKey.lastIndexOf("/"));
  const keys = [...value.files, ...value.originals].map(file => file.storageKey);
  if (new Set(keys).size !== keys.length || keys.some(key => !key.startsWith(`private/docgen-header-swap/${actor.id}/`) || !/^private\/docgen-header-swap\/\d+\/[a-f0-9-]+\/(?:original-[01]|estimate|imageReport)(?:_[a-f0-9]{8})?\.pdf$/.test(key))) throw failure();
  kinds.forEach((kind, index) => {
    const file = value.files[index], original = value.originals[index], report = value.report.originals[index], naming = receipts?.[index].naming;
    if (file.kind !== kind || file.filename !== estimateHeaderExpectedFilename(original, naming && { lastName: naming.lastName, vin: naming.vin8 })
      || file.pages !== original.pages - (index === 0 ? removedPages : 0) + (receipts?.[index].addedPages ?? 0)
      || original.filename !== report.filename || original.sha256 !== report.sha256 || original.size !== report.size || original.pages !== report.pages
      || !matchesStoredPdfKey(original.storageKey, `${prefix}/original-${index}.pdf`) || !matchesStoredPdfKey(file.storageKey, `${prefix}/${kind}.pdf`)) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The saved file receipt could not be verified." });
    }
  });
  return value;
}
function metadata(record: SavedHeaderSwap) {
  return { version: record.version, claimNumber: record.report.claimNumber, createdAt: record.createdAt, report: record.report, files: record.files.map(({ storageKey: _key, ...file }) => file) };
}

export function createHeaderSwapFilesService(deps: HeaderSwapFileDependencies) {
  return {
    async guardDraftMutation(actor: Actor, id: number) {
      const row = await deps.find(actor.id, id);
      if (row?.tabKey === HEADER_SWAP_TAB && row.status === "finalized") {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This preserved estimate file is not a draft. Create a new header-swap run; its originals and saved outputs cannot be replaced or deleted here." });
      }
    },
    async settings(actor: Actor) {
      const rows = await deps.settings();
      const raw: Record<string, unknown> = { ...defaultEstimateHeaderSettings };
      for (const row of rows) {
        if (!row.key.startsWith(SETTING_PREFIX)) continue;
        const key = row.key.slice(SETTING_PREFIX.length);
        if (!(key in defaultEstimateHeaderSettings)) continue;
        try { raw[key] = JSON.parse(row.value); }
        catch { throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The saved header settings are unreadable. Ask an administrator to review them." }); }
      }
      return { settings: estimateHeaderSettingsSchema.parse(raw), canEdit: actor.role === "admin" };
    },
    async saveSettings(actor: Actor, settings: Settings) {
      if (actor.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only a Claims administrator can save shared header settings." });
      const parsed = estimateHeaderSettingsSchema.parse(settings);
      const entries = Object.entries(parsed).map(([key, value]) => ({ key: SETTING_PREFIX + key, value: JSON.stringify(value) }));
      if (entries.some(entry => entry.value.length > 255)) throw new TRPCError({ code: "BAD_REQUEST", message: "The header setting is too long to save." });
      await deps.writeSettings(entries);
      return { settings: parsed, canEdit: true };
    },
    async save(actor: Actor, request: { input: Input; expectedHashes: { estimate: string; imageReport: string }; reviewed: true }) {
      if (request.reviewed !== true) throw new TRPCError({ code: "BAD_REQUEST", message: "Review the exact transformed PDFs before saving." });
      const input = estimateHeaderSwapInputSchema.parse(request.input);
      const result = estimateHeaderSwapOutputSchema.parse(await deps.transform(input));
      if (result.report.customerDetails) savedCustomerSchema.shape.report.parse(result.report);
      validateEstimateHeaderSwapResult(input, result);
      if (Object.keys(request.expectedHashes).length !== 2 || Object.keys(request.expectedHashes).some(key => key !== "estimate" && key !== "imageReport")) throw new TRPCError({ code: "CONFLICT", message: "The transformed PDF receipt changed. Review the current files." });
      for (const file of result.files) {
        if (file.sha256 !== request.expectedHashes[file.kind]) throw new TRPCError({ code: "CONFLICT", message: "The transformed PDF changed. Generate and review the current files before saving." });
      }
      const run = randomUUID();
      const prefix = `private/docgen-header-swap/${actor.id}/${run}`;
      const originals: Original[] = [];
      const files: File[] = [];
      const originalBytes = [input.estimate, input.imageReport].map(source => Buffer.from(source.base64, "base64"));
      const outputBytes = result.files.map(file => Buffer.from(file.base64, "base64"));
      try {
        // Every source/output/customer receipt is verified before the FIRST storage write.
        // A storage failure may leave private unindexed objects, never a partial index.
        for (let i = 0; i < result.report.originals.length; i++) {
          const original = result.report.originals[i], bytes = originalBytes[i];
          const put = await deps.put(`${prefix}/original-${i}.pdf`, bytes, "application/pdf");
          if (!matchesStoredPdfKey(put.key, `${prefix}/original-${i}.pdf`)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The private saved file receipt could not be verified." });
          originals.push({ ...original, storageKey: put.key });
        }
        for (let i = 0; i < result.files.length; i++) {
          const file = result.files[i], { base64: _base64, ...info } = file, bytes = outputBytes[i];
          const put = await deps.put(`${prefix}/${file.kind}.pdf`, bytes, "application/pdf");
          if (!matchesStoredPdfKey(put.key, `${prefix}/${file.kind}.pdf`)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The private saved file receipt could not be verified." });
          files.push({ ...info, storageKey: put.key });
        }
        const record: SavedHeaderSwap = { version: result.report.customerDetails ? 4 : 1, createdAt: deps.now().toISOString(), createdBy: { id: actor.id, name: actor.name ?? actor.email ?? null }, report: result.report, files, originals };
        readRecord({ id: 1, userId: actor.id, tabKey: HEADER_SWAP_TAB, status: "finalized", claimNumber: result.report.claimNumber, formData: record, createdAt: deps.now() }, actor);
        const id = await deps.insert(actor, record);
        if (!Number.isSafeInteger(id) || id <= 0) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The saved index response could not be confirmed. Refresh before retrying." });
        return { id, claimNumber: result.report.claimNumber, status: "saved_to_claims_desk" as const };
      } finally { originalBytes.forEach(bytes => bytes.fill(0)); outputBytes.forEach(bytes => bytes.fill(0)); }
    },
    async list(actor: Actor) {
      const rows = await deps.list(actor.id);
      // Flexible runs use the same finalized tab, but retain their own protocol.
      return rows.filter(row => [1, 4].includes((row.formData as { version?: number } | null)?.version ?? 0))
        .map(row => ({ id: row.id, ...metadata(readRecord(row, actor)) }));
    },
    async open(actor: Actor, id: number) {
      const row = await deps.find(actor.id, id);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "The saved Claims Desk file was not found." });
      const record = readRecord(row, actor);
      // Authorize the index and every key before requesting ANY download capability.
      const originals = await Promise.all(record.originals.map(async ({ storageKey, ...file }) => ({ ...file, url: await deps.sign(storageKey) })));
      const files = await Promise.all(record.files.map(async ({ storageKey, ...file }) => ({ ...file, url: await deps.sign(storageKey) })));
      return { id, ...metadata(record), files, originals };
    },
  };
}

async function database() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Saved Claims Desk files and settings are temporarily unavailable. Your current PDFs are still available for download." });
  return db;
}
export const headerSwapFilesService = createHeaderSwapFilesService({
  transform: transformEstimateHeaders,
  put: storagePut,
  sign: key => storageGetSignedUrl(key, 300),
  now: () => new Date(),
  async insert(actor, record) {
    const db = await database();
    const result = await db.insert(docgenDrafts).values({ userId: actor.id, tabKey: HEADER_SWAP_TAB, tabLabel: "Estimate Header Swap", claimNumber: record.report.claimNumber, status: "finalized", formData: record });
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
  async settings() {
    const db = await database();
    // Dedicated Document Generator keys only: no Mailroom settings or operations.
    return db.select().from(mailSettings).where(like(mailSettings.key, `${SETTING_PREFIX}%`));
  },
  async writeSettings(entries) {
    const db = await database();
    await db.transaction(async tx => {
      for (const entry of entries) await tx.insert(mailSettings).values(entry).onDuplicateKeyUpdate({ set: { value: entry.value } });
    });
  },
});

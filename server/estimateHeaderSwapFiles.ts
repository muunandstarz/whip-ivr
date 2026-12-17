import { createHash, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, like } from "drizzle-orm";
import { docgenDrafts, mailSettings } from "../drizzle/schema";
import { getDb } from "./db";
import { storagePut, storageGetSignedUrl } from "./storage";
import { transformEstimateHeaders } from "./estimateHeaderSwap";
import { defaultEstimateHeaderSettings, estimateHeaderSettingsSchema, type EstimateHeaderSettings } from "../shared/estimateHeaderSwap";

type Result = Awaited<ReturnType<typeof transformEstimateHeaders>>;
type Input = Parameters<typeof transformEstimateHeaders>[0];
type Settings = EstimateHeaderSettings;
type Actor = { id: number; role: string; name?: string | null; email?: string | null };
type File = Omit<Result["files"][number], "base64"> & { storageKey: string };
type Original = Result["report"]["originals"][number] & { storageKey: string };
export type SavedHeaderSwap = {
  version: 1;
  createdAt: string;
  createdBy: { id: number; name: string | null };
  report: Result["report"];
  files: File[];
  originals: Original[];
};
type Row = { id: number; userId: number; tabKey: string; status: string; claimNumber: string | null; formData: unknown; createdAt: Date };
export const HEADER_SWAP_TAB = "estimate-header-swap";
const SETTING_PREFIX = "docgen.estimateHeader.";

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
  const value = row.formData as SavedHeaderSwap | null;
  if (!value || value.version !== 1 || value.createdBy?.id !== actor.id || !Array.isArray(value.files) || value.files.length !== 2 || !Array.isArray(value.originals) || value.originals.length !== 2 || !value.report?.numericVerified || !value.report?.photosVerified) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The saved file receipt is incomplete. No files were released." });
  }
  for (const file of [...value.files, ...value.originals]) {
    if (!file.storageKey.startsWith(`private/docgen-header-swap/${actor.id}/`) || !/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.size) || file.size <= 0) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The saved file receipt could not be verified." });
    }
  }
  return value;
}
function metadata(record: SavedHeaderSwap) {
  return { claimNumber: record.report.claimNumber, createdAt: record.createdAt, report: record.report, files: record.files.map(({ storageKey: _key, ...file }) => file) };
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
      const result = await deps.transform(request.input);
      if (!result.report.numericVerified || !result.report.photosVerified || result.files.length !== 2) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Both PDF integrity checks must pass before saving." });
      for (const file of result.files) {
        if (file.sha256 !== request.expectedHashes[file.kind]) throw new TRPCError({ code: "CONFLICT", message: "The transformed PDF changed. Generate and review the current files before saving." });
      }
      const run = randomUUID();
      const prefix = `private/docgen-header-swap/${actor.id}/${run}`;
      const originals: Original[] = [];
      const files: File[] = [];
      // Never modify source buffers or put any binary data into draft JSON.
      // A failure can leave private unindexed objects, never a partial success record.
      for (let i = 0; i < result.report.originals.length; i++) {
        const original = result.report.originals[i];
        const source = i === 0 ? request.input.estimate : request.input.imageReport;
        const bytes = Buffer.from(source.base64, "base64");
        try {
          if (createHash("sha256").update(bytes).digest("hex") !== original.sha256 || bytes.length !== original.size) throw new TRPCError({ code: "CONFLICT", message: "The original PDF changed. Nothing was saved to the claim file." });
          const put = await deps.put(`${prefix}/original-${i}.pdf`, bytes, "application/pdf");
          originals.push({ ...original, storageKey: put.key });
        } finally { bytes.fill(0); }
      }
      for (const file of result.files) {
        const { base64, ...info } = file;
        const bytes = Buffer.from(base64, "base64");
        try {
          if (createHash("sha256").update(bytes).digest("hex") !== file.sha256 || bytes.length !== file.size) throw new TRPCError({ code: "CONFLICT", message: "The output PDF could not be verified. Nothing was saved to the claim file." });
          const put = await deps.put(`${prefix}/${file.kind}.pdf`, bytes, "application/pdf");
          files.push({ ...info, storageKey: put.key });
        } finally { bytes.fill(0); }
      }
      const record: SavedHeaderSwap = { version: 1, createdAt: deps.now().toISOString(), createdBy: { id: actor.id, name: actor.name ?? actor.email ?? null }, report: result.report, files, originals };
      const id = await deps.insert(actor, record);
      return { id, claimNumber: result.report.claimNumber, status: "saved_to_claims_desk" as const };
    },
    async list(actor: Actor) {
      const rows = await deps.list(actor.id);
      // Flexible runs use the same finalized tab, but retain their own protocol.
      return rows.filter(row => (row.formData as { version?: unknown } | null)?.version !== 2)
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

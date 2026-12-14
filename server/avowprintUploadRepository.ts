import { and, eq, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { avowUploadQuota, avowUploadSessions, avowUploadChunksTable } from "../drizzle/avowprintUploadSchema";

export type UploadSession = typeof avowUploadSessions.$inferSelect;
export type UploadChunk = typeof avowUploadChunksTable.$inferSelect;
export interface UploadTransaction {
  sessions(): Promise<UploadSession[]>;
  session(id: string): Promise<UploadSession | undefined>;
  insert(session: UploadSession): Promise<void>;
  patch(id: string, patch: Partial<Pick<UploadSession, "status" | "committedRevision" | "size">>): Promise<void>;
  remove(id: string): Promise<void>;
  chunks(id: string): Promise<UploadChunk[]>;
  chunk(id: string, index: number): Promise<UploadChunk | undefined>;
  insertChunk(chunk: UploadChunk): Promise<void>;
  clearChunks(id: string): Promise<void>;
}
export interface UploadRepository {
  // Metadata-only preflight: always fresh, with no quota write or global lock.
  // Mutations MUST still recheck the binding/state inside exclusive().
  readSession?(id: string): Promise<UploadSession | undefined>;
  // Serializes quota reservations, chunk state, cancellation and final claims
  // across ALL instances. No process-local staging or background job is needed.
  exclusive<T>(fn: (tx: UploadTransaction) => Promise<T>): Promise<T>;
}
export const nativeUploadRepository: UploadRepository = {
  async readSession(id) {
    const { getDb } = await import("./db"); const db = await getDb();
    if (!db) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Private upload staging is unavailable. Apply the reviewed upload migration before accepting large uploads." });
    return (await db.select().from(avowUploadSessions).where(eq(avowUploadSessions.id, id)).limit(1))[0];
  },
  async exclusive(fn) {
    const { getDb } = await import("./db"); const db = await getDb();
    if (!db) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Private upload staging is unavailable. Apply the reviewed upload migration before accepting large uploads." });
    return db.transaction(async tx => {
      // Runtime-created mutex only: migration never seeds or modifies app data.
      await tx.insert(avowUploadQuota).values({ id: 1 }).onDuplicateKeyUpdate({ set: { id: sql`id` } });
      await tx.select().from(avowUploadQuota).where(eq(avowUploadQuota.id, 1)).for("update");
      const adapter: UploadTransaction = {
        // A locking current read avoids stale repeatable-read quota snapshots.
        sessions: () => tx.select().from(avowUploadSessions).for("update"),
        async session(id) { return (await tx.select().from(avowUploadSessions).where(eq(avowUploadSessions.id, id)).limit(1).for("update"))[0]; },
        async insert(row) { await tx.insert(avowUploadSessions).values(row); },
        async patch(id, patch) { await tx.update(avowUploadSessions).set(patch).where(eq(avowUploadSessions.id, id)); },
        async remove(id) { await tx.delete(avowUploadChunksTable).where(eq(avowUploadChunksTable.sessionId, id)); await tx.delete(avowUploadSessions).where(eq(avowUploadSessions.id, id)); },
        chunks: id => tx.select().from(avowUploadChunksTable).where(eq(avowUploadChunksTable.sessionId, id)),
        async chunk(id, index) { return (await tx.select().from(avowUploadChunksTable).where(and(eq(avowUploadChunksTable.sessionId, id), eq(avowUploadChunksTable.chunkIndex, index))).limit(1))[0]; },
        async insertChunk(row) { await tx.insert(avowUploadChunksTable).values(row); },
        async clearChunks(id) { await tx.delete(avowUploadChunksTable).where(eq(avowUploadChunksTable.sessionId, id)); },
      };
      return fn(adapter);
    });
  },
};

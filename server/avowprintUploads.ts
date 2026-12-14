import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import {
  AVOW_UPLOAD_ACTOR_BYTES, AVOW_UPLOAD_GLOBAL_BYTES, AVOW_UPLOAD_TTL_MS,
  avowUploadChunks, avowUploadManifestSchema, type AvowUploadManifest,
} from "../shared/avowUpload";
import { assertAvowActor, decryptAvowBytes, encryptAvowBytes, sha256, type AvowContext } from "./avowprintService";
import { nativeUploadRepository, type UploadRepository, type UploadSession, type UploadTransaction } from "./avowprintUploadRepository";

const missing = (): never => { throw new TRPCError({ code: "NOT_FOUND", message: "This private upload is unavailable or expired. Check retained files before starting another upload." }); };
const bad = (message: string): never => { throw new TRPCError({ code: "BAD_REQUEST", message }); };
const conflict = (): never => { throw new TRPCError({ code: "CONFLICT", message: "This upload has already been submitted or cancelled. Check retained files and refresh; do not automatically submit it again." }); };
export const uploadActorKey = (context: AvowContext) => {
  const actor = assertAvowActor(context);
  return `${actor.avowGoogleVerified === true ? "google" : "claims"}:${actor.id}`;
};
export function createAvowUploadStaging(options: { repository?: UploadRepository; secret?: () => string; now?: () => number; id?: () => string } = {}) {
  const repository = options.repository ?? nativeUploadRepository;
  const secret = options.secret ?? (() => process.env.JWT_SECRET ?? "");
  const now = options.now ?? Date.now;
  const id = options.id ?? randomUUID;
  // Cleanup is request-driven and bounded: no timer/worker must survive ingress.
  async function sweep(tx: UploadTransaction) {
    const sessions = await tx.sessions();
    const removed = sessions.filter(row => row.expiresAt <= now()).slice(0, 16);
    for (const row of removed) await tx.remove(row.id);
    // Expired rows not yet purged STILL reserve capacity. Physical storage must
    // remain bounded, not just the logically active subset after expiry.
    return sessions.filter(row => !removed.some(expired => expired.id === row.id));
  }
  function checked(context: AvowContext, documentId: string, row: UploadSession | undefined): UploadSession {
    if (!row || row.expiresAt <= now() || row.documentId !== documentId || row.actorKey !== uploadActorKey(context)) return missing();
    return row;
  }
  async function bound(tx: UploadTransaction, context: AvowContext, documentId: string, sessionId: string): Promise<UploadSession> {
    return checked(context, documentId, await tx.session(sessionId));
  }
  return {
    async create(context: AvowContext, documentId: string, input: unknown) {
      const manifest = avowUploadManifestSchema.parse(input);
      const size = manifest.files.reduce((n, file) => n + file.size, 0);
      const actorKey = uploadActorKey(context);
      // Fail before reserving anything if encryption configuration is unavailable.
      encryptAvowBytes(Buffer.from("configuration-check"), "upload-check", secret());
      return repository.exclusive(async tx => {
        const active = await sweep(tx);
        const own = active.filter(row => row.actorKey === actorKey && (row.status === "staging" || row.status === "committing"));
        if (active.length >= 128 || active.reduce((n, row) => n + row.size, 0) + size > AVOW_UPLOAD_GLOBAL_BYTES || own.length >= 2 || own.reduce((n, row) => n + row.size, 0) + size > AVOW_UPLOAD_ACTOR_BYTES)
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Private upload staging is full. Cancel an unused upload or wait for its 30-minute expiry. No document was changed." });
        const session: UploadSession = { id: id(), documentId, actorKey, manifest, size, status: "staging", expiresAt: now() + AVOW_UPLOAD_TTL_MS, committedRevision: null };
        await tx.insert(session);
        return { id: session.id, expiresAt: session.expiresAt };
      });
    },
    async put(context: AvowContext, documentId: string, sessionId: string, index: number, bytes: Buffer, digest: string) {
      return repository.exclusive(async tx => {
        const session = await bound(tx, context, documentId, sessionId);
        if (session.status !== "staging") return conflict();
        const expected = avowUploadChunks(session.manifest)[index];
        if (!expected || bytes.length !== expected.size || sha256(bytes) !== digest) return bad("Upload chunk size or integrity did not match. No document was changed.");
        const old = await tx.chunk(session.id, index);
        if (old) { if (old.sha256 !== digest || old.size !== bytes.length) return conflict(); return { accepted: true as const }; }
        const ciphertext = encryptAvowBytes(bytes, `${session.id}:${index}`, secret()).toString("base64");
        await tx.insertChunk({ sessionId: session.id, chunkIndex: index, ciphertext, size: bytes.length, sha256: digest });
        return { accepted: true as const };
      });
    },
    async claim(context: AvowContext, documentId: string, sessionId: string) {
      return repository.exclusive(async tx => {
        const session = await bound(tx, context, documentId, sessionId);
        if (session.status !== "staging") return conflict();
        const plan = avowUploadChunks(session.manifest);
        const chunks = (await tx.chunks(session.id)).sort((a, b) => a.chunkIndex - b.chunkIndex);
        if (chunks.length !== plan.length || chunks.some((chunk, index) => chunk.chunkIndex !== index || chunk.size !== plan[index].size)) return bad("This upload is incomplete. No document was changed.");
        const pieces: Buffer[][] = session.manifest.files.map(() => []);
        for (let index = 0; index < plan.length; index++) {
          const chunk = chunks[index];
          pieces[plan[index].fileIndex].push(decryptAvowBytes(Buffer.from(chunk.ciphertext, "base64"), `${session.id}:${index}`, secret(), chunk.sha256, chunk.size));
        }
        const files = session.manifest.files.map((file, index) => ({ filename: file.filename, bytes: Buffer.concat(pieces[index]) }));
        if (files.some((file, index) => file.bytes.length !== session.manifest.files[index].size || sha256(file.bytes) !== session.manifest.files[index].sha256)) return bad("Original file integrity could not be verified. No document was changed.");
        // Atomically claim exactly ONCE, before invoking the ordinary service.
        // A crashed/uncertain final mutation is NEVER reclaimed or auto-retried.
        await tx.patch(session.id, { status: "committing" });
        return { manifest: session.manifest, files };
      });
    },
    async finish(context: AvowContext, documentId: string, sessionId: string, revision?: number) {
      return repository.exclusive(async tx => {
        const session = await bound(tx, context, documentId, sessionId);
        if (session.status !== "committing") return conflict();
        await tx.clearChunks(session.id);
        await tx.patch(session.id, { status: revision === undefined ? "failed" : "completed", committedRevision: revision ?? null, size: 0 });
      });
    },
    async cancel(context: AvowContext, documentId: string, sessionId: string) {
      return repository.exclusive(async tx => {
        const session = await bound(tx, context, documentId, sessionId);
        if (session.status !== "staging") return conflict();
        await tx.remove(session.id); return { cancelled: true as const };
      });
    },
    async status(context: AvowContext, documentId: string, sessionId: string) {
      // This is only the pre-body metadata check, not permission to store bytes.
      // put()/claim()/cancel() retain their locked, fresh checks below the API's
      // existing current actor/document authorization. No response is cached.
      const session = repository.readSession
        ? checked(context, documentId, await repository.readSession(sessionId))
        : await repository.exclusive(tx => bound(tx, context, documentId, sessionId));
      return { status: session.status, expiresAt: session.expiresAt, committedRevision: session.committedRevision };
    },
  };
}
export type AvowUploadStaging = ReturnType<typeof createAvowUploadStaging>;

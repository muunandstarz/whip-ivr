import express from "express";
import { createServer, type Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import { emptyAttachments } from "../shared/avowprint";
import { registerAvowPrintApi } from "./avowprintApi";
import { sha256, type avowPrintService } from "./avowprintService";
import { createAvowUploadStaging } from "./avowprintUploads";
import type { UploadChunk, UploadRepository, UploadSession, UploadTransaction } from "./avowprintUploadRepository";

const ID = "11111111-1111-4111-8111-111111111111", SESSION = "22222222-2222-4222-8222-222222222222";
const context = { user: { id: 7, role: "user", name: "Synthetic owner" } };
const doc = { id: ID, revision: 8, draft: { tl: null, fields: [], recipients: [], routing: "parallel", attachments: emptyAttachments() }, assets: [], versions: [], currentVersion: null, events: [] };
const servers: Server[] = [];
beforeEach(() => {
  for (const name of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(name, "");
  vi.stubEnv("NODE_ENV", "test"); vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", undefined); vi.stubEnv("PUBLIC_APP_URL", undefined);
});
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); server.closeAllConnections(); })));
  vi.restoreAllMocks(); vi.unstubAllEnvs();
});

async function fixture(cleanup: "pending" | "reject" | "success", failUpload = false) {
  // Exercise the real claim transition and replay gate against an injected
  // in-memory adapter, never the application database or private storage.
  const sessions = new Map<string, UploadSession>(), chunks = new Map<number, UploadChunk>();
  const tx: UploadTransaction = {
    sessions: async () => [...sessions.values()], session: async id => sessions.get(id), insert: async row => { sessions.set(row.id, row); },
    patch: async (id, patch) => { Object.assign(sessions.get(id)!, patch); }, remove: async id => { sessions.delete(id); chunks.clear(); },
    chunks: async () => [...chunks.values()], chunk: async (_id, index) => chunks.get(index), insertChunk: async row => { chunks.set(row.chunkIndex, row); }, clearChunks: async () => { chunks.clear(); },
  };
  const repository: UploadRepository = { readSession: tx.session, exclusive: async fn => fn(tx) };
  const staging = createAvowUploadStaging({ repository, secret: () => "SYNTHETIC-ONLY-STAGING-ENCRYPTION-KEY", id: () => SESSION });
  const bytes = Buffer.from("synthetic");
  await staging.create(context, ID, { revision: 7, slot: "document", files: [{ filename: "synthetic.pdf", size: bytes.length, sha256: sha256(bytes) }] });
  await staging.put(context, ID, SESSION, 0, bytes, sha256(bytes));
  const service = { authorize: vi.fn(async () => undefined), upload: vi.fn(async () => { if (failUpload) throw new TRPCError({ code: "BAD_REQUEST", message: "Synthetic document validation failed. No document was changed." }); return doc; }) };
  let responseEnded = false, responseEndedWhenCleanupStarted = false;
  const finish = vi.spyOn(staging, "finish");
  if (cleanup !== "success") finish.mockImplementation(async () => {
    responseEndedWhenCleanupStarted = responseEnded;
    if (cleanup === "reject") throw new Error("SECRET_TOKEN=synthetic-secret https://private.invalid/path?token=never-log-me");
    await new Promise<void>(() => {});
  });
  const instance = express();
  instance.use((_req, res, next) => { const end = res.end.bind(res); res.end = ((...args: unknown[]) => { responseEnded = true; return (end as (...args: unknown[]) => typeof res)(...args); }) as typeof res.end; next(); });
  registerAvowPrintApi(instance, { service: service as unknown as typeof avowPrintService, authenticate: async () => context.user, staging });
  const server = createServer(instance); servers.push(server); await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Synthetic server missing");
  const origin = `http://127.0.0.1:${address.port}`, url = `${origin}/api/avowprint/documents/${ID}/uploads/${SESSION}/commit`;
  const commit = () => fetch(url, { method: "POST", headers: { Origin: origin }, signal: AbortSignal.timeout(1500) });
  return { staging, sessions, chunks, service, finish, commit, cleanupStartedAfterResponse: () => responseEndedWhenCleanupStarted };
}

describe("confirmed upload response is independent of best-effort staging finish", () => {
  it("returns the confirmed DTO before a never-settling finish, and leaves the claim non-replayable", async () => {
    const f = await fixture("pending");
    const response = await f.commit();
    expect(response.status).toBe(200); expect(await response.json()).toEqual(doc); expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(f.cleanupStartedAfterResponse()).toBe(true); expect(f.finish).toHaveBeenCalledOnce();
    expect(f.finish).toHaveBeenCalledWith(expect.anything(), ID, SESSION, 8);
    expect(f.sessions.get(SESSION)!.status).toBe("committing"); expect(f.chunks.size).toBe(1);
    const replay = await f.commit(); expect(replay.status).toBe(409); expect(await replay.json()).toMatchObject({ error: "CONFLICT" });
    expect(f.service.upload).toHaveBeenCalledOnce(); expect(f.finish).toHaveBeenCalledOnce();
  });

  it("returns the confirmed DTO despite rejected finish, never exposes/logs tokens and never replays", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {}), f = await fixture("reject");
    const response = await f.commit();
    expect(response.status).toBe(200); const result = await response.json(); expect(result).toEqual(doc);
    expect(f.cleanupStartedAfterResponse()).toBe(true); expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify([result, warn.mock.calls])).not.toMatch(/SECRET_TOKEN|synthetic-secret|private\.invalid|never-log-me/);
    expect(warn).toHaveBeenCalledWith("AvowPrint upload staging cleanup failed. The claim remains non-replayable until expiry.");
    expect(f.sessions.get(SESSION)!.status).toBe("committing");
    expect((await f.commit()).status).toBe(409); expect(f.service.upload).toHaveBeenCalledOnce();
  });

  it("keeps ordinary successful cleanup completed and non-replayable", async () => {
    const f = await fixture("success");
    const response = await f.commit(); expect(response.status).toBe(200); expect(await response.json()).toEqual(doc);
    await vi.waitFor(() => expect(f.sessions.get(SESSION)).toMatchObject({ status: "completed", committedRevision: 8, size: 0 }));
    expect(f.chunks.size).toBe(0); expect((await f.commit()).status).toBe(409); expect(f.service.upload).toHaveBeenCalledOnce();
  });

  it.each(["pending", "reject"] as const)("does not delay an ordinary failure response behind %s finish or permit replay", async cleanup => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {}), f = await fixture(cleanup, true);
    const response = await f.commit(); expect(response.status).toBe(400);
    const result = await response.json(); expect(result).toEqual({ error: "BAD_REQUEST", message: "Synthetic document validation failed. No document was changed." });
    expect(f.cleanupStartedAfterResponse()).toBe(true); expect(f.finish).toHaveBeenCalledWith(expect.anything(), ID, SESSION, undefined);
    expect(f.sessions.get(SESSION)!.status).toBe("committing"); expect((await f.commit()).status).toBe(409); expect(f.service.upload).toHaveBeenCalledOnce();
    expect(JSON.stringify([result, warn.mock.calls])).not.toMatch(/SECRET_TOKEN|synthetic-secret|private\.invalid|never-log-me/);
  });
});

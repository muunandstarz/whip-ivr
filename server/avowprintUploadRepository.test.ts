import { getTableName } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: mocks.getDb }));
import { createAvowUploadStaging } from "./avowprintUploads";
import { nativeUploadRepository, type UploadSession } from "./avowprintUploadRepository";

// Native repository adapter, synthetic SQL results only. No database/provider is
// contacted. Every synthetic SQL round trip costs a controlled 100 ms.
const ID = "11111111-1111-4111-8111-111111111111";
const SESSION = "22222222-2222-4222-8222-222222222222";
const now = 1_800_000_000_000;
const context = { user: { id: 1, role: "user" } };
function fixture() {
  const session: UploadSession = {
    id: SESSION, documentId: ID, actorKey: "claims:1", size: 1,
    manifest: { revision: 7, slot: "document", files: [{ filename: "synthetic.pdf", size: 1, sha256: "a".repeat(64) }] },
    status: "staging", expiresAt: now + 60_000, committedRevision: null,
  };
  const calls: string[] = [];
  const roundTrip = async (name: string) => { calls.push(name); await new Promise(resolve => setTimeout(resolve, 100)); };
  const select = vi.fn(() => ({
    from(table: Parameters<typeof getTableName>[0]) {
      const name = getTableName(table);
      const result = async () => {
        await roundTrip(`select:${name}`);
        return name === "avowprint_upload_sessions" ? [structuredClone(session)] : [{ id: 1 }];
      };
      const query = { where: (_condition: unknown) => query, limit: (_limit: number) => query, for: (_lock: string) => result(),
        then: (yes: (rows: unknown[]) => unknown, no?: (error: unknown) => unknown) => result().then(yes, no) };
      return query;
    },
  }));
  const insert = vi.fn(() => ({ values: (_value: unknown) => ({ onDuplicateKeyUpdate: async (_value: unknown) => { await roundTrip("quota-upsert"); } }) }));
  const transaction = vi.fn(async (fn: (tx: { select: typeof select; insert: typeof insert }) => Promise<unknown>) => {
    await roundTrip("begin"); const result = await fn({ select, insert }); await roundTrip("commit"); return result;
  });
  mocks.getDb.mockResolvedValue({ select, insert, transaction });
  const staging = createAvowUploadStaging({ now: () => now });
  return { session, staging, calls, select, insert, transaction };
}
beforeEach(() => {
  for (const name of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) expect(process.env[name] ?? "", `${name} must be blank`).toBe("");
  vi.clearAllMocks(); vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); });

describe("native upload session preflight cost", () => {
  it("uses one fresh read per chunk preflight, not a quota write/lock transaction", async () => {
    const b = fixture(); const beforeStarted = Date.now();
    // Retain the old native adapter path as a controlled comparison. This is
    // exactly the transaction/session lookup formerly used by status().
    const before = (async () => {
      for (let index = 0; index < 9; index++) await nativeUploadRepository.exclusive(tx => tx.session(SESSION));
    })();
    await vi.runAllTimersAsync(); await before;
    const beforeMs = Date.now() - beforeStarted;
    expect(beforeMs).toBe(4500); expect(b.calls).toHaveLength(45);
    b.calls.length = 0; b.transaction.mockClear(); b.insert.mockClear(); b.select.mockClear();
    const started = Date.now();
    const operation = (async () => {
      // A representative 35.7 MB file has nine 4 MiB chunks. Each PUT performs
      // this pre-body check and still separately rechecks inside atomic put().
      for (let index = 0; index < 9; index++) {
        expect(await b.staging.status(context, ID, SESSION)).toEqual({ status: "staging", expiresAt: now + 60_000, committedRevision: null });
      }
    })();
    await vi.runAllTimersAsync(); await operation;
    expect(b.calls).toEqual(Array(9).fill("select:avowprint_upload_sessions"));
    expect(b.transaction).not.toHaveBeenCalled(); expect(b.insert).not.toHaveBeenCalled();
    expect(Date.now() - started).toBe(900);
    console.info(JSON.stringify({ fixture: "nine-upload-preflights", syntheticRoundTripMs: 100, beforeMs, afterMs: Date.now() - started, beforeOperations: 45, afterOperations: b.calls.length, scope: "preflight only; controlled model, not production timing" }));
  });

  it("fails closed when native persistence is unavailable", async () => {
    const b = fixture(); mocks.getDb.mockResolvedValueOnce(null);
    await expect(b.staging.status(context, ID, SESSION)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(b.select).not.toHaveBeenCalled(); expect(b.transaction).not.toHaveBeenCalled();
  });

  it.each(["actor", "realm", "document", "expired"])("still denies a %s mismatch on the fresh read", async mismatch => {
    const b = fixture();
    if (mismatch === "actor") b.session.actorKey = "claims:2";
    if (mismatch === "realm") b.session.actorKey = "google:1";
    if (mismatch === "document") b.session.documentId = "33333333-3333-4333-8333-333333333333";
    if (mismatch === "expired") b.session.expiresAt = now;
    const operation = expect(b.staging.status(context, ID, SESSION)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await vi.runAllTimersAsync(); await operation;
    expect(b.calls).toEqual(["select:avowprint_upload_sessions"]);
    expect(b.transaction).not.toHaveBeenCalled();
  });

  it("does not reuse a previously readable session after its expiry", async () => {
    const b = fixture();
    let operation = b.staging.status(context, ID, SESSION); await vi.runAllTimersAsync(); await operation;
    b.session.expiresAt = now;
    const denied = expect(b.staging.status(context, ID, SESSION)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await vi.runAllTimersAsync(); await denied;
    expect(b.calls).toEqual(Array(2).fill("select:avowprint_upload_sessions"));
  });

  it.each(["completed", "expired", "actor"])("does not let an earlier preflight authorize a now-%s chunk write", async changed => {
    const b = fixture();
    const preflight = b.staging.status(context, ID, SESSION); await vi.runAllTimersAsync(); await preflight;
    if (changed === "completed") b.session.status = "completed";
    if (changed === "expired") b.session.expiresAt = now;
    if (changed === "actor") b.session.actorKey = "claims:2";
    const denied = expect(b.staging.put(context, ID, SESSION, 0, Buffer.from("x"), "a".repeat(64)))
      .rejects.toMatchObject({ code: changed === "completed" ? "CONFLICT" : "NOT_FOUND" });
    await vi.runAllTimersAsync(); await denied;
    expect(b.transaction).toHaveBeenCalledOnce();
    expect(b.calls).toEqual(["select:avowprint_upload_sessions", "begin", "quota-upsert", "select:avowprint_upload_quota", "select:avowprint_upload_sessions"]);
    // Only the quota row was upserted. No chunk bytes were accepted/stored.
    expect(b.insert).toHaveBeenCalledOnce();
  });
});

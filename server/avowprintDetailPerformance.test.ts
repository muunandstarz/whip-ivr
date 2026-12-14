import { beforeAll, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import { emptyAttachments } from "../shared/avowprint";
import type { AvowDocumentRow, AvowEventRow } from "../drizzle/avowprintSchema";
import { createAvowPrintService, type AvowPermissionPolicy, type AvowRepository } from "./avowprintService";

beforeAll(() => { for (const name of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) process.env[name] = ""; });
const id = "10000000-0000-4000-8000-000000000001";
const actor = { id: 7, role: "user" as const, avowGoogleVerified: true as const };
function fixture() {
  const doc: AvowDocumentRow = { id, ownerUserId: 7, avowId: "AVOW-SYNTHETIC", kind: "standalone", title: "Synthetic detail", claimNumber: null, revision: 1, currentVersionId: null, draft: { tl: null, recipients: [], fields: [], routing: "parallel", attachments: emptyAttachments() }, createdAt: 1, updatedAt: 1 };
  const events: AvowEventRow[] = [];
  const trace: string[] = [];
  const repo = {
    documentForRead: vi.fn(async () => structuredClone(doc)),
    document: vi.fn(async () => structuredClone(doc)),
    assets: vi.fn(async () => { trace.push("assets"); return []; }),
    versions: vi.fn(async () => { trace.push("versions"); return []; }),
    events: vi.fn(async () => { trace.push("events"); return structuredClone(events); }),
    hasSigningRequests: vi.fn(async () => { trace.push("eligibility"); return false; }),
  } as unknown as AvowRepository;
  const permissions: AvowPermissionPolicy = {
    applications: vi.fn(async () => ({ workspace: true, claimsDesk: false, workspaceAdmin: false, companyOwner: false })),
    scope: vi.fn(async () => { trace.push("scope"); return true; }),
    resource: vi.fn(async () => { trace.push("acl"); }),
  };
  const service = createAvowPrintService({ repository: async () => repo, permissions });
  return { doc, events, trace, repo, permissions, service };
}

// These exercise the real service assembler; only persistence is synthetic.
describe("native detail read budget and final permission fence", () => {
  it("does not reread the full event history merely to compute its deletion hint", async () => {
    const f = fixture();
    const result = await f.service.get({ user: actor }, { id });
    expect(result).toMatchObject({ id, canWrite: true, canDeleteDraft: true });
    // One pre-content deletion check, one returned detail history. No third copy.
    expect(f.repo.events).toHaveBeenCalledTimes(2);
    expect(f.repo.hasSigningRequests).toHaveBeenCalledTimes(1);
    expect(f.trace.at(-1)).toBe("acl");
  });

  it("starts independent detail scope and signing eligibility without a serial wait", async () => {
    const f = fixture();
    let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    let scopeCalls = 0;
    vi.mocked(f.permissions.scope).mockImplementation(async () => {
      scopeCalls++;
      if (scopeCalls === 2) await barrier; // detail scope, after owned scope
      return true;
    });
    const pending = f.service.get({ user: actor }, { id });
    // Drain bounded microtasks, not a wall-clock timing threshold.
    for (let i = 0; i < 30; i++) await Promise.resolve();
    const startedBeforeScopeReleased = vi.mocked(f.repo.hasSigningRequests!).mock.calls.length;
    release();
    await pending;
    expect(startedBeforeScopeReleased).toBe(1);
  });

  it("bounds the complete get critical path with controlled 100ms persistence reads", async () => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      const delayed = async <T,>(value: T): Promise<T> => { await new Promise(resolve => setTimeout(resolve, 100)); return value; };
      vi.mocked(f.permissions.resource).mockImplementation(() => delayed(undefined));
      vi.mocked(f.permissions.scope).mockImplementation(() => delayed(true));
      vi.mocked(f.repo.documentForRead!).mockImplementation(() => delayed(structuredClone(f.doc)));
      vi.mocked(f.repo.assets).mockImplementation(() => delayed([]));
      vi.mocked(f.repo.versions).mockImplementation(() => delayed([]));
      vi.mocked(f.repo.events).mockImplementation(() => delayed([]));
      vi.mocked(f.repo.hasSigningRequests!).mockImplementation(() => delayed(false));
      const started = Date.now();
      const operation = f.service.get({ user: actor }, { id });
      await vi.runAllTimersAsync();
      expect((await operation).canDeleteDraft).toBe(true);
      expect(Date.now() - started).toBe(800);
    } finally { vi.useRealTimers(); }
  });

  it("still denies detail when access is revoked during the last eligibility read", async () => {
    const f = fixture();
    let revoked = false;
    vi.mocked(f.repo.hasSigningRequests!).mockImplementation(async () => { revoked = true; return false; });
    vi.mocked(f.permissions.resource).mockImplementation(async () => { if (revoked) throw new TRPCError({ code: "NOT_FOUND" }); });
    await expect(f.service.get({ user: actor }, { id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.permissions.resource).toHaveBeenCalledTimes(3);
  });

  it("reads deletion history after the eligibility lookup completes", async () => {
    const f = fixture();
    vi.mocked(f.repo.hasSigningRequests!).mockImplementation(async () => {
      f.events.push({ id: "late-event", documentId: id, type: "draft_deleted", description: "Synthetic tombstone", actorUserId: 7, actorName: null, occurredAt: 2 });
      return false;
    });
    const result = await f.service.get({ user: actor }, { id });
    expect(result.canDeleteDraft).toBe(false);
    expect(result.events).toMatchObject([{ type: "draft_deleted" }]);
  });

  it("returns complete detail with deletion disabled when only optional signing eligibility rejects", async () => {
    const f = fixture();
    vi.mocked(f.repo.hasSigningRequests!).mockRejectedValue(new Error("Synthetic optional eligibility outage"));
    const result = await f.service.get({ user: actor }, { id });
    expect(result).toMatchObject({ id, revision: 1, canWrite: true, canDeleteDraft: false, draft: f.doc.draft, assets: [], versions: [], events: [] });
    expect(f.repo.events).toHaveBeenCalledTimes(2); expect(f.trace.at(-1)).toBe("acl");
  });

  it("still denies the final ACL fence when the optional eligibility read rejects after revocation", async () => {
    const f = fixture(); let revoked = false;
    vi.mocked(f.repo.hasSigningRequests!).mockImplementation(async () => { revoked = true; throw new Error("Synthetic optional eligibility outage"); });
    vi.mocked(f.permissions.resource).mockImplementation(async () => { if (revoked) throw new TRPCError({ code: "NOT_FOUND" }); });
    await expect(f.service.get({ user: actor }, { id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.permissions.resource).toHaveBeenCalledTimes(3); expect(f.repo.events).toHaveBeenCalledTimes(2);
  });

  it.each(["assets", "versions", "scope", "events"])("does not swallow required %s read failure alongside an optional outage", async required => {
    const f = fixture();
    vi.mocked(f.repo.hasSigningRequests!).mockRejectedValue(new Error("Synthetic optional eligibility outage"));
    if (required === "scope") vi.mocked(f.permissions.scope).mockResolvedValueOnce(true).mockRejectedValueOnce(new Error("Synthetic required scope failure"));
    else vi.mocked(f.repo[required as "assets" | "versions" | "events"]).mockRejectedValueOnce(new Error(`Synthetic required ${required} failure`));
    await expect(f.service.get({ user: actor }, { id })).rejects.toThrow(`Synthetic required ${required} failure`);
  });

  it("retains deletion protection for sent files and rejects deletion tombstones", async () => {
    const f = fixture();
    vi.mocked(f.repo.hasSigningRequests!).mockResolvedValue(true);
    expect((await f.service.get({ user: actor }, { id })).canDeleteDraft).toBe(false);
    f.events.push({ id: "event", documentId: id, type: "draft_deleted", description: "Synthetic tombstone", actorUserId: 7, actorName: null, occurredAt: 2 });
    await expect(f.service.get({ user: actor }, { id })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

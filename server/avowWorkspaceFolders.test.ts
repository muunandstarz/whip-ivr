import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { getTableName } from "drizzle-orm";
import { MySqlDialect, QueryBuilder } from "drizzle-orm/mysql-core";
import { createAvowWorkspaceFolderService, assignWorkspaceFolderOnCreate } from "./avowWorkspaceFolders";
import { folderCreateInput, folderRenameInput, folderRemoveInput, folderMoveInput } from "../shared/avowWorkspaceFolders";
import { avowWorkspaceFolders as folders, avowWorkspaceFileFolders as assignments } from "../drizzle/avowWorkspaceFolderSchema";
import { avowWorkspaceDocuments as scopes, avowWorkspaceMembers as members, avowWorkspaceEvents as activity } from "../drizzle/avowWorkspaceSchema";
import { avowDocuments as documents, avowEvents as events } from "../drizzle/avowprintSchema";
import { avowWorkspaceDocumentPrivacy as privacy } from "../drizzle/avowWorkspacePrivacySchema";
import { eq } from "drizzle-orm";

const auth = vi.hoisted(() => ({ access: vi.fn() }));
vi.mock("./avowWorkspaceAccess", async original => ({ ...await original<typeof import("./avowWorkspaceAccess")>(), assertWorkspaceAccess: auth.access }));
vi.mock("./_core/env", () => ({ ENV: { ownerOpenId: "company-owner" } }));
const A = "00000000-0000-4000-8000-000000000001";
const B = "00000000-0000-4000-8000-000000000002";
const D = "00000000-0000-4000-8000-000000000003";
const E = "00000000-0000-4000-8000-000000000004";
const user = { id: 7, openId: "ordinary", role: "user", avowGoogleVerified: true as const };
const context = { user };
const row = (id = A, ownerUserId = 7) => ({ id, ownerUserId, name: id === A ? "Alpha" : "Beta", revision: 1, createdAt: 100, updatedAt: 100 });
const doc = (id = D, ownerUserId = 7) => ({ id, ownerUserId, kind: "standalone", title: "Immutable source", revision: 12, draft: { recipients: ["private"] }, currentVersionId: "sealed", createdAt: 50, updatedAt: 50, sentSnapshot: "unchanged", completedPdf: "bytes", seal: "same" });
const assignment = (documentId = D, folderId = A) => ({ documentId, folderId, updatedByUserId: 7, createdAt: 100, updatedAt: 100 });
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; };

/** In-memory SQL-shaped adapter. It models row locks, staged atomic writes and
 * repeatable-read snapshots without opening any DB/network connection. */
function memoryDatabase() {
  const dialect = new MySqlDialect();
  const names = { folders: getTableName(folders), assignments: getTableName(assignments), documents: getTableName(documents), scopes: getTableName(scopes), members: getTableName(members), events: getTableName(events), activity: getTableName(activity), privacy: getTableName(privacy) };
  type State = Map<string, Map<string, any>>;
  const state: State = new Map(Object.values(names).map(n => [n, new Map()]));
  const copy = (s: State): State => new Map([...s].map(([table, rows]) => [table, new Map([...rows].map(([id, value]) => [id, structuredClone(value)]))]));
  const key = (table: string, value: any) => String(table === names.assignments || table === names.scopes || table === names.privacy ? value.documentId : table === names.members ? value.userId : value.id);
  const locks = new Map<string, { owner: number; release: ReturnType<typeof deferred> }>();
  const operations: { tx: number; kind: string; table: string; id?: string; patch?: any }[] = [];
  let nextTx = 0;
  let hook: ((op: { tx: number; table: string; id: string }) => Promise<void>) | undefined;
  const rows = (table: any) => [...state.get(getTableName(table))!.values()].map(v => structuredClone(v));
  const seed = (table: any, values: any[]) => { for (const value of values) state.get(getTableName(table))!.set(key(getTableName(table), value), structuredClone(value)); };
  function connection(tx = 0) {
    const owned = new Set<string>();
    const pending: ((s: State) => void)[] = [];
    let snapshot: State | undefined;
    const view = (current: boolean) => { const s = copy(current ? state : (snapshot ??= copy(state))); for (const change of pending) change(s); return s; };
    async function lock(table: string, id: string) {
      if (!tx) throw new Error("FOR UPDATE outside transaction");
      const k = `${table}:${id}`;
      while (locks.has(k) && locks.get(k)!.owner !== tx) await locks.get(k)!.release.promise;
      if (!owned.has(k)) {
        locks.set(k, { owner: tx, release: deferred() }); owned.add(k);
        operations.push({ tx, kind: "lock", table, id });
        await hook?.({ tx, table, id });
      }
    }
    function query(projection?: any) {
      let table: string; let condition: any; let locking = false; let cap: number | undefined;
      const q: any = {
        from(t: any) { table = getTableName(t); return q; }, where(c: any) { condition = c; return q; },
        for() { locking = true; return q; }, limit(n: number) { cap = n; return q; }, orderBy() { return q; },
        then(resolve: any, reject: any) { return (async () => {
          const rendered = condition ? dialect.sqlToQuery(condition) : { sql: "", params: [] };
          const id = rendered.params[0];
          if (locking) await lock(table, String(id));
          operations.push({ tx, kind: locking ? "current-read" : "snapshot-read", table, id: String(id ?? "") });
          const s = view(locking); let result = [...s.get(table)!.values()];
          if (condition) {
            if (table === names.assignments && rendered.sql.includes("`folder_id`")) {
              result = result.filter(r => r.folderId === id);
              if (rendered.sql.includes("exists")) result = result.filter(r => live(s, r.documentId));
            } else if (table === names.events) result = result.filter(r => r.documentId === id && r.type === "draft_deleted");
            else result = result.filter(r => key(table, r) === String(id));
          }
          if (table === names.folders && projection?.documentCount) {
            const visibility = dialect.sqlToQuery(projection.documentCount);
            expect(visibility.sql).toContain("avowprint_workspace_document_privacy");
            const actorId = Number(visibility.params[0]);
            result = result.map(r => ({ ...r, documentCount: [...s.get(names.assignments)!.values()].filter(a => a.folderId === r.id && live(s, a.documentId, actorId)).length })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
          }
          if (cap !== undefined) result = result.slice(0, cap);
          return structuredClone(result);
        })().then(resolve, reject); },
      }; return q;
    }
    function live(s: State, id: string, actorId?: number) {
      const d = s.get(names.documents)!.get(id), scope = s.get(names.scopes)!.get(id);
      const state = s.get(names.privacy)!.get(id);
      const visible = actorId === undefined || !state || (state.ownerUserId === d?.ownerUserId && (!state.confidential || d?.ownerUserId === actorId));
      return !!d && visible && d.kind === "standalone" && scope?.ownerUserId === d.ownerUserId && ![...s.get(names.events)!.values()].some(e => e.documentId === id && e.type === "draft_deleted");
    }
    const db: any = {
      select: query,
      insert(t: any) { const table = getTableName(t); return { async values(value: any) {
        operations.push({ tx, kind: "insert", table, patch: structuredClone(value) });
        if (view(true).get(table)!.has(key(table, value))) throw new Error("duplicate primary key");
        pending.push(s => { s.get(table)!.set(key(table, value), structuredClone(value)); });
        return [{ affectedRows: 1 }];
      } }; },
      update(t: any) { const table = getTableName(t); return { set(patch: any) { return { async where(c: any) {
        const id = dialect.sqlToQuery(c).params[0];
        operations.push({ tx, kind: "update", table, id: String(id), patch: structuredClone(patch) });
        pending.push(s => { const value = s.get(table)!.get(String(id)); if (value) s.get(table)!.set(String(id), { ...value, ...patch }); });
        return [{ affectedRows: 1 }];
      } }; } }; },
      delete(t: any) { const table = getTableName(t); return { async where(c: any) {
        const rendered = dialect.sqlToQuery(c); const id = rendered.params[0];
        operations.push({ tx, kind: "delete", table, id: String(id) });
        pending.push(s => { for (const [k, value] of s.get(table)!) if (table === names.assignments && rendered.sql.includes("`folder_id`") ? value.folderId === id : k === String(id)) s.get(table)!.delete(k); });
        return [{ affectedRows: 1 }];
      } }; },
      async transaction(fn: any) {
        const child = connection(++nextTx);
        try { const result = await fn(child.db); child.commit(); return result; }
        finally { child.release(); }
      },
    };
    return { db, commit() { for (const change of pending) change(state); }, release() { for (const k of owned) { const held = locks.get(k)!; locks.delete(k); held.release.resolve(); } } };
  }
  const db = connection().db;
  return { db, names, operations, rows, seed, hook(fn: typeof hook) { hook = fn; } };
}
function fixture(options: { owner?: number; assigned?: string | null; documentId?: string; company?: boolean } = {}) {
  const f = memoryDatabase();
  f.seed(folders, [row(A), row(B)]); f.seed(documents, [doc(options.documentId ?? D, options.owner ?? 7)]);
  if (options.company !== false) f.seed(scopes, [{ documentId: options.documentId ?? D, ownerUserId: options.owner ?? 7, createdAt: 50 }]);
  if (options.assigned !== null) f.seed(assignments, [assignment(options.documentId ?? D, options.assigned ?? A)]);
  let id = 10;
  const service = createAvowWorkspaceFolderService({ database: async () => f.db, now: () => 1000, id: () => `00000000-0000-4000-8000-${String(id++).padStart(12, "0")}` });
  return { ...f, service };
}
beforeEach(() => { auth.access.mockReset(); auth.access.mockResolvedValue({ workspace: true, workspaceAdmin: false, claimsDesk: false, companyOwner: false }); });

describe("strict folder contracts", () => {
  it("trims bounded names and rejects private/nested/extra fields", () => {
    expect(folderCreateInput.parse({ name: "  Company  " })).toEqual({ name: "Company" });
    for (const name of ["", "   ", "x".repeat(81)]) expect(folderCreateInput.safeParse({ name }).success).toBe(false);
    expect(folderCreateInput.safeParse({ name: "Company", private: true }).success).toBe(false);
    expect(folderCreateInput.safeParse({ name: "Company", parentId: A }).success).toBe(false);
  });
  it("requires UUIDs, revision integers and explicit expected assignment", () => {
    expect(folderRenameInput.safeParse({ id: A, name: "Renamed", revision: 1 }).success).toBe(true);
    for (const revision of [0, -1, 1.2]) expect(folderRemoveInput.safeParse({ id: A, revision }).success).toBe(false);
    expect(folderMoveInput.safeParse({ documentId: D, folderId: null }).success).toBe(false);
    expect(folderMoveInput.safeParse({ documentId: "legacy", folderId: null, expectedFolderId: null }).success).toBe(false);
    expect(folderRemoveInput.safeParse({ id: A, revision: 1, force: true }).success).toBe(false);
    expect(folderRenameInput.safeParse({ id: A, name: "x", revision: 1, private: true }).success).toBe(false);
    expect(folderMoveInput.safeParse({ documentId: D, folderId: null, expectedFolderId: A, sender: 7 }).success).toBe(false);
  });
});
describe("company Google authorization and folder management", () => {
  it.each([null, { id: 7, role: "admin", openId: "company-owner" }, { ...user, isCron: true }, { ...user, impersonating: true }])("rejects untrusted actor %j before storage", async actor => {
    const f = fixture(); await expect(f.service.list({ user: actor })).rejects.toBeDefined(); expect(f.operations).toHaveLength(0);
  });
  it("honors assertWorkspaceAccess rejection even with the Google marker", async () => {
    auth.access.mockRejectedValue(new Error("denied")); const f = fixture();
    await expect(f.service.create(context, { name: "Folder" })).rejects.toThrow("denied"); expect(f.operations).toHaveLength(0);
  });
  it("any admitted Google actor creates without a member/invite row", async () => {
    const f = fixture(); const result = await f.service.create(context, { name: "  New  " });
    expect(f.rows(folders).find(r => r.id === result.id)).toMatchObject({ name: "New", ownerUserId: 7, revision: 1 });
    expect(f.rows(activity)[0]).toMatchObject({ actorUserId: 7, action: "folder_created", createdAt: 1000 });
    expect(f.operations.some(o => o.table === f.names.members)).toBe(false);
  });
  it("all company users list all folders and count only live company documents", async () => {
    const f = fixture(); f.seed(folders, [row(B, 8)]);
    f.seed(documents, [doc(E)]); f.seed(scopes, [{ documentId: E, ownerUserId: 7 }]); f.seed(assignments, [assignment(E, A)]);
    f.seed(events, [{ id: "tombstone", documentId: E, type: "draft_deleted" }]);
    expect(await f.service.list(context)).toEqual([{ ...row(A), documentCount: 1, canManage: true }, { ...row(B, 8), documentCount: 0, canManage: false }]);
    auth.access.mockResolvedValue({ workspace: true, workspaceAdmin: true });
    expect((await f.service.list(context)).every(r => r.canManage)).toBe(true);
  });
  it("creator may rename a nonempty shared folder; only sidecar revision changes", async () => {
    const f = fixture(); const before = f.rows(documents);
    await expect(f.service.rename(context, { id: A, name: "  Renamed  ", revision: 1 })).resolves.toEqual({ success: true });
    expect(f.rows(folders)[0]).toMatchObject({ name: "Renamed", revision: 2, updatedAt: 1000 }); expect(f.rows(documents)).toEqual(before);
  });
  it.each([false, true])("global admin cannot manage another creator with active=%s but no appointed workspace role", async active => {
    const f = fixture(); f.seed(folders, [row(A, 8)]); f.seed(members, [{ userId: 7, role: "member", active, claimsAccess: true }]);
    await expect(f.service.rename({ user: { ...user, role: "admin" } }, { id: A, name: "Hijack", revision: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it.each([true, false])("only an active appointed admin can manage another creator, active=%s", async active => {
    const f = fixture(); f.seed(folders, [row(A, 8)]); f.seed(members, [{ userId: 7, role: "admin", active }]);
    const operation = f.service.rename(context, { id: A, name: "Managed", revision: 1 });
    if (active) await expect(operation).resolves.toEqual({ success: true }); else await expect(operation).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("stale rename and removal fail; nonempty removal never deletes any file", async () => {
    const f = fixture(); const before = f.rows(documents);
    await expect(f.service.rename(context, { id: A, name: "Stale", revision: 2 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(f.service.remove(context, { id: A, revision: 2 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(f.service.remove(context, { id: A, revision: 1 })).rejects.toThrow(/not empty/);
    expect(f.rows(documents)).toEqual(before); expect(f.rows(assignments)).toHaveLength(1); expect(f.rows(activity)).toHaveLength(0);
  });
  it("removes only a tombstoned assignment and empty folder; retains native history", async () => {
    const f = fixture(); f.seed(events, [{ id: "deleted", documentId: D, type: "draft_deleted" }]); const before = f.rows(documents), history = f.rows(events);
    await f.service.remove(context, { id: A, revision: 1 });
    expect(f.rows(assignments)).toHaveLength(0); expect(f.rows(folders)).toHaveLength(1); expect(f.rows(documents)).toEqual(before); expect(f.rows(events)).toEqual(history);
  });
});
describe("sender-only native-locked organizational moves", () => {
  it.each(["draft", "sent", "completed"])("moves %s using only assignment/activity writes", async status => {
    const f = fixture(); f.seed(documents, [{ ...doc(), signingStatus: status }]); const before = f.rows(documents);
    await f.service.move(context, { documentId: D, folderId: B, expectedFolderId: A });
    expect(f.rows(assignments)[0]).toMatchObject({ folderId: B, updatedByUserId: 7 }); expect(f.rows(documents)).toEqual(before); expect(f.rows(events)).toHaveLength(0);
    expect(f.rows(activity)[0]).toMatchObject({ action: "file_folder_moved", actorUserId: 7 });
    expect(JSON.parse(f.rows(activity)[0].description)).toEqual({ documentId: D, previousFolderId: A, folderId: B });
    const locked = f.operations.filter(o => o.kind === "lock");
    expect(locked[0].table).toBe(f.names.documents);
    expect(locked.filter(o => o.table === f.names.folders).map(o => o.id)).toEqual([A, B]);
    expect(locked.findIndex(o => o.table === f.names.assignments)).toBeGreaterThan(locked.findIndex(o => o.table === f.names.folders && o.id === B));
  });
  it("absence means Unfiled and explicit Unfiled removes assignment", async () => {
    const f = fixture({ assigned: null }); await f.service.move(context, { documentId: D, folderId: A, expectedFolderId: null });
    expect(f.rows(assignments)).toHaveLength(1); await f.service.move(context, { documentId: D, folderId: null, expectedFolderId: A }); expect(f.rows(assignments)).toHaveLength(0);
  });
  it("same-folder retry is a checked no-op without redundant event", async () => {
    const f = fixture(); await f.service.move(context, { documentId: D, folderId: A, expectedFolderId: A });
    expect(f.rows(activity)).toHaveLength(0); expect(f.operations.filter(o => o.kind === "update")).toHaveLength(0);
  });
  it.each([{ owner: 8 }, { company: false }])("rejects another sender or Claims scope %j even for Google global admin", async options => {
    const f = fixture(options); await expect(f.service.move({ user: { ...user, role: "admin" } }, { documentId: D, folderId: B, expectedFolderId: A })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.rows(assignments)[0].folderId).toBe(A); expect(f.rows(activity)).toHaveLength(0); expect(f.operations[0]).toMatchObject({ kind: "lock", table: f.names.documents });
  });
  it("rejects native deleted draft before scope/owner/assignment/folder checks", async () => {
    const f = fixture(); f.seed(events, [{ id: "deleted", documentId: D, type: "draft_deleted" }]);
    await expect(f.service.move(context, { documentId: D, folderId: B, expectedFolderId: A })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.operations.some(o => o.table === f.names.scopes || o.table === f.names.folders || o.table === f.names.assignments)).toBe(false);
  });
  it("rejects forged company sender registry and malformed Total Loss company scope", async () => {
    for (const mode of ["sender", "total_loss"]) {
      const f = fixture(); if (mode === "sender") f.seed(scopes, [{ documentId: D, ownerUserId: 8 }]); else f.seed(documents, [{ ...doc(), kind: "total_loss" }]);
      await expect(f.service.move(context, { documentId: D, folderId: B, expectedFolderId: A })).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
  });
  it("checks expected current folder and rejects missing target", async () => {
    const f = fixture(); await expect(f.service.move(context, { documentId: D, folderId: B, expectedFolderId: null })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(f.service.move(context, { documentId: D, folderId: E, expectedFolderId: A })).rejects.toMatchObject({ code: "NOT_FOUND" }); expect(f.rows(assignments)[0].folderId).toBe(A);
  });
});
describe("concurrency serialization", () => {
  it.each([null, A])("concurrent moves from %s allow exactly one expected-current winner", async source => {
    const f = fixture({ assigned: source }); const results = await Promise.allSettled([
      f.service.move(context, { documentId: D, folderId: B, expectedFolderId: source }),
      f.service.move(context, { documentId: D, folderId: source === null ? A : null, expectedFolderId: source }),
    ]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1); expect(results.filter(r => r.status === "rejected")).toHaveLength(1);
    expect(f.rows(activity)).toHaveLength(1); expect(f.rows(assignments)).toHaveLength(1);
  });
  it("move wins target lock; removal then observes committed assignment and fails nonempty", async () => {
    const f = fixture({ assigned: null }); const entered = deferred(), release = deferred();
    f.hook(async op => { if (op.table === f.names.folders && op.id === B && op.tx === 1) { entered.resolve(); await release.promise; } });
    const move = f.service.move(context, { documentId: D, folderId: B, expectedFolderId: null }); await entered.promise;
    const remove = f.service.remove(context, { id: B, revision: 1 }); release.resolve(); await move;
    await expect(remove).rejects.toThrow(/not empty/); expect(f.rows(assignments)[0].folderId).toBe(B); expect(f.rows(folders).some(r => r.id === B)).toBe(true);
  });
  it("removal wins target lock; later move cannot attach to the removed folder", async () => {
    const f = fixture({ assigned: null }); const entered = deferred(), release = deferred();
    f.hook(async op => { if (op.table === f.names.folders && op.id === B && op.tx === 1) { entered.resolve(); await release.promise; } });
    const remove = f.service.remove(context, { id: B, revision: 1 }); await entered.promise;
    const move = f.service.move(context, { documentId: D, folderId: B, expectedFolderId: null }); release.resolve(); await remove;
    await expect(move).rejects.toMatchObject({ code: "NOT_FOUND" }); expect(f.rows(assignments)).toHaveLength(0);
  });
  it("opposite source/target moves acquire folder locks in deterministic order without deadlock", async () => {
    const f = fixture(); f.seed(documents, [doc(E)]); f.seed(scopes, [{ documentId: E, ownerUserId: 7 }]); f.seed(assignments, [assignment(E, B)]);
    await Promise.all([f.service.move(context, { documentId: D, folderId: B, expectedFolderId: A }), f.service.move(context, { documentId: E, folderId: A, expectedFolderId: B })]);
    for (const tx of [1, 2]) expect(f.operations.filter(o => o.tx === tx && o.kind === "lock" && o.table === f.names.folders).map(o => o.id)).toEqual([A, B]);
    expect(f.rows(assignments).map(r => r.folderId)).toEqual([B, A]);
  });
  it("concurrent rename revision permits only one winner", async () => {
    const f = fixture(); const result = await Promise.allSettled([f.service.rename(context, { id: A, name: "One", revision: 1 }), f.service.rename(context, { id: A, name: "Two", revision: 1 })]);
    expect(result.filter(r => r.status === "fulfilled")).toHaveLength(1); expect(f.rows(folders)[0].revision).toBe(2); expect(f.rows(activity)).toHaveLength(1);
  });
  it("native deletion holds the SAME document lock and a waiting move sees its tombstone", async () => {
    const f = fixture(); const entered = deferred(), release = deferred();
    const deletion = f.db.transaction(async (tx: any) => {
      await tx.select().from(documents).where(eq(documents.id, D)).for("update"); entered.resolve(); await release.promise;
      await tx.insert(events).values({ id: "deleted", documentId: D, type: "draft_deleted" });
    });
    await entered.promise; const move = f.service.move(context, { documentId: D, folderId: B, expectedFolderId: A }); release.resolve(); await deletion;
    await expect(move).rejects.toMatchObject({ code: "NOT_FOUND" }); expect(f.rows(assignments)[0].folderId).toBe(A); expect(f.rows(activity)).toHaveLength(0);
  });
});
describe("atomic create-in-folder hook", () => {
  it("locks folder and assigns in the caller's native transaction with separate activity", async () => {
    const f = memoryDatabase(); f.seed(folders, [row()]);
    await f.db.transaction(async (tx: any) => {
      await tx.insert(documents).values(doc()); await tx.insert(scopes).values({ documentId: D, ownerUserId: 7 });
      await assignWorkspaceFolderOnCreate(tx, D, 7, A);
    });
    expect(f.rows(documents)).toHaveLength(1); expect(f.rows(assignments)[0]).toMatchObject({ documentId: D, folderId: A }); expect(f.rows(events)).toHaveLength(0); expect(f.rows(activity)).toHaveLength(1);
  });
  it("a deleted/missing target rolls back document and scope as well as assignment", async () => {
    const f = memoryDatabase();
    await expect(f.db.transaction(async (tx: any) => {
      await tx.insert(documents).values(doc()); await tx.insert(scopes).values({ documentId: D, ownerUserId: 7 }); await assignWorkspaceFolderOnCreate(tx, D, 7, A);
    })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.rows(documents)).toHaveLength(0); expect(f.rows(scopes)).toHaveLength(0); expect(f.rows(assignments)).toHaveLength(0);
  });
});

describe("additional folder safety regressions", () => {
  it("hides confidential file counts from other members/admins but retains the actual nonempty-folder guard without titles or IDs", async () => {
    const f = fixture({ owner: 8 });
    f.seed(privacy, [{ documentId: D, ownerUserId: 8, confidential: true, revision: 1, updatedAt: 100 }]);
    for (const workspaceAdmin of [false, true]) {
      auth.access.mockResolvedValue({ workspace: true, workspaceAdmin });
      const result = await f.service.list(context);
      expect(result[0].documentCount).toBe(0);
      expect(JSON.stringify(result)).not.toContain("Immutable source");
      expect(JSON.stringify(result)).not.toContain(D);
      const rejection = await f.service.remove(context, { id: A, revision: 1 }).catch(error => error);
      expect(rejection).toMatchObject({ code: "CONFLICT" });
      expect(rejection.message).not.toMatch(/Immutable source|00000000-0000-4000-8000-000000000003|1 file/);
    }
    expect((await f.service.list({ user: { ...user, id: 8 } }))[0].documentCount).toBe(1);
    expect(f.rows(assignments)).toHaveLength(1); expect(f.rows(documents)).toHaveLength(1);
    expect(f.rows(activity)).toHaveLength(0);
  });

  it("list counts exclude legacy and mismatched company-owner sidecars", async () => {
    for (const mode of ["legacy", "mismatched"]) {
      const f = fixture({ company: false });
      if (mode === "mismatched") f.seed(scopes, [{ documentId: D, ownerUserId: 8 }]);
      expect((await f.service.list(context))[0].documentCount).toBe(0);
    }
  });
  it("removing a truly empty folder retains all native files and assignments elsewhere", async () => {
    const f = fixture(); const before = f.rows(documents), assigned = f.rows(assignments);
    await f.service.remove(context, { id: B, revision: 1 });
    expect(f.rows(folders)).toEqual([row(A)]); expect(f.rows(documents)).toEqual(before); expect(f.rows(assignments)).toEqual(assigned);
    expect(f.rows(activity)[0]).toMatchObject({ actorUserId: 7, action: "folder_removed" });
  });
  it("move-out wins source lock; removal observes the now-empty source and succeeds", async () => {
    const f = fixture(); const entered = deferred(), release = deferred();
    f.hook(async op => { if (op.table === f.names.folders && op.id === A && op.tx === 1) { entered.resolve(); await release.promise; } });
    const move = f.service.move(context, { documentId: D, folderId: B, expectedFolderId: A }); await entered.promise;
    const remove = f.service.remove(context, { id: A, revision: 1 }); release.resolve(); await move; await remove;
    expect(f.rows(folders)).toEqual([row(B)]); expect(f.rows(assignments)[0].folderId).toBe(B);
  });
  it("removal first sees a nonempty source, fails without locks on its native file, and move-out succeeds", async () => {
    const f = fixture(); const entered = deferred(), release = deferred();
    f.hook(async op => { if (op.table === f.names.folders && op.id === A && op.tx === 1) { entered.resolve(); await release.promise; } });
    const remove = f.service.remove(context, { id: A, revision: 1 }); await entered.promise;
    const move = f.service.move(context, { documentId: D, folderId: B, expectedFolderId: A }); release.resolve();
    await expect(remove).rejects.toThrow(/not empty/); await move;
    expect(f.rows(assignments)[0].folderId).toBe(B);
    expect(f.operations.filter(o => o.tx === 1 && o.kind === "lock").some(o => o.table === f.names.documents)).toBe(false);
  });
  it("activity failure rolls back native create, scope, and assignment together", async () => {
    const f = memoryDatabase(); f.seed(folders, [row()]);
    await expect(f.db.transaction(async (tx: any) => {
      const insert = tx.insert.bind(tx); tx.insert = (table: any) => table === activity ? { values: async () => { throw new Error("activity failure"); } } : insert(table);
      await tx.insert(documents).values(doc()); await tx.insert(scopes).values({ documentId: D, ownerUserId: 7 }); await assignWorkspaceFolderOnCreate(tx, D, 7, A);
    })).rejects.toThrow("activity failure");
    expect(f.rows(documents)).toHaveLength(0); expect(f.rows(scopes)).toHaveLength(0); expect(f.rows(assignments)).toHaveLength(0);
  });
});

describe("UUID lock-order canonicalization", () => {
  it("normalizes folder and document IDs to lowercase before comparison or sorting", () => {
    const upper = "AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE", lower = upper.toLowerCase();
    expect(folderRenameInput.parse({ id: upper, name: "Folder", revision: 1 }).id).toBe(lower);
    expect(folderRemoveInput.parse({ id: upper, revision: 1 }).id).toBe(lower);
    expect(folderMoveInput.parse({ documentId: upper, folderId: upper, expectedFolderId: upper })).toEqual({ documentId: lower, folderId: lower, expectedFolderId: lower });
  });
});

describe("folder visible-count SQL execution, not a filtered DTO mock", () => {
  it("counts only public and native-creator confidential assignments; admin gets no extra visibility", async () => {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    const sqlite = new DatabaseSync(":memory:");
    try {
      sqlite.exec(`
        create table avowprint_workspace_folders (id text primary key, name text, owner_user_id integer, revision integer, created_at integer, updated_at integer);
        create table avowprint_workspace_file_folders (document_id text primary key, folder_id text);
        create table avowprint_documents (id text primary key, owner_user_id integer, kind text);
        create table avowprint_workspace_documents (document_id text primary key, owner_user_id integer);
        create table avowprint_workspace_document_privacy (document_id text primary key, owner_user_id integer, confidential integer, revision integer, updated_at integer);
        create table avowprint_events (document_id text, type text);
        insert into avowprint_workspace_folders values ('shared', 'Shared', 7, 1, 1, 1);
        insert into avowprint_documents values ('public', 8, 'standalone'), ('private', 8, 'standalone'), ('mine-private', 7, 'standalone'), ('forged', 8, 'standalone'), ('deleted-private', 7, 'standalone'), ('legacy', 7, 'standalone');
        insert into avowprint_workspace_documents values ('public', 8), ('private', 8), ('mine-private', 7), ('forged', 8), ('deleted-private', 7);
        insert into avowprint_workspace_document_privacy values ('private', 8, 1, 1, 1), ('mine-private', 7, 1, 1, 1), ('forged', 7, 0, 1, 1), ('deleted-private', 7, 1, 1, 1);
        insert into avowprint_events values ('deleted-private', 'draft_deleted');
        insert into avowprint_workspace_file_folders values ('public', 'shared'), ('private', 'shared'), ('mine-private', 'shared'), ('forged', 'shared'), ('deleted-private', 'shared'), ('legacy', 'shared');
      `);
      const compiled: { sql: string; params: unknown[] }[] = [];
      const db: any = { select(fields: any) { return { from(table: any) { return { async orderBy(...order: any[]) {
        const query = new MySqlDialect().sqlToQuery(new QueryBuilder().select(fields).from(table).orderBy(...order).getSQL());
        compiled.push(query);
        const statement = sqlite.prepare(query.sql); statement.setReturnArrays(true);
        return statement.all(...query.params as any[]).map(row => Object.fromEntries(Object.keys(fields).map((key, index) => [key, (row as unknown as unknown[])[index]])));
      } }; } }; } };
      const service = createAvowWorkspaceFolderService({ database: async () => db });
      for (const workspaceAdmin of [false, true]) {
        auth.access.mockResolvedValue({ workspace: true, workspaceAdmin });
        expect((await service.list(context))[0].documentCount).toBe(2);
      }
      expect((await service.list({ user: { ...user, id: 8 } }))[0].documentCount).toBe(2);
      for (const query of compiled) {
        expect(query.sql).toContain("avowprint_workspace_document_privacy");
        expect(query.sql).toContain("count(*)");
        expect(query.sql).not.toMatch(/title|draft`|storage_key|snapshot/);
        expect(query.params).toHaveLength(1);
      }
      sqlite.exec("drop table avowprint_workspace_document_privacy");
      await expect(service.list(context)).rejects.toThrow();
    } finally { sqlite.close(); }
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, getTableName } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { createAvowWorkspaceTemplateService } from "./avowWorkspaceTemplates";
import { compositionSchema, templateCreateInput, templateUpdateInput, templateRemoveInput, templateUseInput } from "../shared/avowWorkspaceTemplates";
import { avowWorkspaceTemplates as templates } from "../drizzle/avowWorkspaceTemplateSchema";
import { avowWorkspaceMembers as members, avowWorkspaceEvents as events } from "../drizzle/avowWorkspaceSchema";

const auth = vi.hoisted(() => ({ access: vi.fn() }));
vi.mock("./avowWorkspaceAccess", async original => ({ ...await original<typeof import("./avowWorkspaceAccess")>(), assertWorkspaceAccess: auth.access }));
vi.mock("./_core/env", () => ({ ENV: { ownerOpenId: "synthetic-owner" } }));
const A = "00000000-0000-4000-8000-000000000001", B = "00000000-0000-4000-8000-000000000002";
const user = { id: 7, openId: "synthetic-user", role: "user", avowGoogleVerified: true as const };
const context = { user };
const content = { name: "Alpha", title: "Synthetic title", body: "  Exact synthetic wording.\n\nParagraph two.  " };
const row = (id = A, ownerUserId = 7) => ({ id, ...content, ownerUserId, revision: 1, createdAt: 100, updatedAt: 100 });
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; };

/** SQL-shaped synthetic adapter: CURRENT row locks, staged atomic writes, CAS.
 * Only the three allowed sidecar tables exist, so any native/history access
 * fails rather than merely hiding a side effect. No database/network is opened. */
function fixture() {
  const dialect = new MySqlDialect();
  const names = { templates: getTableName(templates), members: getTableName(members), events: getTableName(events) };
  type State = Map<string, Map<string, any>>;
  const state: State = new Map(Object.values(names).map(name => [name, new Map()]));
  const key = (name: string, value: any) => String(name === names.members ? value.userId : value.id);
  const copy = (s: State): State => new Map(Array.from(s, ([name, values]) => [name, new Map(Array.from(values, ([id, value]) => [id, structuredClone(value)]))]));
  const rows = (table: any) => Array.from(state.get(getTableName(table))!.values(), value => structuredClone(value));
  const seed = (table: any, values: any[]) => { const name = getTableName(table); for (const value of values) state.get(name)!.set(key(name, value), structuredClone(value)); };
  const locks = new Map<string, { owner: number; release: ReturnType<typeof deferred> }>();
  const operations: { tx: number; kind: string; table: string; id?: string; params?: unknown[] }[] = [];
  let sequence = 0, forceCasFailure = false, eventFailure = false;
  let hook: ((op: { tx: number; table: string; id: string }) => Promise<void>) | undefined;
  function connection(tx = 0) {
    const owned = new Set<string>(), pending: ((s: State) => void)[] = [];
    const view = () => { const s = copy(state); for (const change of pending) change(s); return s; };
    async function lock(table: string, id: string) {
      if (!tx) throw new Error("FOR UPDATE outside transaction");
      const k = `${table}:${id}`;
      while (locks.has(k) && locks.get(k)!.owner !== tx) await locks.get(k)!.release.promise;
      if (!owned.has(k)) {
        locks.set(k, { owner: tx, release: deferred() }); owned.add(k);
        operations.push({ tx, kind: "lock", table, id }); await hook?.({ tx, table, id });
      }
    }
    const db: any = {
      select() {
        let table: string, condition: any, locking = false, limit: number | undefined, sorted = false;
        const q: any = {
          from(t: any) { table = getTableName(t); return q; }, where(c: any) { condition = c; return q; },
          for() { locking = true; return q; }, limit(n: number) { limit = n; return q; }, orderBy() { sorted = true; return q; },
          then(resolve: any, reject: any) { return (async () => {
            const params = condition ? dialect.sqlToQuery(condition).params : [];
            if (locking) await lock(table, String(params[0]));
            operations.push({ tx, kind: locking ? "current-read" : "read", table, params });
            let result = Array.from(view().get(table)!.values());
            if (condition) result = result.filter(value => key(table, value) === String(params[0]));
            if (sorted) result.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
            if (limit !== undefined) result = result.slice(0, limit);
            return structuredClone(result);
          })().then(resolve, reject); },
        }; return q;
      },
      insert(t: any) { const table = getTableName(t); return { async values(value: any) {
        operations.push({ tx, kind: "insert", table });
        if (eventFailure && table === names.events) throw new Error("synthetic activity failure");
        if (view().get(table)!.has(key(table, value))) throw new Error("duplicate");
        pending.push(s => s.get(table)!.set(key(table, value), structuredClone(value)));
        return [{ affectedRows: 1 }];
      } }; },
      update(t: any) { const table = getTableName(t); return { set(patch: any) { return { async where(c: any) {
        const params = dialect.sqlToQuery(c).params, id = String(params[0]);
        operations.push({ tx, kind: "update", table, id, params });
        const current = view().get(table)!.get(id);
        if (forceCasFailure || !current || (params.length > 1 && current.revision !== params[1])) return [{ affectedRows: 0 }];
        pending.push(s => s.get(table)!.set(id, { ...s.get(table)!.get(id), ...structuredClone(patch) }));
        return [{ affectedRows: 1 }];
      } }; } }; },
      delete(t: any) { const table = getTableName(t); return { async where(c: any) {
        const params = dialect.sqlToQuery(c).params, id = String(params[0]);
        operations.push({ tx, kind: "delete", table, id, params });
        const current = view().get(table)!.get(id);
        if (forceCasFailure || !current || current.revision !== params[1]) return [{ affectedRows: 0 }];
        pending.push(s => { s.get(table)!.delete(id); }); return [{ affectedRows: 1 }];
      } }; },
      async transaction(fn: any) {
        const child = connection(++sequence);
        try { const result = await fn(child.db); child.commit(); return result; } finally { child.release(); }
      },
    };
    return { db, commit() { for (const change of pending) change(state); }, release() { for (const k of owned) { const held = locks.get(k)!; locks.delete(k); held.release.resolve(); } } };
  }
  const db = connection().db; let id = 10;
  const service = createAvowWorkspaceTemplateService({ database: async () => db, now: () => 1000, id: () => `00000000-0000-4000-8000-${String(id++).padStart(12, "0")}` });
  seed(templates, [row()]);
  return { db, names, operations, rows, seed, service, hook(fn: typeof hook) { hook = fn; }, failCas() { forceCasFailure = true; }, failEvent() { eventFailure = true; } };
}
beforeEach(() => {
  auth.access.mockReset();
  auth.access.mockResolvedValue({ workspace: true, workspaceAdmin: false, claimsDesk: false, companyOwner: false });
});

describe("strict template and unfinished composition contracts", () => {
  it("blank composition is valid on draft save, has no defaults, rejects unknowns", () => {
    expect(compositionSchema.parse({ body: "" })).toEqual({ body: "" });
    expect(compositionSchema.safeParse({}).success).toBe(false);
    expect(compositionSchema.safeParse({ body: "x".repeat(30_001) }).success).toBe(false);
    expect(compositionSchema.safeParse({ body: "", html: true }).success).toBe(false);
  });
  it("trims names/titles but preserves body and rejects blank/oversized/extra content", () => {
    expect(templateCreateInput.parse({ ...content, name: " Alpha ", title: " Title " })).toEqual({ ...content, title: "Title" });
    for (const invalid of [{ name: " " }, { name: "x".repeat(81) }, { title: " " }, { title: "x".repeat(257) }, { body: "\n  " }, { body: "x".repeat(30_001) }, { private: true }, { recipients: [] }])
      expect(templateCreateInput.safeParse({ ...content, ...invalid }).success).toBe(false);
  });
  it("requires UUIDs and integer positive revisions and accepts only an optional UUID folder on use", () => {
    expect(templateUpdateInput.parse({ ...content, id: A.toUpperCase(), revision: 1 }).id).toBe(A);
    for (const revision of [0, -1, 1.5]) expect(templateRemoveInput.safeParse({ id: A, revision }).success).toBe(false);
    expect(templateRemoveInput.safeParse({ id: "claims-id", revision: 1 }).success).toBe(false);
    expect(templateUseInput.parse({ id: A, revision: 1, folderId: B })).toEqual({ id: A, revision: 1, folderId: B });
    for (const extra of [{ folderId: null }, { folderId: "x" }, { recipients: [] }, { ownerUserId: 9 }, { workspace: true }])
      expect(templateUseInput.safeParse({ id: A, revision: 1, ...extra }).success).toBe(false);
  });
});
describe("company Google template authorization", () => {
  it.each([null, { id: 7, role: "admin", openId: "synthetic-owner" }, { ...user, isCron: true }, { ...user, impersonating: true }, { ...user, isImpersonating: true }, { ...user, role: "admin", handlerProfileId: 1 }, { ...user, id: 0 }])("rejects untrusted actor %j before sidecar access", async actor => {
    const f = fixture(); await expect(f.service.list({ user: actor })).rejects.toBeDefined(); expect(f.operations).toHaveLength(0);
  });
  it.each([{ "x-impersonate-handler-id": "1" }, { cookie: "whip_handler_preview=1" }])("rejects preview transport %j", async headers => {
    const f = fixture(); await expect(f.service.create({ user, req: { headers } }, content)).rejects.toMatchObject({ code: "FORBIDDEN" }); expect(f.operations).toHaveLength(0);
  });
  it("honors workspace admission and rechecks it in mutations", async () => {
    const f = fixture(); auth.access.mockRejectedValue(new Error("synthetic denial"));
    await expect(f.service.create(context, content)).rejects.toThrow("synthetic denial"); expect(f.operations).toHaveLength(0);
    auth.access.mockResolvedValueOnce({ workspace: true }).mockRejectedValueOnce(new Error("revoked"));
    await expect(f.service.create(context, content)).rejects.toThrow("revoked"); expect(f.rows(events)).toHaveLength(0);
  });
  it("allows nonmembers to list/create/use and never writes native documents/history", async () => {
    const f = fixture(); f.seed(templates, [row(B, 8)]);
    expect(await f.service.list(context)).toEqual([{ ...row(), canManage: true }, { ...row(B, 8), canManage: false }]);
    const result = await f.service.create(context, { ...content, name: "  New  " });
    expect(f.rows(templates).find(r => r.id === result.id)).toMatchObject({ name: "New", body: content.body, ownerUserId: 7, revision: 1, createdAt: 1000 });
    expect(await f.service.getForUse(context, { id: B, revision: 1 })).toEqual({ title: content.title, composition: { body: content.body } });
    expect(f.operations.some(op => op.table === f.names.members)).toBe(false);
    expect(f.rows(events)[0]).toMatchObject({ actorUserId: 7, action: "template_created", createdAt: 1000 });
  });
  it.each([undefined, { userId: 7, role: "none", active: false, claimsAccess: true }])("creator manages despite missing/inactive member metadata %j", async member => {
    const f = fixture(); if (member) f.seed(members, [member]);
    await expect(f.service.update(context, { ...content, id: A, revision: 1, title: "Updated" })).resolves.toEqual({ success: true });
    expect(f.rows(templates)[0]).toMatchObject({ title: "Updated", revision: 2, updatedAt: 1000 });
    const locks = f.operations.filter(op => op.kind === "lock"); expect(locks.map(op => op.table)).toEqual([f.names.members, f.names.templates]);
    expect(f.operations.find(op => op.kind === "update")?.params).toEqual([A, 1]);
  });
  it.each([{ role: "member", active: true }, { role: "admin", active: false }, { role: "none", active: true }])("global/Claims admin cannot manage another creator with metadata %j", async metadata => {
    const f = fixture(); f.seed(templates, [row(A, 8)]); f.seed(members, [{ userId: 7, claimsAccess: true, ...metadata }]);
    auth.access.mockResolvedValue({ workspace: true, workspaceAdmin: true }); // stale projection MUST NOT confer authority
    await expect(f.service.update({ user: { ...user, role: "admin" } }, { ...content, id: A, revision: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.service.remove(context, { id: A, revision: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" }); expect(f.rows(events)).toHaveLength(0);
  });
  it.each(["active-admin", "owner"])("current %s may manage another creator", async mode => {
    const f = fixture(); f.seed(templates, [row(A, 8)]);
    if (mode === "active-admin") f.seed(members, [{ userId: 7, role: "admin", active: true }]);
    const ctx = { user: { ...user, openId: mode === "owner" ? "synthetic-owner" : user.openId } };
    await f.service.update(ctx, { ...content, id: A, revision: 1 }); await f.service.remove(ctx, { id: A, revision: 2 });
    expect(f.rows(templates)).toHaveLength(0); expect(f.rows(events).map(e => e.action)).toEqual(["template_updated", "template_removed"]);
    expect(f.rows(events).every(e => e.actorUserId === 7 && e.createdAt === 1000)).toBe(true);
  });
});
describe("template CAS, concurrency, rollback and copy independence", () => {
  it("rejects stale and missing templates without writes", async () => {
    const f = fixture();
    await expect(f.service.update(context, { ...content, id: A, revision: 2 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(f.service.remove(context, { id: A, revision: 2 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(f.service.getForUse(context, { id: A, revision: 2 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(f.service.getForUse(context, { id: B, revision: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" }); expect(f.rows(events)).toHaveLength(0);
  });
  it.each(["update", "remove"])("checks actual SQL affected rows for %s CAS", async method => {
    const f = fixture(); f.failCas();
    const operation = method === "update" ? f.service.update(context, { ...content, id: A, revision: 1 }) : f.service.remove(context, { id: A, revision: 1 });
    await expect(operation).rejects.toMatchObject({ code: "CONFLICT" }); expect(f.rows(templates)).toEqual([row()]); expect(f.rows(events)).toHaveLength(0);
  });
  it.each(["create", "update", "remove"])("rolls back %s if append-only activity fails", async method => {
    const f = fixture(); f.failEvent();
    const operation = method === "create" ? f.service.create(context, content) : method === "update" ? f.service.update(context, { ...content, id: A, revision: 1, body: "Changed" }) : f.service.remove(context, { id: A, revision: 1 });
    await expect(operation).rejects.toThrow("synthetic activity failure"); expect(f.rows(templates)).toEqual([row()]); expect(f.rows(events)).toHaveLength(0);
  });
  it("two concurrent updates of one revision have exactly one winner", async () => {
    const f = fixture(); const results = await Promise.allSettled([
      f.service.update(context, { ...content, id: A, revision: 1, title: "One" }),
      f.service.update(context, { ...content, id: A, revision: 1, title: "Two" }),
    ]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1); expect(f.rows(templates)[0].revision).toBe(2); expect(f.rows(events)).toHaveLength(1);
  });
  it("a waiting manager reads committed administrator revocation, not stale authorization", async () => {
    const f = fixture(); f.seed(templates, [row(A, 8)]); f.seed(members, [{ userId: 7, role: "admin", active: true }]);
    const entered = deferred(), release = deferred();
    const revocation = f.db.transaction(async (tx: any) => {
      await tx.select().from(members).where(eq(members.userId, 7)).for("update"); entered.resolve(); await release.promise;
      await tx.update(members).set({ active: false }).where(eq(members.userId, 7));
    });
    await entered.promise; const update = f.service.update(context, { ...content, id: A, revision: 1 }); release.resolve(); await revocation;
    await expect(update).rejects.toMatchObject({ code: "FORBIDDEN" }); expect(f.rows(templates)).toEqual([row(A, 8)]); expect(f.rows(events)).toHaveLength(0);
  });
  it("using is a read-only scalar snapshot unaffected by later editing/removal", async () => {
    const f = fixture(); const copied = await f.service.getForUse(context, { id: A, revision: 1 });
    expect(f.rows(events)).toHaveLength(0); expect(f.operations.filter(o => ["insert", "update", "delete"].includes(o.kind))).toHaveLength(0);
    await f.service.update(context, { ...content, id: A, revision: 1, title: "Later", body: "New wording" }); await f.service.remove(context, { id: A, revision: 2 });
    expect(copied).toEqual({ title: content.title, composition: { body: content.body } });
  });
  it("a use waiting behind an edit rejects the old revision", async () => {
    const f = fixture(), entered = deferred(), release = deferred();
    f.hook(async op => { if (op.tx === 1 && op.table === f.names.templates) { entered.resolve(); await release.promise; } });
    const update = f.service.update(context, { ...content, id: A, revision: 1 }); await entered.promise;
    const use = f.service.getForUse(context, { id: A, revision: 1 }); release.resolve(); await update;
    await expect(use).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

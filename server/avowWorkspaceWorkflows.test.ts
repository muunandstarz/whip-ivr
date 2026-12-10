import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, getTableName } from "drizzle-orm";
import { getTableConfig, MySqlDialect } from "drizzle-orm/mysql-core";
import { createAvowWorkspaceWorkflowService } from "./avowWorkspaceWorkflows";
import {
  workflowStepSchema, workflowRoleSchema, workflowCreateInput, workflowUpdateInput,
  workflowRemoveInput, workflowUseInput, workflowSnapshotSchema, validateWorkflowAttachments,
} from "../shared/avowWorkspaceWorkflows";
import { recipientDraftSchema } from "../shared/avowprint";
import { avowWorkspaceWorkflows as workflows } from "../drizzle/avowWorkspaceWorkflowSchema";
import { avowWorkspaceMembers as members, avowWorkspaceEvents as events } from "../drizzle/avowWorkspaceSchema";

const auth = vi.hoisted(() => ({ access: vi.fn() }));
vi.mock("./avowWorkspaceAccess", async original => ({ ...await original<typeof import("./avowWorkspaceAccess")>(), assertWorkspaceAccess: auth.access }));
vi.mock("./_core/env", () => ({ ENV: { ownerOpenId: "synthetic-owner" } }));
const A = "00000000-0000-4000-8000-000000000001", B = "00000000-0000-4000-8000-000000000002";
const user = { id: 7, openId: "synthetic-user", role: "user", avowGoogleVerified: true as const };
const context = { user };
const step = { id: "source", label: "Source document", required: true };
const role = { id: "signer", label: "Signer", role: "signer" as const, order: 1 };
const content = {
  name: "Alpha", title: "Synthetic title", body: "  Exact synthetic wording.\n\nParagraph two.  ",
  steps: [step, { id: "extra", label: "Supporting document", required: false }],
  roles: [role, { id: "copy", label: "Copy recipient", role: "cc" as const, order: 2 }],
  routing: "mixed" as const,
};
const row = (id = A, ownerUserId = 7) => ({ id, ...content, ownerUserId, revision: 1, createdAt: 100, updatedAt: 100 });
const snapshot = () => ({ id: A, revision: 1, name: content.name, steps: content.steps.map(s => ({ ...s, assetIds: [] as string[] })) });
const useCopy = () => ({
  title: content.title, composition: { body: content.body }, workflow: snapshot(),
  recipients: content.roles.map(r => ({ id: r.id, name: "", email: "", role: r.role, order: r.order, authentication: "email" })),
  routing: content.routing,
});
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; };

/** Only sidecar tables exist. SQL-shaped CURRENT locks and staged writes prove
 * CAS and transaction rollback without opening any database or provider. */
function fixture() {
  const dialect = new MySqlDialect();
  const names = { workflows: getTableName(workflows), members: getTableName(members), events: getTableName(events) };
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
  const service = createAvowWorkspaceWorkflowService({ database: async () => db, now: () => 1000, id: () => `00000000-0000-4000-8000-${String(id++).padStart(12, "0")}` });
  seed(workflows, [row()]);
  return { db, names, operations, rows, seed, service, hook(fn: typeof hook) { hook = fn; }, failCas() { forceCasFailure = true; }, failEvent() { eventFailure = true; } };
}
beforeEach(() => {
  auth.access.mockReset();
  auth.access.mockResolvedValue({ workspace: true, workspaceAdmin: false, claimsDesk: false, companyOwner: false });
});

describe("strict workflow content and no-default snapshot contracts", () => {
  it("trims names/titles/labels, preserves exact cover, permits blank cover", () => {
    expect(workflowCreateInput.parse({ ...content, name: " Alpha ", title: " Title ", steps: [{ ...step, label: " Source " }], roles: [{ ...role, label: " Signer " }] }))
      .toEqual({ ...content, title: "Title", steps: [{ ...step, label: "Source" }], roles: [role] });
    for (const body of ["", "\n  ", "x".repeat(30_000)]) expect(workflowCreateInput.parse({ ...content, body }).body).toBe(body);
  });
  it.each([{ id: "" }, { id: "x".repeat(81) }, { label: " " }, { label: "x".repeat(81) }, { required: "true" }, { assetIds: [] }])("rejects invalid strict step %j", invalid => {
    expect(workflowStepSchema.safeParse({ ...step, ...invalid }).success).toBe(false);
  });
  it.each([{ id: "" }, { id: "x".repeat(81) }, { label: " " }, { label: "x".repeat(81) }, { role: "approver" }, { order: 0 }, { order: 101 }, { order: 1.5 }, { email: "synthetic@example.test" }])("rejects invalid strict role %j", invalid => {
    expect(workflowRoleSchema.safeParse({ ...role, ...invalid }).success).toBe(false);
  });
  it.each([{ name: " " }, { name: "x".repeat(81) }, { title: " " }, { title: "x".repeat(257) }, { body: "x".repeat(30_001) }, { body: undefined }, { routing: "conditional" }, { private: true }, { recipients: [] }, { steps: [] }, { roles: [] }, { roles: [{ ...role, role: "cc" }] }, { steps: [step, step] }, { roles: [role, role] }])("rejects invalid content case %#", invalid => {
    expect(workflowCreateInput.safeParse({ ...content, ...invalid }).success).toBe(false);
  });
  it("enforces array limits and accepts all maximum field bounds and routing modes", () => {
    const steps = Array.from({ length: 20 }, (_, i) => ({ id: String(i), label: "x".repeat(80), required: true }));
    const roles = Array.from({ length: 30 }, (_, i) => ({ ...role, id: String(i), label: "x".repeat(80), order: 100 }));
    for (const routing of ["sequential", "parallel", "mixed"])
      expect(workflowCreateInput.safeParse({ ...content, name: "x".repeat(80), title: "x".repeat(256), steps, roles, routing }).success).toBe(true);
    expect(workflowCreateInput.safeParse({ ...content, steps: [...steps, step] }).success).toBe(false);
    expect(workflowCreateInput.safeParse({ ...content, roles: [...roles, role] }).success).toBe(false);
  });
  it("requires UUIDs and integer positive revisions with only optional UUID folder on use", () => {
    const upper = "ABCDEFAB-0000-4000-8000-000000000001";
    expect(workflowUpdateInput.parse({ ...content, id: upper, revision: 1 }).id).toBe(upper.toLowerCase());
    for (const revision of [0, -1, 1.5]) expect(workflowRemoveInput.safeParse({ id: A, revision }).success).toBe(false);
    expect(workflowRemoveInput.safeParse({ id: "claims-id", revision: 1 }).success).toBe(false);
    expect(workflowRemoveInput.safeParse({ id: A, revision: 1, name: "Unknown" }).success).toBe(false);
    expect(workflowUseInput.parse({ id: A, revision: 1, folderId: B })).toEqual({ id: A, revision: 1, folderId: B });
    for (const extra of [{ folderId: null }, { folderId: "x" }, { recipients: [] }, { ownerUserId: 9 }, { workspace: true }])
      expect(workflowUseInput.safeParse({ id: A, revision: 1, ...extra }).success).toBe(false);
  });
  it("snapshot is strict and has no defaults, including assetIds and required", () => {
    expect(workflowSnapshotSchema.parse(snapshot())).toEqual(snapshot());
    for (const invalid of [{}, { ...snapshot(), steps: [{ ...step }] }, { ...snapshot(), steps: [{ id: step.id, label: step.label, assetIds: [] }] }, { ...snapshot(), revision: 0 }, { ...snapshot(), roles: [] }, { ...snapshot(), steps: [snapshot().steps[0], snapshot().steps[0]] }, { ...snapshot(), steps: [{ ...snapshot().steps[0], private: true }] }])
      expect(workflowSnapshotSchema.safeParse(invalid).success).toBe(false);
    const max = { ...snapshot(), steps: [{ ...step, assetIds: Array.from({ length: 20 }, (_, i) => String(i)) }] };
    expect(workflowSnapshotSchema.safeParse(max).success).toBe(true);
    for (const assetIds of [[""], ["x".repeat(81)], Array(21).fill("x")])
      expect(workflowSnapshotSchema.safeParse({ ...snapshot(), steps: [{ ...step, assetIds }] }).success).toBe(false);
  });
  it("strict snapshot rejects repeated asset IDs within one step", () => {
    const workflow = { ...snapshot(), steps: [{ ...step, assetIds: ["a", "a"] }] };
    const parsed = workflowSnapshotSchema.safeParse(workflow);
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues[0].path).toEqual(["steps", 0, "assetIds", 1]);
  });
});

describe("workflow attachment readiness", () => {
  it("legacy drafts have no workflow requirements and validation does not mutate anything", () => {
    expect(validateWorkflowAttachments(undefined, ["source"])).toEqual([]);
    const workflow = snapshot(), selected = ["a"];
    workflow.steps[0].assetIds = ["a"];
    const before = structuredClone({ workflow, selected });
    expect(validateWorkflowAttachments(workflow, selected)).toEqual([]);
    expect({ workflow, selected }).toEqual(before);
  });
  it("uses friendly numbered labels for required, missing selected, duplicate step and cross-step assignment", () => {
    const workflow = snapshot();
    expect(validateWorkflowAttachments(workflow, [])).toEqual(["1. Source document: Add at least one attachment."]);
    workflow.steps[0].assetIds = ["a"];
    workflow.steps[1].assetIds = ["a", "missing"];
    workflow.steps[1].id = workflow.steps[0].id;
    expect(validateWorkflowAttachments(workflow, ["a"])).toEqual([
      "2. Supporting document: Use a unique attachment step ID.",
      "2. Supporting document: An attachment is already assigned to step 1. Assign it to only one step.",
      "2. Supporting document: An assigned attachment is no longer selected. Select it again or remove its assignment.",
    ]);
  });
  it("permits optional empty steps, unassigned selected files and any separate selected order", () => {
    const workflow = snapshot(); workflow.steps[0].assetIds = ["b", "a"];
    expect(validateWorkflowAttachments(workflow, ["extra", "a", "b"])).toEqual([]);
    expect(validateWorkflowAttachments(workflow, ["b", "a", "extra"])).toEqual([]);
  });
  it("rejects repeated assignments inside a single step without masking duplicates", () => {
    const workflow = snapshot(); workflow.steps[0].assetIds = ["a", "a"];
    expect(validateWorkflowAttachments(workflow, ["a"])).toEqual([
      "1. Source document: An attachment is assigned more than once. Keep only one assignment.",
    ]);
  });
  it("unfinished save can defer required steps without accepting invalid assignments", () => {
    const workflow = snapshot(); workflow.steps = workflow.steps.map(s => ({ ...s, required: false }));
    expect(validateWorkflowAttachments(workflow, [])).toEqual([]);
    workflow.steps[0].assetIds = ["a", "a"];
    workflow.steps[1].assetIds = ["a", "removed"];
    expect(validateWorkflowAttachments(workflow, ["a"])).toEqual([
      "1. Source document: An attachment is assigned more than once. Keep only one assignment.",
      "2. Supporting document: An attachment is already assigned to step 1. Assign it to only one step.",
      "2. Supporting document: An assigned attachment is no longer selected. Select it again or remove its assignment.",
    ]);
  });
});

describe("company Google workflow authorization", () => {
  it.each([null, { id: 7, role: "admin", openId: "synthetic-owner" }, { ...user, isCron: true }, { ...user, impersonating: true }, { ...user, isImpersonating: true }, { ...user, role: "admin", handlerProfileId: 1 }, { ...user, id: 0 }])("rejects untrusted actor %j before sidecar access", async actor => {
    const f = fixture(); await expect(f.service.list({ user: actor })).rejects.toBeDefined(); expect(f.operations).toHaveLength(0);
  });
  it.each([{ "x-impersonate-handler-id": "1" }, { cookie: "whip_handler_preview=1" }])("rejects preview transport %j", async headers => {
    const f = fixture(); await expect(f.service.create({ user, req: { headers } }, content)).rejects.toMatchObject({ code: "FORBIDDEN" }); expect(f.operations).toHaveLength(0);
  });
  it("honors workspace admission and rechecks it inside create/use", async () => {
    const f = fixture(); auth.access.mockRejectedValue(new Error("synthetic denial"));
    await expect(f.service.create(context, content)).rejects.toThrow("synthetic denial"); expect(f.operations).toHaveLength(0);
    for (const run of [() => f.service.create(context, content), () => f.service.getForUse(context, { id: A, revision: 1 })]) {
      auth.access.mockResolvedValueOnce({ workspace: true }).mockRejectedValueOnce(new Error("revoked"));
      await expect(run()).rejects.toThrow("revoked");
    }
    expect(f.rows(events)).toHaveLength(0);
  });
  it("allows nonmembers to list/create/use without native/history or member writes", async () => {
    const f = fixture(); f.seed(workflows, [row(B, 8)]);
    expect(await f.service.list(context)).toEqual([{ ...row(), canManage: true }, { ...row(B, 8), canManage: false }]);
    const result = await f.service.create(context, { ...content, name: "  New  " });
    expect(f.rows(workflows).find(r => r.id === result.id)).toMatchObject({ name: "New", body: content.body, ownerUserId: 7, revision: 1, createdAt: 1000 });
    expect(await f.service.getForUse(context, { id: B, revision: 1 })).toEqual({ ...useCopy(), workflow: { ...snapshot(), id: B } });
    expect(f.operations.some(op => op.table === f.names.members)).toBe(false);
    expect(f.rows(events)[0]).toMatchObject({ actorUserId: 7, action: "workflow_created", createdAt: 1000 });
  });
  it.each([undefined, { userId: 7, role: "none", active: false, claimsAccess: true }])("creator manages despite missing/inactive member metadata %j", async member => {
    const f = fixture(); if (member) f.seed(members, [member]);
    await expect(f.service.update(context, { ...content, id: A, revision: 1, title: "Updated" })).resolves.toEqual({ success: true });
    expect(f.rows(workflows)[0]).toMatchObject({ title: "Updated", revision: 2, updatedAt: 1000 });
    expect(f.operations.filter(op => op.kind === "lock").map(op => op.table)).toEqual([f.names.members, f.names.workflows]);
    expect(f.operations.find(op => op.kind === "update")?.params).toEqual([A, 1]);
  });
  it.each([{ role: "member", active: true }, { role: "admin", active: false }, { role: "none", active: true }])("global/Claims or stale admin projection cannot manage another creator with metadata %j", async metadata => {
    const f = fixture(); f.seed(workflows, [row(A, 8)]); f.seed(members, [{ userId: 7, claimsAccess: true, ...metadata }]);
    auth.access.mockResolvedValue({ workspace: true, workspaceAdmin: true });
    await expect(f.service.update({ user: { ...user, role: "admin" } }, { ...content, id: A, revision: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.service.remove(context, { id: A, revision: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" }); expect(f.rows(events)).toHaveLength(0);
  });
  it.each(["active-admin", "owner"])("current %s may manage another creator", async mode => {
    const f = fixture(); f.seed(workflows, [row(A, 8)]);
    if (mode === "active-admin") f.seed(members, [{ userId: 7, role: "admin", active: true }]);
    const ctx = { user: { ...user, openId: mode === "owner" ? "synthetic-owner" : user.openId } };
    await f.service.update(ctx, { ...content, id: A, revision: 1 }); await f.service.remove(ctx, { id: A, revision: 2 });
    expect(f.rows(workflows)).toHaveLength(0); expect(f.rows(events).map(e => e.action)).toEqual(["workflow_updated", "workflow_removed"]);
    expect(f.rows(events).every(e => e.actorUserId === 7 && e.createdAt === 1000)).toBe(true);
  });
  it("rejects unknown service inputs before recipe reads/writes", async () => {
    const f = fixture();
    await expect(f.service.create(context, { ...content, ownerUserId: 8 } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(f.service.getForUse(context, { id: A, revision: 1, folderId: B } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.operations).toHaveLength(0);
  });
});

describe("workflow CAS, concurrency, rollback and independent copies", () => {
  it("rejects stale and missing recipes without writes", async () => {
    const f = fixture();
    await expect(f.service.update(context, { ...content, id: A, revision: 2 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(f.service.remove(context, { id: A, revision: 2 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(f.service.getForUse(context, { id: A, revision: 2 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(f.service.getForUse(context, { id: B, revision: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" }); expect(f.rows(events)).toHaveLength(0);
  });
  it.each(["update", "remove"])("checks SQL affected rows for %s CAS", async method => {
    const f = fixture(); f.failCas();
    const operation = method === "update" ? f.service.update(context, { ...content, id: A, revision: 1 }) : f.service.remove(context, { id: A, revision: 1 });
    await expect(operation).rejects.toMatchObject({ code: "CONFLICT" }); expect(f.rows(workflows)).toEqual([row()]); expect(f.rows(events)).toHaveLength(0);
  });
  it.each(["create", "update", "remove"])("rolls back %s when append-only activity fails", async method => {
    const f = fixture(); f.failEvent();
    const operation = method === "create" ? f.service.create(context, content) : method === "update" ? f.service.update(context, { ...content, id: A, revision: 1, body: "Changed" }) : f.service.remove(context, { id: A, revision: 1 });
    await expect(operation).rejects.toThrow("synthetic activity failure"); expect(f.rows(workflows)).toEqual([row()]); expect(f.rows(events)).toHaveLength(0);
  });
  it("two concurrent updates of one revision have exactly one winner", async () => {
    const f = fixture(); const results = await Promise.allSettled([
      f.service.update(context, { ...content, id: A, revision: 1, title: "One" }),
      f.service.update(context, { ...content, id: A, revision: 1, title: "Two" }),
    ]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1); expect(f.rows(workflows)[0].revision).toBe(2); expect(f.rows(events)).toHaveLength(1);
  });
  it("a waiting manager reads committed administrator revocation", async () => {
    const f = fixture(); f.seed(workflows, [row(A, 8)]); f.seed(members, [{ userId: 7, role: "admin", active: true }]);
    const entered = deferred(), release = deferred();
    const revocation = f.db.transaction(async (tx: any) => {
      await tx.select().from(members).where(eq(members.userId, 7)).for("update"); entered.resolve(); await release.promise;
      await tx.update(members).set({ active: false }).where(eq(members.userId, 7));
    });
    await entered.promise; const update = f.service.update(context, { ...content, id: A, revision: 1 }); release.resolve(); await revocation;
    await expect(update).rejects.toMatchObject({ code: "FORBIDDEN" }); expect(f.rows(workflows)).toEqual([row(A, 8)]); expect(f.rows(events)).toHaveLength(0);
  });
  it("use copies blank role contacts and independent requirements without writes", async () => {
    const f = fixture(); const copied = await f.service.getForUse(context, { id: A, revision: 1 });
    expect(copied).toEqual(useCopy()); expect(workflowSnapshotSchema.parse(copied.workflow)).toEqual(snapshot());
    for (const recipient of copied.recipients) expect(recipientDraftSchema.parse(recipient)).toEqual(recipient);
    expect(f.rows(events)).toHaveLength(0); expect(f.operations.filter(o => ["insert", "update", "delete"].includes(o.kind))).toHaveLength(0);
    await f.service.update(context, { ...content, id: A, revision: 1, title: "Later", body: "New wording", steps: [{ ...step, label: "New" }], roles: [role], routing: "parallel" });
    await f.service.remove(context, { id: A, revision: 2 }); expect(copied).toEqual(useCopy());
  });
  it("mutating returned steps/roles never changes stored recipes or later uses", async () => {
    const f = fixture(); const copied = await f.service.getForUse(context, { id: A, revision: 1 });
    copied.workflow.steps[0].label = "Mutated"; copied.workflow.steps[0].assetIds.push("private"); copied.recipients[0].name = "Synthetic contact";
    const listed = await f.service.list(context); listed[0].steps[0].label = "Also mutated"; listed[0].roles[0].label = "New role";
    expect(f.rows(workflows)).toEqual([row()]); expect(await f.service.getForUse(context, { id: A, revision: 1 })).toEqual(useCopy());
  });
  it.each(["", "\n  "])("omits composition entirely for blank optional cover %j", async body => {
    const f = fixture(); f.seed(workflows, [{ ...row(), body }]);
    const copied = await f.service.getForUse(context, { id: A, revision: 1 });
    expect(copied).not.toHaveProperty("composition"); expect(copied.workflow).toEqual(snapshot());
  });
  it("a use waiting behind an edit rejects the old revision", async () => {
    const f = fixture(), entered = deferred(), release = deferred();
    f.hook(async op => { if (op.tx === 1 && op.table === f.names.workflows) { entered.resolve(); await release.promise; } });
    const update = f.service.update(context, { ...content, id: A, revision: 1 }); await entered.promise;
    const use = f.service.getForUse(context, { id: A, revision: 1 }); release.resolve(); await update;
    await expect(use).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("guards revision overflow before mutation", async () => {
    const f = fixture(); f.seed(workflows, [{ ...row(), revision: 2_147_483_647 }]);
    await expect(f.service.update(context, { ...content, id: A, revision: 2_147_483_647 })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.rows(events)).toHaveLength(0); expect(f.operations.some(op => op.kind === "update")).toBe(false);
  });
});

describe("workflow additive schema", () => {
  it("uses MEDIUMTEXT, JSON, revision default and name/id index without foreign keys", () => {
    expect(getTableName(workflows)).toBe("avowprint_workspace_workflows");
    expect(workflows.body.getSQLType()).toBe("mediumtext"); expect(workflows.steps.getSQLType()).toBe("json"); expect(workflows.roles.getSQLType()).toBe("json");
    expect(workflows.routing.getSQLType()).toBe("varchar(16)"); expect(workflows.revision.default).toBe(1);
    const config = getTableConfig(workflows); expect(config.foreignKeys).toEqual([]);
    expect(config.indexes[0].config.columns).toEqual([workflows.name, workflows.id]);
  });
  it("migration only adds one InnoDB utf8mb4 table, with no seed/backfill/startup behavior", () => {
    const sql = readFileSync(new URL("../scripts/avow-workspace-workflows-migration.sql", import.meta.url), "utf8").replace(/^--.*$/gm, "");
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS avowprint_workspace_workflows/);
    expect(sql).toMatch(/ENGINE=InnoDB DEFAULT CHARSET=utf8mb4/);
    expect(sql).not.toMatch(/\b(?:ALTER|DROP|DELETE|UPDATE|INSERT|FOREIGN KEY|TRIGGER|PROCEDURE)\b/i);
    expect(sql.match(/;/g)).toHaveLength(1);
  });
});

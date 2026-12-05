import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName, type SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { userProvisioningSchema } from "../shared/userProvisioning";
import { HANDLER_EXTENSION_DIRECTORY } from "../shared/handlerExtensions";
import { listProvisionedPreAuthorizations, preAuthorizationNameUpdate, provisionUser } from "./userProvisioning";

const h = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: h.getDb }));

type Row = Record<string, any>;
type State = { pre_authorizations: Row[]; handlers: Row[]; users: Row[] };
const params = (where?: SQL) => where ? new MySqlDialect().sqlToQuery(where).params : [];
const person = { name: "Synthetic New Handler", email: "new.handler@example.test", handlerRole: "PD/Appraisal", extension: "997" };
const adminRow = { id: 1, name: "Synthetic Admin", email: "admin@example.test", role: "admin", handlerProfileId: null };
const handlerRow = (overrides: Row = {}) => ({ id: 10, name: person.name, email: person.email, role: person.handlerRole, extension: person.extension, aircallUserId: null, active: true, createdAt: new Date(), ...overrides });

function fixture(initial: Partial<State> = {}, failHandler = false) {
  let state: State = { pre_authorizations: [], handlers: [], users: [adminRow], ...structuredClone(initial) };
  state.users = [{ ...adminRow }, ...state.users.filter(row => row.email !== adminRow.email)];
  const events: string[] = [];
  const transactions: unknown[] = [];
  let nextId = 100;
  let queue = Promise.resolve();
  const connection = (readState: () => State) => ({
    select: (_fields?: unknown) => {
      let table: keyof State;
      let where: SQL | undefined;
      let join = false;
      let max = Infinity;
      const builder: any = {
        from(t: any) { table = getTableName(t) as keyof State; return builder; },
        where(w: SQL) { where = w; return builder; },
        limit(n: number) { max = n; return builder; },
        for(mode: string) { events.push(`lock:${table}:${mode}`); return builder; },
        leftJoin() { join = true; return builder; },
        orderBy() { return builder; },
        then(resolve: any, reject: any) {
          events.push(`select:${table}`);
          const p = params(where);
          let rows = readState()[table];
          if (table === "handlers" && where) rows = rows.filter(row => row.active);
          if (table === "users" && p[0] === "admin") rows = rows.filter(row => row.role === "admin");
          else if ((table === "users" || table === "pre_authorizations") && where) rows = rows.filter(row => row.email?.trim().toLowerCase() === p[0]);
          const answer = rows.slice(0, max).map(row => join ? { pending: row, handler: readState().handlers.find(handler => handler.id === row.handlerProfileId) ?? null } : { ...row });
          return Promise.resolve(answer).then(resolve, reject);
        },
      };
      return builder;
    },
    insert: (t: any) => ({ values: (values: Row) => ({ $returningId: async () => {
      const table = getTableName(t) as keyof State;
      events.push(`insert:${table}`);
      if (table === "pre_authorizations" && readState()[table].some(row => row.email === values.email)) {
        throw new Error("wrapped driver error", { cause: { code: "ER_DUP_ENTRY", errno: 1062 } });
      }
      if (table === "handlers" && values.extension && readState()[table].some(row => row.extension === values.extension)) {
        throw new Error("wrapped extension unique error", { cause: { code: "ER_DUP_ENTRY", errno: 1062 } });
      }
      if (table === "handlers" && failHandler) throw new Error("Synthetic handler insert failed");
      const id = nextId++;
      readState()[table].push({ id, createdAt: new Date(), handlerProfileId: null, aircallUserId: null, ...values });
      return [{ id }];
    } }) }),
    update: (t: any) => ({ set: (values: Row) => ({ where: async (where: SQL) => {
      const table = getTableName(t) as keyof State;
      events.push(`update:${table}`);
      const [id] = params(where);
      Object.assign(readState()[table].find(row => row.id === id)!, values);
    } }) }),
  });
  const db = {
    ...connection(() => state),
    transaction: (fn: (tx: any) => Promise<any>, options: unknown) => {
      transactions.push(options);
      const run = queue.then(async () => {
        const staged = structuredClone(state);
        events.push("begin");
        try {
          const value = await fn(connection(() => staged));
          state = staged;
          events.push("commit");
          return value;
        } catch (error) {
          events.push("rollback");
          throw error;
        }
      });
      queue = run.then(() => undefined, () => undefined);
      return run;
    },
  };
  h.getDb.mockResolvedValue(db);
  return { state: () => state, events, transactions };
}

beforeEach(() => { h.getDb.mockReset(); });

describe("user provisioning validation", () => {
  it("normalizes email and text, applies safe defaults and preserves leading zeroes", () => {
    expect(userProvisioningSchema.parse({ ...person, name: ` ${person.name} `, email: " NEW.HANDLER@EXAMPLE.TEST ", handlerRole: " PD/Appraisal " }))
      .toEqual({ ...person, role: "user", createHandler: true });
  });
  it.each([
    { name: " " }, { name: "n".repeat(129) }, { email: "invalid" },
    { email: `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(60)}.test` },
    { handlerRole: " " }, { handlerRole: "r".repeat(65) }, { handlerRole: undefined },
    { extension: "000" }, { extension: "43" }, { extension: "0043" }, { extension: "0a3" }, { extension: " 043" },
    { extension: 43 }, { role: "owner" }, { createHandler: "true" }, { openId: "forged" },
    { password: "secret" }, { sendInvite: true }, { aircallUserId: 123 }, { handlerProfileId: 10 },
    { createHandler: false },
  ])("rejects malformed or forged input %j", async overrides => {
    fixture();
    expect(userProvisioningSchema.safeParse({ ...person, ...overrides }).success).toBe(false);
    await expect(provisionUser({ ...person, ...overrides } as any, "Admin")).rejects.toThrow();
    expect(h.getDb).not.toHaveBeenCalled();
  });
  it("allows handler-free pending access and optional extension", () => {
    expect(userProvisioningSchema.safeParse({ name: person.name, email: person.email, createHandler: false }).success).toBe(true);
    expect(userProvisioningSchema.safeParse({ name: person.name, email: person.email, handlerRole: person.handlerRole }).success).toBe(true);
  });
});

describe("atomic pending user provisioning", () => {
  it("reserves pending unique email before reads/handler writes and commits one linked profile", async () => {
    const f = fixture();
    const saved = await provisionUser(person, "Synthetic Admin");
    expect(saved).toMatchObject({ success: true, status: "pending", idempotent: false, role: "user", extension: person.extension, handlerProfileId: 101 });
    expect(f.events.slice(0, 2)).toEqual(["begin", "insert:pre_authorizations"]);
    expect(f.events.indexOf("insert:pre_authorizations")).toBeLessThan(f.events.indexOf("insert:handlers"));
    expect(f.events.at(-1)).toBe("commit");
    expect(f.transactions).toEqual([undefined]);
    expect(f.state().users).toEqual([adminRow]);
    expect(f.state().pre_authorizations[0]).toMatchObject({ name: person.name, role: "user", handlerProfileId: 101 });
    expect(f.state().handlers[0]).toMatchObject({ name: person.name, extension: person.extension, aircallUserId: null });
  });
  it("returns identical pending provision idempotently, including concurrent same-email requests", async () => {
    const f = fixture();
    const [first, repeated] = await Promise.all([provisionUser(person, "Admin"), provisionUser({ ...person, email: ` ${person.email.toUpperCase()} ` }, "Another Admin")]);
    expect(first.idempotent).toBe(false);
    expect(repeated).toEqual({ ...first, idempotent: true });
    expect(f.state().handlers).toHaveLength(1);
    expect(f.state().pre_authorizations).toHaveLength(1);
    expect(f.events.filter(event => event === "insert:handlers")).toHaveLength(1);
    expect(f.events).toContain("rollback");
  });
  it.each([{ role: "admin" }, { name: "Changed name" }, { handlerRole: "Injury" }, { extension: "053" }, { createHandler: false, handlerRole: undefined, extension: undefined }])("fails nonidentical retry %j without changing existing data", async overrides => {
    const f = fixture();
    await provisionUser(person, "Admin");
    const before = structuredClone(f.state());
    await expect(provisionUser({ ...person, ...overrides } as any, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.state()).toEqual(before);
  });
  it("persists handler-free name and reuses it without creating a handler", async () => {
    const f = fixture();
    const input = { name: person.name, email: person.email, role: "admin" as const, createHandler: false };
    const first = await provisionUser(input, "Admin");
    expect(first).toMatchObject({ handlerProfileId: null, handlerRole: null, extension: null, name: person.name });
    expect((await provisionUser(input, "Admin")).idempotent).toBe(true);
    expect(f.state().handlers).toEqual([]);
  });
  it("rolls back pending reservation if handler creation fails", async () => {
    const f = fixture({}, true);
    await expect(provisionUser(person, "Admin")).rejects.toThrow("Synthetic handler insert failed");
    expect(f.state()).toEqual({ users: [adminRow], pre_authorizations: [], handlers: [] });
    expect(f.events.at(-1)).toBe("rollback");
  });
  it("does not retry arbitrary driver failures as duplicate emails", async () => {
    const f = fixture({}, true);
    await expect(provisionUser(person, "Admin")).rejects.toThrow();
    expect(f.transactions).toHaveLength(1);
  });
  it.each(["user", "admin"])("never changes an existing %s account or creates a handler for its email", async role => {
    const f = fixture({ users: [{ id: 1, email: ` ${person.email.toUpperCase()} `, role, handlerProfileId: 77 }] });
    const before = structuredClone(f.state());
    await expect(provisionUser(person, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.state()).toEqual(before);
  });
  it("rejects an existing account on idempotent pending retry", async () => {
    const f = fixture({ users: [{ id: 1, email: person.email }], handlers: [handlerRow()], pre_authorizations: [{ id: 7, name: person.name, email: person.email, role: "user", handlerProfileId: 10 }] });
    const before = structuredClone(f.state());
    await expect(provisionUser(person, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.state()).toEqual(before);
  });
  it.each([
    { email: ` ${person.email.toUpperCase()} `, extension: "057" },
    { email: "other@example.test", extension: person.extension },
    { email: "other@example.test", extension: person.extension, aircallUserId: 1881559 },
  ])("rejects existing active email or stored extension %j", async overrides => {
    const f = fixture({ handlers: [handlerRow(overrides)] });
    const before = structuredClone(f.state());
    await expect(provisionUser(person, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.state()).toEqual(before);
  });
  it("checks duplicate email even when the request does not create a handler", async () => {
    fixture({ handlers: [handlerRow()] });
    await expect(provisionUser({ name: person.name, email: person.email, createHandler: false }, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("detects canonical reserved extensions even without active handler rows", async () => {
    const f = fixture();
    await expect(provisionUser({ ...person, extension: HANDLER_EXTENSION_DIRECTORY[0].extension }, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.state().handlers).toEqual([]);
  });
  it("permits an exact canonical name-extension pair without inventing Aircall ID", async () => {
    const entry = HANDLER_EXTENSION_DIRECTORY[0];
    const f = fixture();
    await expect(provisionUser({ ...person, name: entry.names[0], extension: entry.extension }, "Admin")).resolves.toMatchObject({ extension: entry.extension });
    expect(f.state().handlers[0].aircallUserId).toBeNull();
  });
  it("canonical exact-name permission does not bypass an active extension conflict", async () => {
    const entry = HANDLER_EXTENSION_DIRECTORY[0];
    fixture({ handlers: [handlerRow({ email: "other@example.test", name: "Existing", extension: null, aircallUserId: entry.aircallUserId })] });
    await expect(provisionUser({ ...person, name: entry.names[0], extension: entry.extension }, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it.each([
    { name: "Monique Scott", email: "monique.scott@drivewhip.com", handlerRole: "PD/Appraisal", extension: "043" },
    { name: "Tanasia Hall", email: "tanasia.hall@drivewhip.com", handlerRole: "Injury (PIP, UMBI, BI)", extension: "053" },
  ])("allows verified canonical match for $name without an Aircall mutation", async input => {
    const f = fixture();
    expect(await provisionUser(input, "Admin")).toMatchObject({ name: input.name, email: input.email, extension: input.extension, status: "pending" });
    expect(f.state().handlers[0].aircallUserId).toBeNull();
  });
  it("enforces unique extension even on an inactive row and rolls back reserved pending email", async () => {
    const f = fixture({ handlers: [handlerRow({ active: false, email: "inactive@example.test" })] });
    const before = structuredClone(f.state());
    await expect(provisionUser(person, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.events).toContain("insert:handlers");
    expect(f.events).toContain("rollback");
    expect(f.state()).toEqual(before);
  });
  it("concurrent different-email requests for one extension cannot leave two profiles or orphan pending access", async () => {
    const f = fixture();
    const outcomes = await Promise.allSettled([
      provisionUser(person, "Admin"),
      provisionUser({ ...person, email: "other-new@example.test", name: "Other New Handler" }, "Admin"),
    ]);
    expect(outcomes.filter(outcome => outcome.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.find(outcome => outcome.status === "rejected")).toMatchObject({ reason: { code: "CONFLICT" } });
    expect(f.state().handlers).toHaveLength(1);
    expect(f.state().pre_authorizations).toHaveLength(1);
    expect(f.transactions.every(options => options === undefined)).toBe(true);
  });
  it("rejects conflicting canonical name with another extension", async () => {
    fixture();
    await expect(provisionUser({ ...person, name: HANDLER_EXTENSION_DIRECTORY[0].names[0] }, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("allows inactive email metadata with a different extension without reactivation", async () => {
    const f = fixture({ handlers: [handlerRow({ active: false, extension: "057" })] });
    await provisionUser(person, "Admin");
    expect(f.state().handlers).toHaveLength(2);
    expect(f.state().handlers[0].active).toBe(false);
  });
  it("rejects legacy nonidentical pending access", async () => {
    const f = fixture({ pre_authorizations: [{ id: 8, email: person.email, name: null, role: "admin", handlerProfileId: null }] });
    const before = structuredClone(f.state());
    await expect(provisionUser(person, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.state()).toEqual(before);
  });
  it("rejects normalized legacy pending collisions and duplicate active handlers on retries", async () => {
    const f = fixture({ pre_authorizations: [{ id: 8, email: ` ${person.email} `, name: person.name, role: "user", handlerProfileId: null }] });
    const before = structuredClone(f.state());
    await expect(provisionUser(person, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.state()).toEqual(before);
    fixture({ pre_authorizations: [{ id: 7, email: person.email, name: person.name, role: "user", handlerProfileId: 10 }], handlers: [handlerRow(), handlerRow({ id: 11, extension: "053" })] });
    await expect(provisionUser(person, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("rejects retries whose linked handler is missing or inactive", async () => {
    fixture({ pre_authorizations: [{ id: 7, email: person.email, name: person.name, role: "user", handlerProfileId: 10 }], handlers: [handlerRow({ active: false })] });
    await expect(provisionUser(person, "Admin")).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("returns database unavailable rather than falsely reporting creation", async () => {
    h.getDb.mockResolvedValue(null);
    await expect(provisionUser(person, "Admin")).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });
});

describe("pending display and consumption integration helper", () => {
  it("preserves existing list fields while adding stored name and handler metadata", async () => {
    fixture({ pre_authorizations: [{ id: 1, name: "Stored name", email: person.email, role: "user", handlerProfileId: 10, addedBy: "Admin" }, { id: 2, name: null, email: "legacy@example.test", role: "user", handlerProfileId: 10 }, { id: 3, name: "No handler", email: "solo@example.test", role: "admin", handlerProfileId: null }], handlers: [handlerRow()] });
    expect(await listProvisionedPreAuthorizations()).toMatchObject([
      { id: 1, name: "Stored name", email: person.email, role: "user", handlerProfileId: 10, addedBy: "Admin", handlerName: person.name, handlerRole: person.handlerRole, extension: person.extension },
      { id: 2, name: person.name, extension: person.extension },
      { id: 3, name: "No handler", handlerRole: null, extension: null },
    ]);
  });
  it("does not overwrite existing account name from legacy null preauthorization", () => {
    expect(preAuthorizationNameUpdate({ name: null })).toEqual({});
    expect(preAuthorizationNameUpdate({ name: " " })).toEqual({});
    expect(preAuthorizationNameUpdate({ name: ` ${person.name} ` })).toEqual({ name: person.name });
  });
});

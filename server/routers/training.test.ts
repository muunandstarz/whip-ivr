import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableColumns, getTableName, type SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import type { TrpcContext } from "../_core/context";
import type { TrainingCompletion } from "../../drizzle/trainingSchema";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  authenticated: null as unknown,
}));
vi.mock("../db", () => ({ getDb: mocks.getDb }));
vi.mock("../_core/sdk", () => ({
  sdk: { authenticateRequest: vi.fn(async () => mocks.authenticated) },
}));
import { createContext } from "../_core/context";
import { TRAINING_MODULES, trainingRouter, trainingSummary } from "./training";

const moduleId = "recorded-statements";
const person = (
  id: number,
  handlerProfileId: number | null = null,
  role: "user" | "admin" = "user"
) => ({
  id,
  openId: `SYNTHETIC_${id}`,
  name: `Synthetic Account ${id}`,
  email: `test${id}@example.test`,
  role,
  handlerProfileId,
  loginMethod: "clerk",
  createdAt: new Date(),
  updatedAt: new Date(),
  lastSignedIn: new Date(),
  onboardingSeenAt: null,
});
const handler = (
  id: number,
  email = `test${id}@example.test`,
  active = true
) => ({
  id,
  name: `Synthetic Handler ${id}`,
  email,
  role: "First Party",
  active,
});
let tables: Record<string, Record<string, unknown>[]>;
let writes: Record<string, unknown>[];
let filters: { sql: string; params: unknown[] }[];
const dialect = new MySqlDialect();

function database() {
  return {
    select: vi.fn((selection?: Record<string, unknown>) => ({
      from: (table: Parameters<typeof getTableName>[0]) => {
        let rows = [...tables[getTableName(table)]];
        const columns = getTableColumns(table);
        const finish = () =>
          rows.map(row =>
            selection
              ? Object.fromEntries(
                  Object.entries(selection).map(([key, column]) => {
                    const field = Object.entries(columns).find(
                      ([, value]) => value === column
                    )?.[0];
                    return [key, field ? row[field] : undefined];
                  })
                )
              : row
          );
        const query = {
          where: (expression: SQL) => {
            const compiled = dialect.sqlToQuery(expression);
            filters.push(compiled);
            const param = compiled.params[0];
            if (compiled.sql.includes("`user_id`"))
              rows = rows.filter(row => row.userId === param);
            else if (compiled.sql.includes("LOWER(TRIM"))
              rows = rows.filter(
                row =>
                  String(row.email || "")
                    .trim()
                    .toLowerCase() === param &&
                  (!compiled.sql.includes("IS NULL") ||
                    row.handlerProfileId === null)
              );
            else if (compiled.sql.includes("`handlerProfileId`"))
              rows = rows.filter(row => row.handlerProfileId === param);
            else if (compiled.sql.includes("`id`"))
              rows = rows.filter(row => row.id === param);
            return query;
          },
          limit: (count: number) => {
            rows = rows.slice(0, count);
            return Promise.resolve(finish());
          },
          then: (
            resolve: (result: Record<string, unknown>[]) => unknown,
            reject?: (reason: unknown) => unknown
          ) => Promise.resolve(finish()).then(resolve, reject),
        };
        return query;
      },
    })),
    insert: vi.fn((table: Parameters<typeof getTableName>[0]) => ({
      values: (values: Record<string, unknown>) => ({
        onDuplicateKeyUpdate: async ({
          set,
        }: {
          set: Record<string, unknown>;
        }) => {
          writes.push(values);
          const rows = tables[getTableName(table)];
          const saved = rows.find(
            row =>
              row.userId === values.userId && row.moduleId === values.moduleId
          );
          if (saved) Object.assign(saved, set);
          else rows.push({ ...values });
        },
      }),
    })),
  };
}
function context(
  user: TrpcContext["user"] = person(41),
  headers: Record<string, unknown> = {}
): TrpcContext {
  return { user, req: { headers }, res: {} } as TrpcContext;
}
function caller(
  user: TrpcContext["user"] = person(41),
  headers: Record<string, unknown> = {}
) {
  return trainingRouter.createCaller(context(user, headers));
}
const saved = (
  userId: number,
  id = moduleId,
  complete = true
): TrainingCompletion => ({
  userId,
  moduleId: id,
  complete,
  completedAt: complete ? 1790000000000 : null,
  updatedAt: 1790000000000,
});
beforeEach(() => {
  tables = {
    users: [person(41), person(92, 7)],
    handlers: [handler(7)],
    training_completions: [],
  };
  writes = [];
  filters = [];
  mocks.getDb.mockReset().mockResolvedValue(database());
});

describe("training actual protected router with mocked DB", () => {
  it("returns the three extensible modules with only the supplied source link and no fake progress", async () => {
    const result = await caller().getSummary();
    expect(result).toMatchObject({
      completed: 0,
      total: 3,
      canViewTeam: false,
      viewer: { canWrite: true, isPreview: false },
    });
    expect(
      result.modules.map(module => [
        module.title,
        module.audiences,
        module.sourceHref,
      ])
    ).toEqual([
      ["Recorded statements", ["Intake", "First Party"], null],
      ["Reading a claim at a glance", ["Processors"], null],
      [
        "Loss of Use and diminished value",
        ["First Party"],
        "https://claude.ai/artifact/HB6kQcvrK6H1KA2Xw2xcTJ",
      ],
    ]);
    expect(writes).toEqual([]);
  });
  it("loads only the authenticated account's rows, ignoring another person's completions and unknown modules", async () => {
    tables.training_completions.push(
      saved(92),
      saved(41, "claim-at-a-glance"),
      saved(41, "retired-module")
    );
    const result = await caller().getSummary({ previewHandlerId: null });
    expect(result.completed).toBe(1);
    expect(
      result.modules.find(module => module.id === moduleId)?.complete
    ).toBe(false);
    expect(filters).toContainEqual(
      expect.objectContaining({
        sql: expect.stringContaining("`user_id`"),
        params: [41],
      })
    );
  });
  it("persists mark and undo by upsert for the authenticated user; undo never deletes rows", async () => {
    const client = caller();
    await client.setComplete({ moduleId, complete: true });
    expect((await client.getSummary()).completed).toBe(1);
    expect(writes[0]).toMatchObject({
      userId: 41,
      moduleId,
      complete: true,
      completedAt: expect.any(Number),
    });
    await client.setComplete({ moduleId, complete: false });
    expect((await client.getSummary()).completed).toBe(0);
    expect(tables.training_completions).toHaveLength(1);
    expect(tables.training_completions[0]).toMatchObject({
      userId: 41,
      moduleId,
      complete: false,
      completedAt: null,
    });
  });
  it("repeated mark complete remains one unique row and one counted completion", async () => {
    await caller().setComplete({ moduleId, complete: true });
    await caller().setComplete({ moduleId, complete: true });
    expect(tables.training_completions).toHaveLength(1);
    expect((await caller().getSummary()).completed).toBe(1);
  });
  it("rejects a fabricated module without touching storage", async () => {
    await expect(
      caller().setComplete({ moduleId: "invented", complete: true })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });
  it.each(["getSummary", "teamCompletion", "setComplete"] as const)(
    "rejects unauthenticated %s before querying storage",
    async endpoint => {
      await expect(
        (caller(null)[endpoint] as Function)(
          endpoint === "setComplete" ? { moduleId, complete: true } : undefined
        )
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      expect(mocks.getDb).not.toHaveBeenCalled();
    }
  );
  it.each(["userId", "viewerId", "role", "handlerId"])(
    "rejects submitted impersonation field %s rather than silently granting it",
    async key => {
      await expect(
        (caller().setComplete as Function)({
          moduleId,
          complete: true,
          [key]: 92,
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        (caller().getSummary as Function)({ [key]: 92 })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(mocks.getDb).not.toHaveBeenCalled();
    }
  );
  it("denies ordinary-user team queries even when a fake preview requests a real member", async () => {
    await expect(caller().teamCompletion()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      caller().getSummary({ previewHandlerId: 7 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("uses authenticated context's preview member's linked account, not admin progress", async () => {
    tables.training_completions.push(saved(41, "claim-at-a-glance"), saved(92));
    mocks.authenticated = person(41, null, "admin");
    const ctx = await createContext({
      req: { headers: { "x-impersonate-handler-id": "7" } },
      res: {},
    } as unknown as Parameters<typeof createContext>[0]);
    const result = await trainingRouter
      .createCaller(ctx)
      .getSummary({ previewHandlerId: 7 });
    expect(result).toMatchObject({
      completed: 1,
      viewer: { name: "Synthetic Handler 7", isPreview: true, canWrite: false },
      canViewTeam: false,
    });
    expect(
      result.modules.find(module => module.id === moduleId)?.complete
    ).toBe(true);
    expect(filters.at(-1)?.params).toEqual([92]);
  });
  it("preview never falls back to admin completions when the member has no linked account", async () => {
    tables.users = [person(41, null, "admin")];
    tables.training_completions.push(saved(41));
    const result = await caller(person(41, 7, "admin"), {
      "x-impersonate-handler-id": "7",
    }).getSummary({ previewHandlerId: 7 });
    expect(result).toMatchObject({
      completed: 0,
      viewer: { accountLinked: false, canWrite: false },
    });
    expect(filters.some(filter => filter.sql.includes("user_id"))).toBe(false);
  });
  it("uses an exact unique email link for a preview when no explicit account link exists", async () => {
    tables.users.push({ ...person(93), email: " TEST7@EXAMPLE.TEST " });
    tables.users = tables.users.filter(user => user.id !== 92);
    tables.training_completions.push(saved(93));
    expect(
      (
        await caller(person(41, 7, "admin"), {
          "x-impersonate-handler-id": "7",
        }).getSummary()
      ).completed
    ).toBe(1);
  });
  it("rejects ambiguous preview account mapping rather than showing fabricated progress", async () => {
    tables.users.push(person(93, 7));
    await expect(
      caller(person(41, 7, "admin"), {
        "x-impersonate-handler-id": "7",
      }).getSummary()
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
  it("denies preview writes and team queries before DB access, even when no preview input was submitted", async () => {
    const client = caller(person(41, 7, "admin"), {
      "x-impersonate-handler-id": "7",
    });
    await expect(
      client.setComplete({ moduleId, complete: true })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(client.teamCompletion()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });
  it.each([
    "",
    "7junk",
    "7.0",
    "07",
    " 7",
    "7 ",
    "-7",
    "0",
    ["7"],
    "9007199254740993",
  ])("denies malformed preview header %j", async header => {
    const client = caller(person(41, 7, "admin"), {
      "x-impersonate-handler-id": header,
    });
    await expect(client.getSummary()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(client.teamCompletion()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      client.setComplete({ moduleId, complete: true })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it.each([
    person(41, null, "admin"),
    person(41, 8, "admin"),
    person(41, 7, "user"),
  ])(
    "cannot borrow role or handler identity from an inconsistent preview header",
    async user => {
      await expect(
        caller(user, { "x-impersonate-handler-id": "7" }).getSummary()
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(mocks.getDb).not.toHaveBeenCalled();
    }
  );
  it.each([
    { isImpersonating: true },
    { impersonating: true },
    { isCron: true },
  ])("rejects inconsistent preview or system-account flags %j", async flags => {
    await expect(
      caller({ ...person(41, null, "admin"), ...flags }).teamCompletion()
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("an admin's native handler link does not by itself imply preview", async () => {
    const result = await caller(person(41, 7, "admin")).getSummary({
      previewHandlerId: null,
    });
    expect(result).toMatchObject({
      canViewTeam: true,
      viewer: { canWrite: true, isPreview: false },
    });
  });
  it("team matrix lists actual active roster members including those without accounts and unlinked staff; no sample users", async () => {
    tables.handlers.push(
      handler(8),
      handler(9, "inactive@example.test", false)
    );
    tables.users.push(person(99, 9), person(93, 7));
    tables.training_completions.push(saved(92), saved(41, "claim-at-a-glance"));
    const result = await caller(person(41, null, "admin")).teamCompletion();
    expect(result.members.map(member => member.key)).toEqual([
      "user-41",
      "handler-7",
      "handler-8",
    ]);
    expect(result.modules).toEqual(TRAINING_MODULES);
    expect(result.members.find(member => member.handlerId === 7)).toMatchObject(
      { accountCount: 2, completed: 1 }
    );
    expect(result.members.find(member => member.handlerId === 8)).toMatchObject(
      { accountCount: 0, completed: 0 }
    );
    expect(writes).toEqual([]);
  });
  it("combines only confirmed Cabrera profiles, unions genuinely linked saved progress, and retains source IDs without writes", async () => {
    tables.handlers = [
      { ...handler(7), name: "Geovanni Cabrera" },
      { ...handler(8), name: "Giovanni Cabrera" },
      { ...handler(9), name: "Giovanni Caberra" },
    ];
    tables.users = [
      person(41, null, "admin"),
      person(92, 7),
      person(93, 8),
      { ...person(94), email: " TEST7@EXAMPLE.TEST " },
      // A matching name never overrides the real profile link.
      { ...person(95, 9), name: "Giovanni Cabrera" },
      // A matching name alone is not an account link.
      { ...person(96), name: "Geovanni Cabrera" },
    ];
    const first = { ...saved(92), completedAt: 1780000000000 };
    const second = {
      ...saved(93, "claim-at-a-glance"),
      completedAt: 1785000000000,
    };
    tables.training_completions = [
      saved(93, moduleId, false),
      first,
      second,
      saved(94, "claim-at-a-glance"),
      saved(95, "loss-of-use-diminished-value"),
      saved(96, "loss-of-use-diminished-value"),
      saved(92, "retired-module"),
    ];
    const original = structuredClone(tables);
    const result = await caller(person(41, null, "admin")).teamCompletion();
    const merged = result.members.filter(
      member => member.name === "Giovanni Cabrera"
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      key: "handler-8",
      handlerId: 8,
      sourceHandlerIds: [7, 8],
      sourceUserIds: [92, 93, 94],
      identityConfirmationRequired: false,
      accountCount: 3,
      completed: 2,
      total: 3,
    });
    expect(
      merged[0].modules.map(module => [module.complete, module.completedAt])
    ).toEqual([
      [true, first.completedAt],
      [true, second.completedAt],
      [false, null],
    ]);
    expect(result.members.find(member => member.handlerId === 9)).toMatchObject(
      {
        name: "Giovanni Caberra",
        sourceUserIds: [95],
        completed: 1,
      }
    );
    expect(
      result.members.find(member => member.key === "user-96")
    ).toMatchObject({
      name: "Geovanni Cabrera",
      sourceHandlerIds: [],
      sourceUserIds: [96],
      completed: 1,
    });
    tables.handlers.reverse();
    expect(
      (await caller(person(41, null, "admin")).teamCompletion()).members
    ).toEqual(result.members);
    tables.handlers.reverse();
    expect(tables).toEqual(original);
    expect(writes).toEqual([]);
  });
  it("includes linked history of an inactive confirmed alias without restoring other inactive roster members or seeding progress", async () => {
    tables.handlers = [
      { ...handler(7, "test7@example.test", false), name: "Giovanni Cabrera" },
      { ...handler(8), name: "Geovanni Cabrera" },
      handler(9, "inactive@example.test", false),
    ];
    tables.users = [person(92, 7), person(93, 8), person(94, 9)];
    tables.training_completions = [saved(92), saved(94, "claim-at-a-glance")];
    const client = caller(person(41, null, "admin"));
    const result = await client.teamCompletion();
    expect(result.members).toHaveLength(1);
    expect(result.members[0]).toMatchObject({
      key: "handler-8",
      name: "Giovanni Cabrera",
      sourceHandlerIds: [7, 8],
      sourceUserIds: [92, 93],
      accountCount: 2,
      completed: 1,
    });
    tables.training_completions = [];
    expect((await client.teamCompletion()).members[0]).toMatchObject({
      completed: 0,
    });
    expect(tables.training_completions).toEqual([]);
    tables.handlers[1].active = false;
    expect((await client.teamCompletion()).members).toEqual([]);
    expect(writes).toEqual([]);
  });
  it("does not turn ambiguous emails into genuine links after merging Cabrera display rows", async () => {
    tables.handlers = [
      { ...handler(7, "shared@example.test"), name: "Geovanni Cabrera" },
      { ...handler(8, "shared@example.test"), name: "Giovanni Cabrera" },
    ];
    tables.users = [{ ...person(92), email: "shared@example.test" }];
    tables.training_completions = [saved(92)];
    const result = await caller(person(41, null, "admin")).teamCompletion();
    expect(result.members.find(member => member.handlerId === 8)).toMatchObject(
      {
        name: "Giovanni Cabrera",
        sourceHandlerIds: [7, 8],
        sourceUserIds: [],
        accountCount: 0,
        completed: 0,
      }
    );
    expect(
      result.members.find(member => member.key === "user-92")
    ).toMatchObject({
      sourceUserIds: [92],
      accountCount: 1,
      completed: 1,
    });
    expect(writes).toEqual([]);
  });
  it("keeps D'emily and Demily Flores separate and flagged pending confirmation without other fuzzy name merges", async () => {
    tables.handlers = [
      { ...handler(7), name: "D'emily" },
      { ...handler(8), name: "Demily Flores" },
      { ...handler(9), name: "D’emily Flores" },
      { ...handler(10), name: "Giovanni Cabrera Jr" },
    ];
    tables.users = [
      person(92, 7),
      person(93, 8),
      person(94, 9),
      person(95, 10),
    ];
    tables.training_completions = [saved(92), saved(93, "claim-at-a-glance")];
    const result = await caller(person(41, null, "admin")).teamCompletion();
    expect(result.members).toHaveLength(4);
    for (const [id, userId, completed] of [
      [7, 92, 1],
      [8, 93, 1],
      [9, 94, 0],
    ]) {
      expect(
        result.members.find(member => member.handlerId === id)
      ).toMatchObject({
        sourceHandlerIds: [id],
        sourceUserIds: [userId],
        completed,
        identityConfirmationRequired: true,
      });
    }
    expect(
      result.members.find(member => member.handlerId === 10)
    ).toMatchObject({
      name: "Giovanni Cabrera Jr",
      sourceHandlerIds: [10],
      completed: 0,
      identityConfirmationRequired: false,
    });
    expect(result.limitations).toEqual([
      {
        code: "identity_confirmation_required",
        message:
          "D'emily and Demily Flores remain separate identities pending confirmation.",
      },
    ]);
    expect(writes).toEqual([]);
  });
  it("keeps own progress, account-specific writes and handler previews isolated despite the read-only Cabrera union", async () => {
    tables.handlers = [
      { ...handler(7), name: "Geovanni Cabrera" },
      { ...handler(8), name: "Giovanni Cabrera" },
    ];
    tables.users = [person(92, 7), person(93, 8)];
    tables.training_completions = [saved(92), saved(93, "claim-at-a-glance")];
    expect((await caller(person(92, 7)).getSummary()).completed).toBe(1);
    expect((await caller(person(93, 8)).getSummary()).completed).toBe(1);
    await caller(person(92, 7)).setComplete({ moduleId, complete: false });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ userId: 92, moduleId, complete: false });
    expect(tables.training_completions.find(row => row.userId === 93)).toEqual(
      saved(93, "claim-at-a-glance")
    );
    expect((await caller(person(92, 7)).getSummary()).completed).toBe(0);
    const preview = caller(person(41, 7, "admin"), {
      "x-impersonate-handler-id": "7",
    });
    expect(await preview.getSummary()).toMatchObject({
      completed: 0,
      canViewTeam: false,
      viewer: { name: "Geovanni Cabrera", isPreview: true, canWrite: false },
    });
    expect(filters.at(-1)?.params).toEqual([92]);
    mocks.getDb.mockClear();
    await expect(preview.teamCompletion()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      preview.setComplete({ moduleId, complete: true })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(writes).toHaveLength(1);
  });
  it("fails closed when storage is absent and never reports 0 as if it were fetched", async () => {
    mocks.getDb.mockResolvedValue(null);
    await expect(caller().getSummary()).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
    await expect(
      caller().setComplete({ moduleId, complete: true })
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });
  it("propagates storage errors instead of pretending a write succeeded", async () => {
    mocks.getDb.mockRejectedValue(new Error("Synthetic DB unavailable"));
    await expect(
      caller().setComplete({ moduleId, complete: true })
    ).rejects.toThrow("Synthetic DB unavailable");
    expect(writes).toEqual([]);
  });
  it("summary includes false/absent and unknown rows without fabricated completions", () => {
    expect(
      trainingSummary([saved(41, moduleId, false), saved(41, "retired")])
    ).toMatchObject({ completed: 0, total: 3 });
  });
});

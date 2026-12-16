import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const connection = vi.hoisted(() => ({ query: vi.fn() }));
// Use real Drizzle SQL and transactions, but replace its factory's connection input.
// The actual factory receives only this inert client, never an environment URL.
vi.mock("drizzle-orm/mysql2", async importOriginal => {
  const actual = await importOriginal<typeof import("drizzle-orm/mysql2")>();
  return { ...actual, drizzle: () => actual.drizzle({ client: { query: connection.query } as any }) };
});
vi.mock("mysql2", () => ({
  createPool: () => { throw new Error("Real pools are forbidden in draft-save tests"); },
  createConnection: () => { throw new Error("Real connections are forbidden in draft-save tests"); },
}));

import { saveDocgenDraft } from "./db";

const userId = 7;
const draftId = 41;
const tabKey = "release-bi";
const tabLabel = "BI Release";
const formData = { claimant: "Synthetic claimant", nested: { checked: true }, amount: "1500.00" };
const unavailable = "Draft is unavailable or cannot be updated. Reload drafts and try again.";
const header = { insertId: 0, affectedRows: 0, changedRows: 0 };
const selected = (overrides: Record<string, unknown> = {}) => ({ id: draftId, userId, tabKey, status: "draft", ...overrides });
const sqlCalls = () => connection.query.mock.calls.map(([query]) => query.sql as string);
const reply = (value: unknown) => [value, []];

function updateReplies(row: ReturnType<typeof selected> | null, updateHeader = header) {
  connection.query.mockResolvedValueOnce(reply(header)) // begin
    .mockResolvedValueOnce(reply(row ? [[row.id, row.userId, row.tabKey, row.status]] : []))
    .mockResolvedValueOnce(reply(row && row.userId === userId && row.id === draftId && row.tabKey === tabKey && row.status === "draft" ? updateHeader : header))
    .mockResolvedValueOnce(reply(header)); // commit, or unused after rollback
}

beforeEach(() => {
  // All test commands blank production URLs; this non-URL only gates the inert mocked driver.
  vi.stubEnv("DATABASE_URL", "synthetic-draft-save-no-connection");
  connection.query.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("saveDocgenDraft native persistence acknowledgments", () => {
  it("updates only an owned same-tab draft while holding a row lock until commit", async () => {
    const frozenInput = Object.freeze({ claimant: "Synthetic claimant", nested: Object.freeze({ checked: true }), amount: "1500.00" });
    updateReplies(selected(), { insertId: 0, affectedRows: 1, changedRows: 1 });
    await expect(saveDocgenDraft(userId, tabKey, "Untrusted replacement label", "CLAIM-7", frozenInput, draftId)).resolves.toBe(draftId);
    const sql = sqlCalls();
    expect(sql).toHaveLength(4);
    expect(sql[0]).toBe("begin");
    expect(sql[1]).toMatch(/^select .* from `docgen_drafts` where .* limit \? for update$/);
    expect(sql[1]).toContain("`docgen_drafts`.`id` = ?");
    expect(sql[1]).toContain("`docgen_drafts`.`userId` = ?");
    expect(connection.query.mock.calls[1][1]).toEqual([draftId, userId, 1]);
    expect(sql[2]).toMatch(/^update `docgen_drafts` set /);
    const [setClause, whereClause] = sql[2].split(" where ");
    expect(setClause).toContain("`formData` = ?");
    expect(setClause).toContain("`claimNumber` = ?");
    expect(setClause).toContain("`updatedAt` = ?");
    for (const identity of ["id", "userId", "tabKey", "tabLabel", "status", "createdAt"]) {
      expect(setClause).not.toContain(`\`${identity}\` =`);
    }
    for (const identity of ["id", "userId", "tabKey", "status"]) {
      expect(whereClause).toContain(`\`docgen_drafts\`.\`${identity}\` = ?`);
    }
    const updateParams = connection.query.mock.calls[2][1];
    expect(updateParams.slice(0, 2)).toEqual(["CLAIM-7", JSON.stringify(frozenInput)]);
    expect(updateParams.slice(-4)).toEqual([draftId, userId, tabKey, "draft"]);
    expect(sql[3]).toBe("commit");
    expect(frozenInput).toEqual(formData);
  });

  it("acknowledges an unchanged locked draft even with zero affected and changed rows", async () => {
    updateReplies(selected());
    await expect(saveDocgenDraft(userId, tabKey, tabLabel, null, formData, draftId)).resolves.toBe(draftId);
    expect(sqlCalls().at(-1)).toBe("commit");
    expect(connection.query.mock.calls[2][1].slice(0, 2)).toEqual([null, JSON.stringify(formData)]);
  });

  it.each([
    ["missing", null],
    ["foreign", selected({ userId: 8 })],
    ["wrong id", selected({ id: 42 })],
    ["different tab", selected({ tabKey: "tl-settlement" })],
    ["finalized", selected({ status: "finalized" })],
    ["finalized Header run", selected({ tabKey: "estimate-header-swap", status: "finalized" })],
    ["unknown status", selected({ status: "sent" })],
  ])("rejects a %s target without mutating or disclosing its identity", async (_label, row) => {
    const snapshot = structuredClone(row);
    const inputSnapshot = structuredClone(formData);
    updateReplies(row);
    await expect(saveDocgenDraft(userId, tabKey, tabLabel, "CLAIM-7", formData, draftId)).rejects.toThrow(unavailable);
    expect(sqlCalls()).toHaveLength(3);
    expect(sqlCalls()[1]).toMatch(/for update$/);
    expect(sqlCalls().at(-1)).toBe("rollback");
    expect(sqlCalls().some(sql => /^(update|insert) /i.test(sql))).toBe(false);
    expect(row).toEqual(snapshot);
    expect(formData).toEqual(inputSnapshot);
  });

  it("rejects a same-tab finalized Header run without changing its historical data", async () => {
    const run = selected({ tabKey: "estimate-header-swap", status: "finalized" });
    updateReplies(run);
    await expect(saveDocgenDraft(userId, "estimate-header-swap", "Header", null, formData, draftId)).rejects.toThrow(unavailable);
    expect(sqlCalls()).toHaveLength(3);
    expect(sqlCalls().at(-1)).toBe("rollback");
    expect(run).toEqual(selected({ tabKey: "estimate-header-swap", status: "finalized" }));
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, null])(
    "rejects explicit invalid update identity %s instead of accidentally inserting",
    async badId => {
      await expect(saveDocgenDraft(userId, tabKey, tabLabel, null, formData, badId as number)).rejects.toThrow(unavailable);
      expect(connection.query).not.toHaveBeenCalled();
    },
  );

  it("does not acknowledge before the transaction commit resolves", async () => {
    let release!: (value: unknown) => void;
    let commitEntered!: () => void;
    const entered = new Promise<void>(resolve => { commitEntered = resolve; });
    connection.query.mockResolvedValueOnce(reply(header))
      .mockResolvedValueOnce(reply([[draftId, userId, tabKey, "draft"]]))
      .mockResolvedValueOnce(reply(header))
      .mockImplementationOnce(() => { commitEntered(); return new Promise(resolve => { release = resolve; }); });
    let acknowledged = false;
    const saving = saveDocgenDraft(userId, tabKey, tabLabel, null, formData, draftId).then(id => { acknowledged = true; return id; });
    await entered;
    expect(acknowledged).toBe(false);
    release(reply(header));
    await expect(saving).resolves.toBe(draftId);
  });

  it.each(["select", "update", "commit"])("propagates a %s failure instead of acknowledging success", async stage => {
    connection.query.mockResolvedValueOnce(reply(header));
    if (stage !== "select") connection.query.mockResolvedValueOnce(reply([[draftId, userId, tabKey, "draft"]]));
    if (stage === "commit") connection.query.mockResolvedValueOnce(reply(header));
    connection.query.mockRejectedValueOnce(new Error("synthetic persistence failure"))
      .mockResolvedValueOnce(reply(header));
    await expect(saveDocgenDraft(userId, tabKey, tabLabel, null, formData, draftId)).rejects.toThrow();
    expect(sqlCalls().at(-1)).toBe("rollback");
  });

  it("returns a valid newly allocated id and preserves new draft inputs and the draft status default", async () => {
    connection.query.mockResolvedValueOnce(reply({ insertId: 123, affectedRows: 1 }));
    const inputSnapshot = structuredClone(formData);
    await expect(saveDocgenDraft(userId, tabKey, tabLabel, "CLAIM-7", formData)).resolves.toBe(123);
    expect(sqlCalls()).toHaveLength(1);
    expect(sqlCalls()[0]).toMatch(/^insert into `docgen_drafts`/);
    expect(sqlCalls()[0]).toContain("`status`");
    expect(sqlCalls()[0]).toContain("values (default, ?, ?, ?, ?, ?, default, default, default)");
    expect(connection.query.mock.calls[0][1]).toEqual([userId, tabKey, tabLabel, "CLAIM-7", JSON.stringify(formData)]);
    expect(formData).toEqual(inputSnapshot);
  });

  it.each([undefined, null, 0, -1, 1.5, "123", Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    "rejects an invalid insert acknowledgment %s", async insertId => {
      connection.query.mockResolvedValueOnce(reply({ insertId, affectedRows: 1 }));
      await expect(saveDocgenDraft(userId, tabKey, tabLabel, null, formData)).rejects.toThrow("Draft could not be saved. Please try again.");
      expect(sqlCalls()).toHaveLength(1);
    },
  );

  it("propagates insert failures instead of inventing a saved id", async () => {
    connection.query.mockRejectedValueOnce(new Error("synthetic insert failure"));
    await expect(saveDocgenDraft(userId, tabKey, tabLabel, null, formData)).rejects.toThrow();
    expect(sqlCalls()).toHaveLength(1);
  });
});

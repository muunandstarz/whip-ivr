import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ database: null as any }));
vi.mock("drizzle-orm/mysql2", () => ({ drizzle: () => fake.database }));
import { users } from "../drizzle/schema";
import { avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
import { linkUserToHandler, updateUserRole } from "./db";

const originalDatabaseUrl = process.env.DATABASE_URL;
// The adapter is fully mocked; this sentinel cannot open a real connection.
process.env.DATABASE_URL = "synthetic-memory-admission-test";
afterAll(() => { process.env.DATABASE_URL = originalDatabaseUrl; });
const writes: { table: unknown; patch?: any; values?: any; conflict?: any; transaction: boolean }[] = [];
let inTransaction = false;
const database: any = {
  update(table: unknown) { return { set(patch: any) { writes.push({ table, patch, transaction: inTransaction }); return { where: async () => [] }; } }; },
  insert(table: unknown) { return { values(values: any) { const row = { table, values, transaction: inTransaction } as typeof writes[number]; writes.push(row); return { onDuplicateKeyUpdate: async ({ set }: any) => { row.conflict = set; return []; } }; } }; },
  async transaction(action: any) { inTransaction = true; try { return await action(database); } finally { inTransaction = false; } },
};
beforeEach(() => { writes.length = 0; fake.database = database; });

describe("trusted Claims user management admission", () => {
  it("grants Claims admission with an explicit role update in the same transaction", async () => {
    await updateUserRole(42, "user");
    expect(writes).toHaveLength(2);
    expect(writes[0]).toMatchObject({ table: users, patch: { role: "user" }, transaction: true });
    expect(writes[1]).toMatchObject({ table: avowWorkspaceMembers, values: { userId: 42, claimsAccess: true, role: "none" }, conflict: { claimsAccess: true }, transaction: true });
    expect(writes[1].conflict).not.toHaveProperty("role");
    expect(writes[1].conflict).not.toHaveProperty("active");
  });
  it("grants Claims admission with an explicit handler link without elevating global or company roles", async () => {
    await linkUserToHandler(42, 7);
    expect(writes).toHaveLength(2);
    expect(writes[0]).toMatchObject({ table: users, patch: { handlerProfileId: 7 }, transaction: true });
    expect(writes[0].patch).not.toHaveProperty("role");
    expect(writes[1]).toMatchObject({ table: avowWorkspaceMembers, conflict: { claimsAccess: true }, transaction: true });
    expect(writes[1].conflict).not.toHaveProperty("role");
    expect(writes[1].conflict).not.toHaveProperty("active");
  });
  it("unlinking neither grants nor revokes either application membership", async () => {
    await linkUserToHandler(42, null);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ table: users, patch: { handlerProfileId: null }, transaction: true });
  });
});

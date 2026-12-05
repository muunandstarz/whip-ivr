import { TRPCError } from "@trpc/server";
import { and, eq, sql } from "drizzle-orm";
import { handlers, preAuthorizations, users, type Handler, type PreAuthorization } from "../drizzle/schema";
import { AGENT_EXTENSIONS, getHandlerExtension, HANDLER_EXTENSION_DIRECTORY } from "../shared/handlerExtensions";
import { userProvisioningSchema, type NormalizedUserProvisioningInput, type UserProvisioningInput } from "../shared/userProvisioning";
import { getDb } from "./db";

type ProvisioningDb = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type ProvisioningTransaction = Parameters<Parameters<ProvisioningDb["transaction"]>[0]>[0];

function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

/** Drizzle wraps driver errors in `cause`; do not treat other failures as retries. */
function isDuplicateKey(error: unknown): boolean {
  const seen = new Set<unknown>();
  while (error && typeof error === "object" && !seen.has(error)) {
    seen.add(error);
    const driver = error as { code?: string; errno?: number; cause?: unknown };
    if (driver.code === "ER_DUP_ENTRY" || driver.errno === 1062) return true;
    error = driver.cause;
  }
  return false;
}

function effectiveExtension(handler: Handler) {
  return handler.extension ?? (handler.aircallUserId ? AGENT_EXTENSIONS[handler.aircallUserId] : null) ?? getHandlerExtension(handler.name);
}

function assertDirectoryAvailable(input: NormalizedUserProvisioningInput) {
  if (!input.createHandler) return;
  // Directory entries reserve extensions even when their handler is inactive or
  // absent. An exact normalized directory name + extension may be provisioned;
  // generic UI input cannot supply or invent an Aircall user ID.
  const name = input.name.toLowerCase();
  const matchesName = (entry: typeof HANDLER_EXTENSION_DIRECTORY[number]) => entry.names.some(alias => alias.trim().toLowerCase() === name);
  if (input.extension && HANDLER_EXTENSION_DIRECTORY.some(entry => entry.extension === input.extension && !matchesName(entry))) {
    conflict("This extension is reserved by the canonical handler directory.");
  }
  if (HANDLER_EXTENSION_DIRECTORY.some(entry => matchesName(entry) && entry.extension !== input.extension)) {
    conflict("The requested extension does not match this name in the canonical handler directory.");
  }
}

async function assertNoAccount(tx: ProvisioningTransaction, email: string) {
  const existing = await tx.select({ id: users.id }).from(users)
    .where(sql`LOWER(TRIM(${users.email})) = ${email}`).limit(2).for("update");
  if (existing.length) conflict("An account already exists for this email. Manage its role and handler link explicitly.");
}

async function activeDirectory(tx: ProvisioningTransaction) {
  return tx.select().from(handlers).where(eq(handlers.active, true)).for("update");
}

function assertActiveConflicts(input: NormalizedUserProvisioningInput, active: Handler[], allowedHandlerId?: number) {
  const matchingEmail = active.filter(handler => handler.email?.trim().toLowerCase() === input.email);
  if (matchingEmail.some(handler => handler.id !== allowedHandlerId) || matchingEmail.length > 1) {
    conflict("An active handler already uses this email. Manage the existing profile instead.");
  }
  if (input.extension && active.some(handler => handler.id !== allowedHandlerId && effectiveExtension(handler) === input.extension)) {
    conflict("This extension is already assigned to an active handler.");
  }
}

function result(pending: Pick<PreAuthorization, "id" | "email" | "name" | "role" | "handlerProfileId">, handler: Handler | null, idempotent: boolean) {
  return {
    success: true as const,
    status: "pending" as const,
    idempotent,
    preAuthorizationId: pending.id,
    handlerProfileId: pending.handlerProfileId,
    name: pending.name ?? handler?.name ?? null,
    email: pending.email,
    role: pending.role,
    handlerRole: handler?.role ?? null,
    extension: handler ? effectiveExtension(handler) : null,
  };
}

async function reusePending(tx: ProvisioningTransaction, input: NormalizedUserProvisioningInput) {
  const pendingRows = await tx.select().from(preAuthorizations)
    .where(sql`LOWER(TRIM(${preAuthorizations.email})) = ${input.email}`).limit(2).for("update");
  if (pendingRows.length !== 1) conflict("The email or extension was assigned by another provisioning request. Please refresh and retry.");
  const pending = pendingRows[0];
  await assertNoAccount(tx, input.email);
  const active = await activeDirectory(tx);
  const handler = active.find(row => row.id === pending.handlerProfileId) ?? null;
  const same = pending.role === input.role
    && (pending.name ?? handler?.name) === input.name
    && (input.createHandler
      ? handler !== null && handler.name === input.name && handler.email?.trim().toLowerCase() === input.email
        && handler.role === input.handlerRole && (handler.extension ?? null) === (input.extension ?? null)
      : pending.handlerProfileId === null);
  if (!same) conflict("A nonidentical pending pre-authorization already exists for this email.");
  assertDirectoryAvailable(input);
  assertActiveConflicts(input, active, handler?.id);
  return result(pending, handler, true);
}

/**
 * Creates pending access, never an authenticated account. The unique pending
 * email is inserted FIRST so same-email races serialize before handler creation.
 * A duplicate insert rolls back and enters a fresh locking transaction: no
 * upsert can silently alter an existing role, name, or handler link.
 */
export async function provisionUser(rawInput: UserProvisioningInput, addedBy: string) {
  const input = userProvisioningSchema.parse(rawInput);
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
  try {
    return await db.transaction(async tx => {
      const [inserted] = await tx.insert(preAuthorizations).values({
        email: input.email, name: input.name, role: input.role,
        handlerProfileId: null, addedBy: addedBy.slice(0, 255),
      }).$returningId();
      if (!inserted) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Pending access was not created" });
      const pendingMatches = await tx.select({ id: preAuthorizations.id }).from(preAuthorizations)
        .where(sql`LOWER(TRIM(${preAuthorizations.email})) = ${input.email}`).limit(2).for("update");
      if (pendingMatches.length !== 1 || pendingMatches[0].id !== inserted.id) {
        conflict("A pending pre-authorization already uses this normalized email.");
      }
      await assertNoAccount(tx, input.email);
      const active = await activeDirectory(tx);
      assertDirectoryAvailable(input);
      assertActiveConflicts(input, active);
      let handler: Handler | null = null;
      if (input.createHandler) {
        const [created] = await tx.insert(handlers).values({
          name: input.name, email: input.email, role: input.handlerRole!,
          extension: input.extension ?? null, active: true,
        }).$returningId();
        if (!created) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Handler profile was not created" });
        await tx.update(preAuthorizations).set({ handlerProfileId: created.id })
          .where(and(eq(preAuthorizations.id, inserted.id), eq(preAuthorizations.email, input.email)));
        handler = { id: created.id, name: input.name, email: input.email, role: input.handlerRole!,
          extension: input.extension ?? null, active: true, aircallUserId: null, createdAt: new Date() };
      }
      return result({ id: inserted.id, email: input.email, name: input.name, role: input.role, handlerProfileId: handler?.id ?? null }, handler, false);
    });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    return db.transaction(tx => reusePending(tx, input));
  }
}

/** Additive list fields; preserves all legacy pending pre-authorization fields. */
export async function listProvisionedPreAuthorizations() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({ pending: preAuthorizations, handler: handlers })
    .from(preAuthorizations).leftJoin(handlers, eq(preAuthorizations.handlerProfileId, handlers.id))
    .orderBy(preAuthorizations.createdAt);
  return rows.map(({ pending, handler }) => ({
    ...pending,
    name: pending.name ?? handler?.name ?? null,
    handlerName: handler?.name ?? null,
    handlerRole: handler?.role ?? null,
    extension: handler ? effectiveExtension(handler) : null,
  }));
}

/**
 * Integration helper for db.applyPreAuthorization (owned by the parent): merge
 * this into its existing updates before updating users. Null legacy names remain
 * untouched. The existing OAuth/pre-authorization consumption flow is unchanged.
 */
export function preAuthorizationNameUpdate(pending: Pick<PreAuthorization, "name">): { name?: string } {
  const name = pending.name?.trim();
  return name ? { name } : {};
}

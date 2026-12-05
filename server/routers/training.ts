import { TRPCError } from "@trpc/server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { handlers, users, type Handler, type User } from "../../drizzle/schema";
import {
  trainingCompletions,
  type TrainingCompletion,
} from "../../drizzle/trainingSchema";
import { getDb } from "../db";
import { protectedProcedure, router } from "../_core/trpc";
import type { TrpcContext } from "../_core/context";
import { academyProcedures } from "../trainingAcademyProcedures";
import { toolsProcedures } from "../academyToolsProcedures";

/** Extend here with a stable new ID; never recycle IDs or fabricate source material. */
export const TRAINING_MODULES: ReadonlyArray<{
  id: string;
  title: string;
  audiences: readonly string[];
  sourceHref: string | null;
}> = [
  {
    id: "recorded-statements",
    title: "Recorded statements",
    audiences: ["Intake", "First Party"],
    sourceHref: null,
  },
  {
    id: "claim-at-a-glance",
    title: "Reading a claim at a glance",
    audiences: ["Processors"],
    sourceHref: null,
  },
  {
    id: "loss-of-use-diminished-value",
    title: "Loss of Use and diminished value",
    audiences: ["First Party"],
    sourceHref: "https://claude.ai/artifact/HB6kQcvrK6H1KA2Xw2xcTJ",
  },
];

const viewerInput = z
  .object({
    previewHandlerId: z.number().int().positive().safe().nullable().optional(),
  })
  .strict()
  .optional();
const setInput = z
  .object({
    moduleId: z.string().min(1).max(80),
    complete: z.boolean(),
    previewHandlerId: z.number().int().positive().safe().nullable().optional(),
  })
  .strict();

/** Cache-key input must match authenticated context; it can never select a user. */
function previewId(ctx: TrpcContext, requested?: number | null): number | null {
  const user = ctx.user! as User & {
    isImpersonating?: boolean;
    impersonating?: boolean;
    isCron?: boolean;
  };
  if (!Number.isSafeInteger(user.id) || user.id <= 0 || user.isCron) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "A signed-in team account is required.",
    });
  }
  const hasHeader = Object.prototype.hasOwnProperty.call(
    ctx.req.headers,
    "x-impersonate-handler-id"
  );
  const header = ctx.req.headers["x-impersonate-handler-id"];
  const id =
    hasHeader && typeof header === "string" && /^[1-9]\d*$/.test(header)
      ? Number(header)
      : null;
  if (
    user.isImpersonating ||
    user.impersonating ||
    (hasHeader &&
      (user.role !== "admin" ||
        !Number.isSafeInteger(id) ||
        !id ||
        id !== user.handlerProfileId)) ||
    (requested !== undefined && requested !== id)
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Training viewer does not match the authenticated session. Exit Handler View and retry.",
    });
  }
  return id;
}

async function database() {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Training storage is unavailable. Progress has not been loaded.",
    });
  return db;
}

export function trainingSummary(rows: readonly TrainingCompletion[]) {
  const modules = TRAINING_MODULES.map(module => {
    const completion = rows.find(row => row.moduleId === module.id);
    return {
      ...module,
      complete: completion?.complete === true,
      completedAt: completion?.complete ? completion.completedAt : null,
    };
  });
  return {
    completed: modules.filter(module => module.complete).length,
    total: modules.length,
    modules,
  };
}

type TeamUser = Pick<
  User,
  "id" | "name" | "email" | "role" | "handlerProfileId"
>;
type TeamHandler = Pick<Handler, "id" | "name" | "email" | "role" | "active">;
const emailKey = (value: string | null) => value?.trim().toLowerCase() || null;

// Confirmed by the Claims Desk spec; never use this reporting alias for auth,
// preview selection, account linking, or writes. Other names are not merged.
const isConfirmedCabrera = (name: string) =>
  /^(geovanni|giovanni) cabrera$/i.test(name.trim().replace(/\s+/g, " "));
const needsIdentityConfirmation = (name: string) =>
  /^(d['’]emily(?: flores)?|demily flores)$/i.test(name.trim());

/** One row per real active roster member, plus unlinked signed-in team accounts.
 * Explicit account links take precedence. Email linking is used only when unique.
 * Multiple linked accounts are disclosed; a saved completion from any linked
 * account counts, rather than inventing a representative or seeding progress.
 * Only confirmed Geovanni/Giovanni profiles share a read-only reporting row;
 * inactive aliases contribute linked history only when an active alias exists.
 */
export function trainingTeamMatrix(
  team: readonly TeamHandler[],
  accounts: readonly TeamUser[],
  completions: readonly TrainingCompletion[]
) {
  const claimed = new Set<number>();
  const groups = new Map<string, TeamHandler[]>();
  const hasActiveCabrera = team.some(
    handler => handler.active && isConfirmedCabrera(handler.name)
  );
  for (const handler of team) {
    const confirmed = isConfirmedCabrera(handler.name);
    if (!handler.active && !(confirmed && hasActiveCabrera)) continue;
    const key = confirmed ? "confirmed-cabrera" : `handler-${handler.id}`;
    const group = groups.get(key) ?? [];
    group.push(handler);
    groups.set(key, group);
  }
  const rows = Array.from(groups.values()).map(group => {
    // Keep an actual active profile as the row ID, preferring Giovanni's
    // spelling deterministically. All original profile/account IDs survive.
    const handler = group
      .filter(member => member.active)
      .sort(
        (a, b) =>
          Number(/^giovanni cabrera$/i.test(b.name.trim())) -
            Number(/^giovanni cabrera$/i.test(a.name.trim())) || a.id - b.id
      )[0];
    const sourceHandlerIds = group
      .map(member => member.id)
      .sort((a, b) => a - b);
    const profileIds = new Set(sourceHandlerIds);
    const linked = accounts.filter(user => {
      if (user.handlerProfileId !== null)
        return profileIds.has(user.handlerProfileId);
      const email = emailKey(user.email);
      return (
        email !== null &&
        group.some(member => email === emailKey(member.email)) &&
        // Uniqueness stays tied to real profiles, not the logical group.
        team.filter(candidate => emailKey(candidate.email) === email).length ===
          1
      );
    });
    linked.forEach(user => claimed.add(user.id));
    const ids = new Set(linked.map(user => user.id));
    // Choose an actual completed record per module, retaining its timestamp.
    const saved = TRAINING_MODULES.flatMap(module => {
      const matches = completions.filter(
        row => ids.has(row.userId) && row.moduleId === module.id
      );
      const actual = matches.find(row => row.complete) ?? matches[0];
      return actual ? [actual] : [];
    });
    return {
      key: `handler-${handler.id}`,
      handlerId: handler.id as number | null,
      sourceHandlerIds,
      sourceUserIds: Array.from(ids).sort((a, b) => a - b),
      name: isConfirmedCabrera(handler.name)
        ? "Giovanni Cabrera"
        : handler.name,
      role: handler.role || "Team member",
      identityConfirmationRequired: needsIdentityConfirmation(handler.name),
      accountCount: ids.size,
      ...trainingSummary(saved),
    };
  });
  for (const account of accounts) {
    if (
      claimed.has(account.id) ||
      account.id <= 0 ||
      account.handlerProfileId !== null ||
      (emailKey(account.email) &&
        team.some(
          handler =>
            !handler.active &&
            emailKey(handler.email) === emailKey(account.email)
        ))
    )
      continue;
    rows.push({
      key: `user-${account.id}`,
      handlerId: null,
      sourceHandlerIds: [],
      sourceUserIds: [account.id],
      name:
        account.name?.trim() || account.email || `Team account ${account.id}`,
      role: account.role === "admin" ? "Admin" : "Team member",
      identityConfirmationRequired: needsIdentityConfirmation(
        account.name || ""
      ),
      accountCount: 1,
      ...trainingSummary(completions.filter(row => row.userId === account.id)),
    });
  }
  return {
    total: TRAINING_MODULES.length,
    modules: TRAINING_MODULES,
    limitations: rows.some(row => row.identityConfirmationRequired)
      ? [
          {
            code: "identity_confirmation_required",
            message:
              "D'emily and Demily Flores remain separate identities pending confirmation.",
          },
        ]
      : [],
    members: rows.sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export const trainingRouter = router({
  ...academyProcedures({ previewId, database, trainingTeamMatrix }),
  ...toolsProcedures({ previewId, database }),
  /** Home contract: completed, total, modules; optional preview ID splits cache keys. */
  getSummary: protectedProcedure
    .input(viewerInput)
    .query(async ({ ctx, input }) => {
      const preview = previewId(ctx, input?.previewHandlerId);
      const db = await database();
      let userId: number | null = ctx.user.id;
      let name = ctx.user.name || "Your account";
      let accountLinked = true;
      if (preview !== null) {
        const [handler] = await db
          .select()
          .from(handlers)
          .where(eq(handlers.id, preview))
          .limit(1);
        if (!handler?.active)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "This active team member was not found.",
          });
        name = handler.name;
        const explicit = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.handlerProfileId, preview))
          .limit(2);
        let linked = explicit;
        if (explicit.length === 0 && emailKey(handler.email)) {
          const sameEmailHandlers = await db
            .select({ id: handlers.id })
            .from(handlers)
            .where(
              sql`LOWER(TRIM(${handlers.email})) = ${emailKey(handler.email)}`
            )
            .limit(2);
          if (sameEmailHandlers.length === 1) {
            linked = await db
              .select({ id: users.id })
              .from(users)
              .where(
                sql`${users.handlerProfileId} IS NULL AND LOWER(TRIM(${users.email})) = ${emailKey(handler.email)}`
              )
              .limit(2);
          }
        }
        if (linked.length > 1)
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message:
              "This member has multiple linked accounts. Review account links before previewing progress.",
          });
        userId = linked[0]?.id ?? null;
        accountLinked = userId !== null;
      }
      const rows =
        userId === null
          ? []
          : await db
              .select()
              .from(trainingCompletions)
              .where(eq(trainingCompletions.userId, userId));
      return {
        ...trainingSummary(rows),
        viewer: {
          name,
          isPreview: preview !== null,
          accountLinked,
          canWrite: preview === null,
        },
        canViewTeam: ctx.user.role === "admin" && preview === null,
      };
    }),

  setComplete: protectedProcedure
    .input(setInput)
    .mutation(async ({ ctx, input }) => {
      if (previewId(ctx, input.previewHandlerId) !== null)
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "Handler Preview is read-only. Exit Handler View to update your own training.",
        });
      if (!TRAINING_MODULES.some(module => module.id === input.moduleId))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Unknown training module.",
        });
      const db = await database();
      const now = Date.now();
      const state = {
        complete: input.complete,
        completedAt: input.complete ? now : null,
        updatedAt: now,
      };
      await db
        .insert(trainingCompletions)
        .values({ userId: ctx.user.id, moduleId: input.moduleId, ...state })
        .onDuplicateKeyUpdate({ set: state });
      return { moduleId: input.moduleId, ...state };
    }),

  teamCompletion: protectedProcedure
    .input(viewerInput)
    .query(async ({ ctx, input }) => {
      const preview = previewId(ctx, input?.previewHandlerId);
      if (ctx.user.role !== "admin" || preview !== null)
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "Exit Handler View. Team completion is available only to native admins.",
        });
      const db = await database();
      const team = await db
        .select({
          id: handlers.id,
          name: handlers.name,
          email: handlers.email,
          role: handlers.role,
          active: handlers.active,
        })
        .from(handlers);
      const accounts = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          handlerProfileId: users.handlerProfileId,
        })
        .from(users);
      const completions = await db.select().from(trainingCompletions);
      return trainingTeamMatrix(team, accounts, completions);
    }),
});

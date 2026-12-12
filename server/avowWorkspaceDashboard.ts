import { initTRPC, TRPCError } from "@trpc/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import superjson from "superjson";
import { z } from "zod";
import { users } from "../drizzle/schema";
import { avowDocuments, avowEvents } from "../drizzle/avowprintSchema";
import { avowSigningRequests } from "../drizzle/avowprintSigningSchema";
import { avowWorkspaceDocuments } from "../drizzle/avowWorkspaceSchema";
import {
  COMPANY_AVOW_DASHBOARD_RECENT_LIMIT,
  type CompanyAvowDashboard,
  type CompanyAvowDashboardStatus,
} from "../shared/avowWorkspaceDashboard";
import type { TrpcContext } from "./_core/context";
import { publicProcedure } from "./_core/trpc";
import { assertAvowActor, type AvowContext } from "./avowprintService";
import { assertWorkspaceAccess, workspaceDb } from "./avowWorkspaceAccess";
import { companyDocumentVisibleToSql } from "./avowWorkspacePrivacy";

const latest = alias(avowSigningRequests, "dashboard_latest_request");
const unavailable = (): never => {
  throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Company dashboard data is unavailable. Please try again." });
};
const countValue = (value: unknown): number => {
  if (typeof value !== "number" && typeof value !== "string") return unavailable();
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0 || value === "") return unavailable();
  return number;
};

export function createAvowWorkspaceDashboardService(overrides: Partial<{
  database: typeof workspaceDb;
  access: typeof assertWorkspaceAccess;
  now: () => number;
}> = {}) {
  const deps = { database: workspaceDb, access: assertWorkspaceAccess, now: () => Date.now(), ...overrides };
  return {
    async dashboard(context: AvowContext): Promise<CompanyAvowDashboard> {
      // Match the existing native actor guard; never fall back to Claims or a
      // client-supplied scope. Direct service callers need company proof too.
      const actor = assertAvowActor({ ...context, user: context.workspaceUser ?? null });
      if (actor.avowGoogleVerified !== true) throw new TRPCError({ code: "FORBIDDEN", message: "A verified Google workspace session is required." });
      try {
        await deps.access(actor);
      } catch (error) {
        // Admission can query storage too. Keep actual permission errors, not
        // driver errors (which can include SQL, parameters and internal details).
        if (error instanceof TRPCError && (error.code === "UNAUTHORIZED" || error.code === "FORBIDDEN")) throw error;
        return unavailable();
      }
      try {
        const db = await deps.database();
        if (!db) return unavailable();
        return await db.transaction(async tx => {
          const asOf = deps.now();
          if (!Number.isSafeInteger(asOf) || asOf < 0) return unavailable();
          // Only scalar lifecycle metadata is read. The document+createdAt index
          // bounds the newer-request lookup; the request PK breaks timestamp ties.
          // Registry PK prevents duplication; its owner proof matches company files.
          const status = sql<CompanyAvowDashboardStatus>`case
            when ${avowDocuments.currentVersionId} is null then ${"draft"}
            when ${avowSigningRequests.id} is null or ${avowSigningRequests.versionId} <> ${avowDocuments.currentVersionId} then ${"preview_ready"}
            when ${avowSigningRequests.status} = ${"active"} then case when ${avowSigningRequests.expiresAt} > ${asOf} then ${"awaiting_signatures"} else ${"expired"} end
            when ${avowSigningRequests.status} = ${"completing"} then ${"completing"}
            when ${avowSigningRequests.status} = ${"completed"} then ${"completed"}
            when ${avowSigningRequests.status} = ${"declined"} then ${"declined"}
            when ${avowSigningRequests.status} = ${"voided"} then ${"voided"}
            else ${"invalid"} end`;
          const documents = tx.select({
            id: avowDocuments.id,
            title: avowDocuments.title,
            updatedAt: avowDocuments.updatedAt,
            ownerUserId: avowDocuments.ownerUserId,
            status: status.as("dashboard_status"),
          }).from(avowDocuments)
            .innerJoin(avowWorkspaceDocuments, and(
              eq(avowWorkspaceDocuments.documentId, avowDocuments.id),
              eq(avowWorkspaceDocuments.ownerUserId, avowDocuments.ownerUserId),
            ))
            .leftJoin(avowSigningRequests, eq(avowSigningRequests.documentId, avowDocuments.id))
            .where(and(
              // TiDB rejects subqueries in JOIN ON (errno 1105). Exclude any
              // request with a newer (createdAt, id) tuple in WHERE instead.
              // The null side of the LEFT JOIN survives for request-free drafts.
              sql`not exists (select 1 from ${avowSigningRequests} as ${sql.identifier("dashboard_latest_request")}
                where ${latest.documentId} = ${avowSigningRequests.documentId}
                and (${latest.createdAt} > ${avowSigningRequests.createdAt}
                  or (${latest.createdAt} = ${avowSigningRequests.createdAt} and ${latest.id} > ${avowSigningRequests.id})))`,
              eq(avowDocuments.kind, "standalone"),
              // Filter the source before BOTH aggregate counts and recent LIMIT.
              companyDocumentVisibleToSql(actor.id),
              sql`not exists (select 1 from ${avowEvents}
                where ${avowEvents.documentId} = ${avowDocuments.id}
                and ${avowEvents.type} = ${"draft_deleted"})`,
            )).as("dashboard_documents");
          const sum = (statuses: CompanyAvowDashboardStatus[]) => sql<number>`coalesce(sum(case when ${documents.status} in (${sql.join(statuses.map(value => sql`${value}`), sql`, `)}) then 1 else 0 end), 0)`;
          // One aggregate row over the complete company registry, never a page cap.
          const [counts] = await tx.select({
            totalDocuments: sql<number>`count(*)`,
            drafts: sum(["draft", "preview_ready"]),
            awaitingSignatures: sum(["awaiting_signatures", "completing"]),
            completed: sum(["completed"]),
            attention: sum(["declined", "voided", "expired"]),
          }).from(documents);
          if (!counts) return unavailable();
          const stats = {
            totalDocuments: countValue(counts.totalDocuments),
            drafts: countValue(counts.drafts),
            awaitingSignatures: countValue(counts.awaitingSignatures),
            completed: countValue(counts.completed),
            attention: countValue(counts.attention),
          };
          if (stats.totalDocuments !== stats.drafts + stats.awaitingSignatures + stats.completed + stats.attention) return unavailable();
          // LIMIT is applied before user-name joins, so display metadata stays bounded.
          const recent = tx.select().from(documents)
            .orderBy(desc(documents.updatedAt), desc(documents.id))
            .limit(COMPANY_AVOW_DASHBOARD_RECENT_LIMIT).as("dashboard_recent");
          const rows = await tx.select({
            id: recent.id, title: recent.title, status: recent.status, updatedAt: recent.updatedAt,
            ownerName: sql<string>`coalesce(nullif(${users.name}, ''), ${"Member"})`,
          }).from(recent).leftJoin(users, eq(users.id, recent.ownerUserId))
            .orderBy(desc(recent.updatedAt), desc(recent.id));
          if (rows.length > COMPANY_AVOW_DASHBOARD_RECENT_LIMIT || rows.length !== Math.min(stats.totalDocuments, COMPANY_AVOW_DASHBOARD_RECENT_LIMIT)) return unavailable();
          const recentDocuments = rows.map(row => ({
            id: row.id, title: row.title, status: row.status,
            updatedAt: countValue(row.updatedAt), ownerName: row.ownerName,
          }));
          return { asOf, stats, recentDocuments };
        // TiDB rejects START TRANSACTION READ ONLY (ER_NOT_SUPPORTED_YET).
        // Its supported consistent snapshot keeps both metadata SELECTs on one
        // REPEATABLE READ snapshot. This callback performs no writes; never retry
        // with weaker isolation or treat a failed query as an empty company.
        }, { isolationLevel: "repeatable read", withConsistentSnapshot: true });
      } catch {
        // Deliberately omit the driver cause: Drizzle embeds raw SQL/parameters.
        return unavailable();
      }
    },
  };
}

export const avowWorkspaceDashboardService = createAvowWorkspaceDashboardService();
// Prepend the error boundary: a .use() after publicProcedure cannot catch the
// namespace gate's admission SELECT errors. Concat retains that exact gate.
const dashboardBoundary = initTRPC.context<TrpcContext>().create({ transformer: superjson }).procedure
  .use(async ({ next }) => {
    const result = await next();
    if (!result.ok && !["UNAUTHORIZED", "FORBIDDEN", "BAD_REQUEST"].includes(result.error.code)) return unavailable();
    return result;
  });
// Inherits the exact avowWorkspace namespace gate and its private, no-store header.
// Reject arbitrary limits, filters, actor IDs and client scope markers.
export const avowWorkspaceDashboardProcedure = dashboardBoundary.concat(publicProcedure).input(z.void())
  .query(({ ctx }) => avowWorkspaceDashboardService.dashboard(ctx));

import { eq, desc, like, and, or, sql, inArray, isNull, gte, lte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  InsertUser,
  users,
  intakeRecords,
  callHistory,
  callerProfiles,
  handlers,
  qaScores,
  qaScorecards,
  preAuthorizations,
  callbackLogs,
  callScripts,
  InsertIntakeRecord,
  InsertCallHistory,
  InsertCallerProfile,
  InsertHandler,
  InsertQaScore,
  IntakeRecord,
} from "../drizzle/schema";
import {
  docgenDrafts,
  docgenFavorites,
  docgenRecentDocs,
  docgenSharedTemplates,
  claimCorrespondence,
  oemProcedureSources,
  carrierRebuttalAiReviews,
  insuranceDirectDvReviews,
  totalReconPaymentReceipts,
  mailItems,
  mailItemFiles,
} from "../drizzle/schema";
import { lossIntakeClaims } from "../drizzle/schema";
import { ENV } from "./_core/env";
import { createHash } from "node:crypto";
import { receiptNumber, totalReconReceiptSchema, type TotalReconReceiptFields } from "../shared/totalReconReceipt";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;

  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  const textFields = ["name", "email", "loginMethod"] as const;
  type TextField = (typeof textFields)[number];

  const assignNullable = (field: TextField) => {
    const value = user[field];
    if (value === undefined) return;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  };
  textFields.forEach(assignNullable);

  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }
  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();

  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function listAllUsers() {
  const db = await getDb();
  if (!db) return [];
  return db.select({
    id: users.id,
    openId: users.openId,
    name: users.name,
    email: users.email,
    role: users.role,
    loginMethod: users.loginMethod,
    handlerProfileId: users.handlerProfileId,
    createdAt: users.createdAt,
    lastSignedIn: users.lastSignedIn,
  }).from(users).orderBy(users.createdAt);
}

export async function updateUserRole(userId: number, role: "user" | "admin") {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // This helper is reached only through the trusted Claims administrator API.
  // An explicit Claims role grant also grants admission, never the inverse.
  const { avowWorkspaceMembers } = await import("../drizzle/avowWorkspaceSchema");
  const now = Date.now();
  await db.transaction(async tx => {
    await tx.update(users).set({ role }).where(eq(users.id, userId));
    await tx.insert(avowWorkspaceMembers).values({ userId, claimsAccess: true, role: "none", active: true, createdAt: now, updatedAt: now })
      .onDuplicateKeyUpdate({ set: { claimsAccess: true, updatedAt: now } });
  });
}

export async function linkUserToHandler(userId: number, handlerProfileId: number | null) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // Explicit linking is a trusted Claims management action. Automatic email
  // linking is separate and can never bootstrap Claims admission.
  const { avowWorkspaceMembers } = await import("../drizzle/avowWorkspaceSchema");
  const now = Date.now();
  await db.transaction(async tx => {
    await tx.update(users).set({ handlerProfileId }).where(eq(users.id, userId));
    if (handlerProfileId !== null) {
      await tx.insert(avowWorkspaceMembers).values({ userId, claimsAccess: true, role: "none", active: true, createdAt: now, updatedAt: now })
        .onDuplicateKeyUpdate({ set: { claimsAccess: true, updatedAt: now } });
    }
  });
}

export async function deleteUser(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(users).where(eq(users.id, userId));
}
/** Try to auto-link a user to their handler profile by email match */
export async function autoLinkHandlerProfile(userId: number, email: string | null | undefined) {
  if (!email) return;
  const db = await getDb();
  if (!db) return;
  const match = await db.select({ id: handlers.id }).from(handlers).where(eq(handlers.email, email)).limit(1);
  if (match.length > 0) {
    await db.update(users).set({ handlerProfileId: match[0].id }).where(and(eq(users.id, userId), sql`handlerProfileId IS NULL`));
  }
}

// ─── Pre-Authorizations ────────────────────────────────────────────────────

export async function listPreAuthorizations() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(preAuthorizations).orderBy(preAuthorizations.createdAt);
}

export async function addPreAuthorization(
  email: string,
  role: "admin" | "user",
  handlerProfileId: number | null,
  addedBy: string
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(preAuthorizations).values({
    email: email.toLowerCase().trim(),
    role,
    handlerProfileId: handlerProfileId ?? undefined,
    addedBy,
  });
}

export async function removePreAuthorization(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(preAuthorizations).where(eq(preAuthorizations.id, id));
}

/**
 * Called on every login: if a pre-authorization exists for this email,
 * apply the role (and optional handlerProfileId) and remove the pre-auth.
 */
export async function applyPreAuthorization(userId: number, email: string | null | undefined) {
  if (!email) return;
  const db = await getDb();
  if (!db) return;
  const preAuth = await db
    .select()
    .from(preAuthorizations)
    .where(eq(preAuthorizations.email, email.toLowerCase().trim()))
    .limit(1);
  if (preAuth.length === 0) return;
  const pa = preAuth[0];
  const updates: Record<string, unknown> = { role: pa.role };
  if (pa.name?.trim()) updates.name = pa.name.trim();
  if (pa.handlerProfileId) updates.handlerProfileId = pa.handlerProfileId;
  await db.update(users).set(updates).where(eq(users.id, userId));
  // Only the existing Claims administrator's preauthorization grants Claims
  // admission. AvowPrint invitations never create or consume these rows.
  const { grantClaimsAccess } = await import("./avowWorkspaceAccess");
  await grantClaimsAccess(userId);
  // Remove the pre-auth once applied so it doesn't re-apply on next login
  await db.delete(preAuthorizations).where(eq(preAuthorizations.id, pa.id));
}

//
// ─── Intake Records ─────────────────────────────────────────────────────────

/** Compute intake labels based on creation time and routing method.
 *  Business hours = Mon–Fri 9am–6pm Eastern (EDT = UTC-4 in summer).
 */
export function computeIntakeLabels(opts: {
  createdAt?: Date;
  routingMethod?: string | null;
}): string[] {
  const labels: string[] = [];
  const ts = opts.createdAt ?? new Date();
  // Convert UTC → Eastern (EDT = UTC-4). Using a fixed offset; adjust to -5 for EST if needed.
  const EDT_OFFSET_MS = -4 * 60 * 60 * 1000;
  const eastern = new Date(ts.getTime() + EDT_OFFSET_MS);
  const hour = eastern.getUTCHours(); // hour in Eastern time
  const dow = eastern.getUTCDay();    // 0=Sun, 6=Sat in Eastern time
  const isWeekend = dow === 0 || dow === 6;
  const isAfterHours = hour < 9 || hour >= 18 || isWeekend;
  if (isAfterHours) labels.push('after_hours');
  if (isWeekend) labels.push('weekend');
  if (opts.routingMethod === 'extension') labels.push('direct_voicemail');
  return labels;
}

export async function createIntakeRecord(data: InsertIntakeRecord): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // Auto-compute labels if not provided
  const labels = computeIntakeLabels({
    createdAt: data.createdAt instanceof Date ? data.createdAt : undefined,
    routingMethod: data.routingMethod,
  });
  const result = await db.insert(intakeRecords).values({
    ...data,
    labels: (data as any).labels ?? JSON.stringify(labels),
  });
  return (result[0] as any).insertId;
}

export async function getIntakeRecords(opts: {
  search?: string;
  status?: "open" | "closed" | "escalated";
  callerType?: string;
  handlerName?: string;
  priority?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
  sortBy?: "createdAt" | "handlerName" | "priority" | "status";
  sortDir?: "asc" | "desc";
  intakeSource?: "voicemail" | "extension_missed";
}) {
  const db = await getDb();
  if (!db) return { records: [], total: 0 };

  const conditions = [];
  if (opts.status) conditions.push(eq(intakeRecords.status, opts.status));
  if (opts.callerType && opts.callerType !== "all") {
    conditions.push(sql`${intakeRecords.callerType} = ${opts.callerType}`);
  }
  if (opts.handlerName) {
    conditions.push(like(intakeRecords.handlerName, `%${opts.handlerName}%`));
  }
  if (opts.priority) {
    conditions.push(eq(intakeRecords.priority, opts.priority as IntakeRecord["priority"]));
  }
  if (opts.dateFrom) {
    conditions.push(sql`${intakeRecords.createdAt} >= ${opts.dateFrom}`);
  }
  if (opts.dateTo) {
    // Include the full day: use < next day so 2026-04-29 includes all records up to 23:59:59
    conditions.push(sql`${intakeRecords.createdAt} < DATE_ADD(${opts.dateTo}, INTERVAL 1 DAY)`);
  }
  if (opts.intakeSource === "voicemail") {
    // Voicemail intakes: came in via ring group and left a voicemail
    conditions.push(eq(intakeRecords.source, "voicemail"));
  } else if (opts.intakeSource === "extension_missed") {
    // Extension missed: routed to an agent extension but not answered
    conditions.push(eq(intakeRecords.routingMethod, "extension"));
    conditions.push(sql`${intakeRecords.source} != 'voicemail'`);
  }
  if (opts.search) {
    conditions.push(
      or(
        like(intakeRecords.callerName, `%${opts.search}%`),
        like(intakeRecords.callerOrg, `%${opts.search}%`),
        like(intakeRecords.whipClaimNumber, `%${opts.search}%`),
        like(intakeRecords.callerPhone, `%${opts.search}%`),
        like(intakeRecords.handlerName, `%${opts.search}%`)
      )
    );
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const limit = opts.limit ?? 50;
  const offset = opts.offset ?? 0;

  // Build sort expression — whitelist column names to prevent SQL injection
  const allowedSortCols: Record<string, string> = {
    createdAt: "createdAt",
    handlerName: "handlerName",
    priority: "priority",
    status: "status",
  };
  const sortCol = allowedSortCols[opts.sortBy ?? "createdAt"] ?? "createdAt";
  const sortDir = opts.sortDir === "asc" ? "ASC" : "DESC";
  const orderExpr = sql.raw(`${sortCol} ${sortDir}`);

  const [records, countResult] = await Promise.all([
    db
      .select()
      .from(intakeRecords)
      .where(where)
      .orderBy(sql`${orderExpr}`)
      .limit(limit)
      .offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(intakeRecords).where(where),
  ]);

  const { collectLegacyClaimsDeskEvidence } = await import("./claimsDeskMetrics");
  const { intakeReportingIndex, intakeReportingFields } = await import("./intakeReporting");
  // Full canonical evidence prevents page/filter boundaries from changing SLA or
  // duplicate-intake decisions. Captured callbackDueBy remains untouched.
  const evidence = records.length ? await collectLegacyClaimsDeskEvidence() : null;
  const reporting = evidence ? intakeReportingIndex(evidence, new Date()) : new Map();
  return {
    records: records.map(record => ({ ...record, ...intakeReportingFields(reporting.get(record.id)) })),
    total: Number(countResult[0]?.count ?? 0),
  };
}

export async function getIntakeRecordById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(intakeRecords).where(eq(intakeRecords.id, id)).limit(1);
  return result[0];
}

export async function updateIntakeRecord(id: number, data: Partial<InsertIntakeRecord>): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(intakeRecords).set(data).where(eq(intakeRecords.id, id));
}

// ─── Intake Stats by Period (for dashboard month toggle) ──────────────────────
export async function getIntakeStatsByPeriod(yearMonth: string) {
  const { collectLegacyClaimsDeskEvidence, normalizeClaimsDeskEvidence, legacyPeriodWindow } = await import("./claimsDeskMetrics");
  const now = new Date();
  const window = legacyPeriodWindow(yearMonth, now);
  if (!window) return null;
  const evidence = await collectLegacyClaimsDeskEvidence();
  if (!evidence) return null;
  const rows = normalizeClaimsDeskEvidence(evidence, now).records.filter(r => r.hasIntake && (!window.start || r.receivedAt >= window.start) && r.receivedAt < window.end);
  return { total: rows.length, open: rows.filter(r => r.status === "open").length, closed: rows.filter(r => r.status === "closed").length, carrier: rows.filter(r => r.category === "carrier").length };
}

export async function getIntakeAnalytics() {
  const db = await getDb();
  if (!db) return null;

  const [byCallerType, byStatus, byDay, repeatCallers, byHandler, byPriority, byCallbackDisposition] = await Promise.all([
    db
      .select({ callerType: intakeRecords.callerType, count: sql<number>`count(*)` })
      .from(intakeRecords)
      .groupBy(intakeRecords.callerType),
    db
      .select({ status: intakeRecords.status, count: sql<number>`count(*)` })
      .from(intakeRecords)
      .groupBy(intakeRecords.status),
    db
      .select({ day: sql<string>`DATE_FORMAT(createdAt, '%Y-%m-%d')`, count: sql<number>`count(*)` })
      .from(intakeRecords)
      .where(sql`createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)`)
      .groupBy(sql`DATE_FORMAT(createdAt, '%Y-%m-%d')`)
      .orderBy(sql`DATE_FORMAT(createdAt, '%Y-%m-%d')`),
    db
      .select({
        callerPhone: intakeRecords.callerPhone,
        count: sql<number>`count(*)`,
        callerName: intakeRecords.callerName,
        callerOrg: intakeRecords.callerOrg,
        lastCall: sql<string>`MAX(createdAt)`,
      })
      .from(intakeRecords)
      .groupBy(intakeRecords.callerPhone, intakeRecords.callerName, intakeRecords.callerOrg)
      .having(sql`count(*) >= 2`)
      .orderBy(desc(sql`count(*)`))
      .limit(10),
    db
      .select({ handlerName: intakeRecords.handlerName, count: sql<number>`count(*)`, open: sql<number>`SUM(CASE WHEN status='open' THEN 1 ELSE 0 END)` })
      .from(intakeRecords)
      .groupBy(intakeRecords.handlerName)
      .orderBy(desc(sql`count(*)`)),
    db
      .select({ priority: intakeRecords.priority, count: sql<number>`count(*)` })
      .from(intakeRecords)
      .groupBy(intakeRecords.priority),
    db
      .select({ disposition: callbackLogs.disposition, count: sql<number>`count(*)` })
      .from(callbackLogs)
      .groupBy(callbackLogs.disposition)
      .orderBy(desc(sql`count(*)`)),
  ]);

  return { byCallerType, byStatus, byDay, repeatCallers, byHandler, byPriority, byCallbackDisposition };
}

// ─── Call History ──────────────────────────────────────────────────────────

export async function upsertCallHistory(data: InsertCallHistory): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const updateSet: Record<string, unknown> = {
    status: data.status,
    durationSeconds: data.durationSeconds,
    endedAt: data.endedAt,
  };
  // Only overwrite agentId/agentName if the new value is non-null — prevents cold-start
  // syncs (where _aircallUserIdToName is empty) from clobbering previously resolved names.
  if (data.agentId != null) updateSet.agentId = data.agentId;
  if (data.agentName != null) updateSet.agentName = data.agentName;
  if (data.recordingUrl != null) updateSet.recordingUrl = data.recordingUrl;
  if (data.voicemailUrl != null) updateSet.voicemailUrl = data.voicemailUrl;
  if (data.callSource != null) updateSet.callSource = data.callSource;
  await db.insert(callHistory).values(data).onDuplicateKeyUpdate({ set: updateSet as any });
}

export async function getCallHistory(opts: {
  status?: string;
  agentName?: string;
  claimsRosterOnly?: boolean;
  limit?: number;
  offset?: number;
  startDate?: Date;
  endDate?: Date;
}) {
  const db = await getDb();
  if (!db) return { calls: [], total: 0 };

  const conditions = [];
  if (opts.status) conditions.push(eq(callHistory.status, opts.status as any));
  if (opts.agentName) conditions.push(like(callHistory.agentName, `%${opts.agentName}%`));
  if (opts.claimsRosterOnly) {
    // This page is an operational Claims view. Keep unnamed queue calls visible,
    // but do not mix other departments into handler attribution or filters.
    conditions.push(or(
      isNull(callHistory.agentName),
      inArray(callHistory.agentName, [
        "Daryl Ochate", "MJ Badua", "Mary Joy Badua",
        "Tim Chan", "Daniel Giono",
        "Ana Padilla", "Bennet Carlos", "Carlito Legarde", "Carlito Legarde Jr",
        "Jovel Villa", "Annie Ortiz", "Natashia Edulan", "Lorraine Tria",
        "Giovanni Cabrera", "Geovanni Cabrera", "Jayla Bernard",
      ]),
    ));
  }
  if (opts.startDate) conditions.push(sql`${callHistory.startedAt} >= ${opts.startDate}`);
  if (opts.endDate) conditions.push(sql`${callHistory.startedAt} <= ${opts.endDate}`);

  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const limit = opts.limit ?? 50;
  const offset = opts.offset ?? 0;

  const [calls, countResult] = await Promise.all([
    db.select().from(callHistory).where(where).orderBy(desc(callHistory.startedAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(callHistory).where(where),
  ]);

  return { calls, total: Number(countResult[0]?.count ?? 0) };
}

export async function getExtensionCalls(opts: {
  view: "answered" | "pending_callback";
  handlerId?: number;
  limit?: number;
  offset?: number;
  dateFrom?: Date;
}) {
  const db = await getDb();
  if (!db) return { calls: [], total: 0 };

  // Include both ring_group and extension inbound calls
  // (In this Aircall setup all inbound claims calls come through ring_group)
  const sourceCondition = inArray(callHistory.callSource, ["ring_group", "extension"] as any[]);
  const directionCondition = eq(callHistory.direction, "inbound" as any);

  const statusCondition =
    opts.view === "answered"
      ? eq(callHistory.status, "answered" as any)
      : inArray(callHistory.status, ["missed", "voicemail"] as any[]);

  const conditions: any[] = [sourceCondition, directionCondition, statusCondition];

  if (opts.handlerId) {
    conditions.push(eq(callHistory.handlerId, opts.handlerId));
  }

  // Default to today if no dateFrom specified
  const since = opts.dateFrom ?? (() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  })();
  conditions.push(sql`${callHistory.startedAt} >= ${since}`);

  const where = and(...conditions);
  const limit = opts.limit ?? 50;
  const offset = opts.offset ?? 0;

  const [calls, countResult] = await Promise.all([
    db
      .select({
        id: callHistory.id,
        aircallCallId: callHistory.aircallCallId,
        callerPhone: callHistory.callerPhone,
        callerName: callHistory.callerName,
        callerType: callHistory.callerType,
        callerOrg: callHistory.callerOrg,
        agentId: callHistory.agentId,
        agentName: callHistory.agentName,
        handlerId: callHistory.handlerId,
        status: callHistory.status,
        durationSeconds: callHistory.durationSeconds,
        waitTimeSeconds: callHistory.waitTimeSeconds,
        callSource: callHistory.callSource,
        aircallNumberName: callHistory.aircallNumberName,
        startedAt: callHistory.startedAt,
        endedAt: callHistory.endedAt,
        callSummary: callHistory.callSummary,
        whipClaimNumber: callHistory.whipClaimNumber,
        hasIntakeRecord: callHistory.hasIntakeRecord,
        intakeRecordId: callHistory.intakeRecordId,
        classifiedByAI: callHistory.classifiedByAI,
      })
      .from(callHistory)
      .where(where)
      .orderBy(desc(callHistory.startedAt))
      .limit(limit)
      .offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(callHistory).where(where),
  ]);

  return { calls, total: Number(countResult[0]?.count ?? 0) };
}

export async function getCallHistoryAnalytics() {
  const db = await getDb();
  if (!db) return null;

  const [byStatus, byAgent, byDay, answerRateByDay] = await Promise.all([
    db
      .select({ status: callHistory.status, count: sql<number>`count(*)` })
      .from(callHistory)
      .where(sql`startedAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)`)
      .groupBy(callHistory.status),
    db
      .select({
        agentName: callHistory.agentName,
        answered: sql<number>`SUM(CASE WHEN status='answered' THEN 1 ELSE 0 END)`,
        missed: sql<number>`SUM(CASE WHEN status='missed' THEN 1 ELSE 0 END)`,
        voicemail: sql<number>`SUM(CASE WHEN status='voicemail' THEN 1 ELSE 0 END)`,
        avgDuration: sql<number>`AVG(durationSeconds)`,
        total: sql<number>`count(*)`,
      })
        .from(callHistory)
        .where(inArray(callHistory.agentName, CLAIMS_TEAM))
        .groupBy(callHistory.agentName)
        .orderBy(desc(sql`count(*)`)),
      db
        .select({
          day: sql<string>`DATE(startedAt)`,
        total: sql<number>`count(*)`,
        answered: sql<number>`SUM(CASE WHEN status='answered' THEN 1 ELSE 0 END)`,
        missed: sql<number>`SUM(CASE WHEN status='missed' THEN 1 ELSE 0 END)`,
        voicemail: sql<number>`SUM(CASE WHEN status='voicemail' THEN 1 ELSE 0 END)`,
      })
      .from(callHistory)
      .where(sql`startedAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)`)
      .groupBy(sql`DATE(startedAt)`)
      .orderBy(sql`DATE(startedAt)`),
    db
      .select({
        day: sql<string>`DATE(startedAt)`,
        answerRate: sql<number>`ROUND(SUM(CASE WHEN direction='inbound' AND status='answered' THEN 1 ELSE 0 END) * 100.0 / NULLIF(SUM(CASE WHEN direction='inbound' THEN 1 ELSE 0 END), 0), 1)`,
      })
      .from(callHistory)
      .where(sql`startedAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)`)
      .groupBy(sql`DATE(startedAt)`)
      .orderBy(sql`DATE(startedAt)`),
  ]);

  return { byStatus, byAgent, byDay, answerRateByDay };
}

// ─── QA Scores ─────────────────────────────────────────────────────────────

export async function saveQaScore(data: InsertQaScore): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(qaScores).values(data);
}

export async function getQaScores(opts: { agentName?: string; weekOf?: Date; limit?: number }) {
  const db = await getDb();
  if (!db) return [];

  const conditions = [];
  if (opts.agentName) conditions.push(like(qaScores.agentName, `%${opts.agentName}%`));
  if (opts.weekOf) conditions.push(sql`weekOf >= ${opts.weekOf}`);

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  return db
    .select()
    .from(qaScores)
    .where(where)
    .orderBy(desc(qaScores.weekOf))
    .limit(opts.limit ?? 100);
}

export async function getQaAgentSummary() {
  const db = await getDb();
  if (!db) return [];

  return db
    .select({
      agentName: qaScores.agentName,
      avgOverall: sql<number>`ROUND(AVG(overallScore), 1)`,
      avgGreeting: sql<number>`ROUND(AVG(greetingScore), 1)`,
      avgHold: sql<number>`ROUND(AVG(holdManagementScore), 1)`,
      avgResolution: sql<number>`ROUND(AVG(resolutionScore), 1)`,
      avgEmpathy: sql<number>`ROUND(AVG(empathyScore), 1)`,
      avgCallControl: sql<number>`ROUND(AVG(callControlScore), 1)`,
      callsScored: sql<number>`count(*)`,
    })
    .from(qaScores)
    .groupBy(qaScores.agentName)
    .orderBy(desc(sql`AVG(overallScore)`));
}

/// ─── Handlers ──────────────────────────────────────────────────────────────

/**
 * Resolve a partial handler name (e.g. "Jayla") to the full name ("Jayla Bernard").
 * Returns the original input if no match is found.
 */
export async function resolveHandlerName(name: string | null | undefined): Promise<string | undefined> {
  if (!name) return undefined;
  const trimmed = name.trim();
  if (!trimmed) return undefined;
  const db = await getDb();
  if (!db) return trimmed;
  // Exact match first (active handlers only)
  const exact = await db.select({ name: handlers.name }).from(handlers)
    .where(and(eq(handlers.name, trimmed), eq(handlers.active, true))).limit(1);
  if (exact.length > 0) return exact[0].name;
  // First-name-only match (e.g. "Jayla" → "Jayla Bernard")
  const partial = await db.select({ name: handlers.name }).from(handlers)
    .where(and(like(handlers.name, `${trimmed} %`), eq(handlers.active, true))).limit(1);
  if (partial.length > 0) return partial[0].name;
  // Last-name-only match (e.g. "Bernard" → "Jayla Bernard")
  const lastNameMatch = await db.select({ name: handlers.name }).from(handlers)
    .where(and(like(handlers.name, `% ${trimmed}`), eq(handlers.active, true))).limit(1);
  if (lastNameMatch.length > 0) return lastNameMatch[0].name;
  return trimmed;
}

export async function getHandlers() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(handlers).where(eq(handlers.active, true)).orderBy(handlers.name);
}

export async function getHandlerById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(handlers).where(eq(handlers.id, id)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function upsertHandler(data: InsertHandler): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(handlers).values(data).onDuplicateKeyUpdate({ set: { name: data.name, email: data.email } });
}

// ─── Caller Profiles ───────────────────────────────────────────────────────

export async function getCallerProfile(phone: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(callerProfiles).where(eq(callerProfiles.phone, phone)).limit(1);
  return result[0];
}

export async function getRepeatCallers() {
  const db = await getDb();
  if (!db) return [];
  // Join with intake_records to get org/claim info for known callers
  const profiles = await db
    .select()
    .from(callerProfiles)
    .where(sql`totalCalls > 1`)
    .orderBy(desc(callerProfiles.totalCalls))
    .limit(50);

  // For each profile, get the most recent intake record
  const enriched = await Promise.all(
    profiles.map(async (p) => {
      const intake = await db
        .select({
          callerName: intakeRecords.callerName,
          callerOrg: intakeRecords.callerOrg,
          callerType: intakeRecords.callerType,
          whipClaimNumber: intakeRecords.whipClaimNumber,
          snapsheetClaimUrl: intakeRecords.snapsheetClaimUrl,
          message: intakeRecords.message,
          status: intakeRecords.status,
        })
        .from(intakeRecords)
        .where(eq(intakeRecords.callerPhone, p.phone))
        .orderBy(desc(intakeRecords.createdAt))
        .limit(1);
      return { ...p, intake: intake[0] ?? null };
    })
  );
  return enriched;
}

// ─── Claims team agent names (active only) ───────────────────────────────────
export const CLAIMS_TEAM = [
  'Ana Padilla', 'Annie Ortiz', 'Bennet Carlos', 'Carlito Legarde Jr',
  'Catherine Cestina', 'Daniel Giono', 'Daryl Ochate', 'Demily Flores',
  'Jayla Bernard', 'Jovel Villa', 'Lorraine Tria',
  'Madeline Green', 'Mary Joy Badua', 'Natashia Edulan',
  'Monique Scott', 'Tanasia Hall',
];

// ─── Full Call Analytics (claims team only) ──────────────────────────────────
export async function getFullCallAnalytics() {
  const db = await getDb();
  if (!db) return null;

  const [totals, byAgent, byDay, byDirection, topRepeatCallers, callbackPatterns, avgDurations, byCallerType, byMonth] =
    await Promise.all([
      db
        .select({ status: callHistory.status, count: sql<number>`count(*)` })
        .from(callHistory)
        .groupBy(callHistory.status),

      db
        .select({
          agentName: callHistory.agentName,
          answered: sql<number>`SUM(CASE WHEN status='answered' THEN 1 ELSE 0 END)`,
          missed: sql<number>`SUM(CASE WHEN status='missed' THEN 1 ELSE 0 END)`,
          voicemail: sql<number>`SUM(CASE WHEN status='voicemail' THEN 1 ELSE 0 END)`,
          avgDurationSeconds: sql<number>`ROUND(AVG(CASE WHEN status='answered' THEN durationSeconds END), 0)`,
          total: sql<number>`count(*)`,
        })
        .from(callHistory)
        .where(sql`agentName IS NOT NULL`)
        .groupBy(callHistory.agentName)
        .orderBy(desc(sql`count(*)`)),

      db
        .select({
          day: sql<string>`DATE(startedAt)`,
          total: sql<number>`count(*)`,
          answered: sql<number>`SUM(CASE WHEN status='answered' THEN 1 ELSE 0 END)`,
          missed: sql<number>`SUM(CASE WHEN status='missed' THEN 1 ELSE 0 END)`,
          voicemail: sql<number>`SUM(CASE WHEN status='voicemail' THEN 1 ELSE 0 END)`,
        })
        .from(callHistory)
        .groupBy(sql`DATE(startedAt)`)
        .orderBy(sql`DATE(startedAt)`),

      db
        .select({ direction: callHistory.direction, count: sql<number>`count(*)` })
        .from(callHistory)
        .groupBy(callHistory.direction),

      db
        .select({
          phone: callerProfiles.phone,
          name: callerProfiles.name,
          callerType: callerProfiles.callerType,
          totalCalls: callerProfiles.totalCalls,
          lastCallAt: callerProfiles.lastCallAt,
        })
        .from(callerProfiles)
        .where(sql`totalCalls >= 3`)
        .orderBy(desc(callerProfiles.totalCalls))
        .limit(25),

      db
        .select({
          callerPhone: callHistory.callerPhone,
          totalCalls: sql<number>`count(*)`,
          missedCalls: sql<number>`SUM(CASE WHEN status='missed' THEN 1 ELSE 0 END)`,
          answeredCalls: sql<number>`SUM(CASE WHEN status='answered' THEN 1 ELSE 0 END)`,
          voicemailCalls: sql<number>`SUM(CASE WHEN status='voicemail' THEN 1 ELSE 0 END)`,
          lastCallAt: sql<string>`MAX(startedAt)`,
        })
        .from(callHistory)
        .where(sql`callerPhone IS NOT NULL`)
        .groupBy(callHistory.callerPhone)
        .having(sql`count(*) >= 3`)
        .orderBy(desc(sql`count(*)`))
        .limit(20),

      db
        .select({
          status: callHistory.status,
          avgDuration: sql<number>`ROUND(AVG(durationSeconds), 0)`,
          maxDuration: sql<number>`MAX(durationSeconds)`,
        })
        .from(callHistory)
        .groupBy(callHistory.status),

      // Caller type breakdown
      db
        .select({
          callerType: callHistory.callerType,
          total: sql<number>`count(*)`,
          answered: sql<number>`SUM(CASE WHEN status='answered' THEN 1 ELSE 0 END)`,
          missed: sql<number>`SUM(CASE WHEN status='missed' THEN 1 ELSE 0 END)`,
          voicemail: sql<number>`SUM(CASE WHEN status='voicemail' THEN 1 ELSE 0 END)`,
        })
        .from(callHistory)
        .groupBy(callHistory.callerType)
        .orderBy(desc(sql`count(*)`)),

      // Month-over-month (by week for April data)
      db
        .select({
          week: sql<string>`DATE_FORMAT(startedAt, '%Y-%m-%d')`,
          total: sql<number>`count(*)`,
          answered: sql<number>`SUM(CASE WHEN status='answered' THEN 1 ELSE 0 END)`,
          missed: sql<number>`SUM(CASE WHEN status='missed' THEN 1 ELSE 0 END)`,
          voicemail: sql<number>`SUM(CASE WHEN status='voicemail' THEN 1 ELSE 0 END)`,
          repeatCallers: sql<number>`SUM(CASE WHEN callerPhone IN (SELECT callerPhone FROM call_history GROUP BY callerPhone HAVING count(*) > 1) THEN 1 ELSE 0 END)`,
        })
        .from(callHistory)
        .groupBy(sql`DATE_FORMAT(startedAt, '%Y-%m-%d')`)
        .orderBy(sql`DATE_FORMAT(startedAt, '%Y-%m-%d')`),
    ]);

  return { totals, byAgent, byDay, byDirection, topRepeatCallers, callbackPatterns, avgDurations, byCallerType, byMonth };
}

// Get full call history for a specific phone number
export async function getCallerHistory(phone: string) {
  const db = await getDb();
  if (!db) return { calls: [], profile: null, intakeRecords: [] };

  const [calls, profileResult, intakes] = await Promise.all([
    db
      .select()
      .from(callHistory)
      .where(eq(callHistory.callerPhone, phone))
      .orderBy(desc(callHistory.startedAt))
      .limit(100),
    db.select().from(callerProfiles).where(eq(callerProfiles.phone, phone)).limit(1),
    db
      .select()
      .from(intakeRecords)
      .where(eq(intakeRecords.callerPhone, phone))
      .orderBy(desc(intakeRecords.createdAt))
      .limit(20),
  ]);

  return { calls, profile: profileResult[0] ?? null, intakeRecords: intakes };
}

// Mark an intake record as called back (close it with a note + timestamp)
export async function markCalledBack(id: number, handlerName?: string): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const now = new Date();
  const note = `[Called back by ${handlerName ?? "handler"} on ${now.toLocaleString()}]`;
  await db
    .update(intakeRecords)
    .set({
      status: "closed",
      callbackAt: now,
      callbackHandlerName: handlerName ?? null,
      notes: sql`CONCAT(COALESCE(notes, ''), '\n', ${note})`,
      updatedAt: now,
    })
    .where(eq(intakeRecords.id, id));
}

// ── QA Scorecards ──────────────────────────────────────────────────────────────

/** Fetch all scorecards for a specific handler, newest first */
export async function getHandlerScorecards(handlerId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(qaScorecards)
    .where(eq(qaScorecards.handlerId, handlerId))
    .orderBy(desc(qaScorecards.weekOf));
}

/** Fetch all scorecards for all handlers (for the Weekly QA review page) */
export async function getAllScorecards() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(qaScorecards)
    .orderBy(desc(qaScorecards.weekOf), qaScorecards.handlerName);
}

/** Save (upsert) a QA scorecard for a handler for a given week */
export async function saveHandlerScorecard(data: {
  handlerId: number;
  handlerName: string;
  weekOf: string;
  greetingScore?: number | null;
  holdManagementScore?: number | null;
  resolutionScore?: number | null;
  empathyScore?: number | null;
  callControlScore?: number | null;
  overallScore?: number | null;
  strengths?: string | null;
  improvements?: string | null;
  managerComments?: string | null;
  submittedBy?: string | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const existing = await db
    .select({ id: qaScorecards.id })
    .from(qaScorecards)
    .where(sql`handlerId = ${data.handlerId} AND weekOf = ${data.weekOf}`)
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(qaScorecards)
      .set({
        greetingScore: data.greetingScore,
        holdManagementScore: data.holdManagementScore,
        resolutionScore: data.resolutionScore,
        empathyScore: data.empathyScore,
        callControlScore: data.callControlScore,
        overallScore: data.overallScore,
        strengths: data.strengths,
        improvements: data.improvements,
        managerComments: data.managerComments,
        submittedBy: data.submittedBy,
        updatedAt: new Date(),
      })
      .where(eq(qaScorecards.id, existing[0].id));
    return existing[0].id;
  } else {
    const result = await db.insert(qaScorecards).values({
      handlerId: data.handlerId,
      handlerName: data.handlerName,
      weekOf: data.weekOf,
      greetingScore: data.greetingScore,
      holdManagementScore: data.holdManagementScore,
      resolutionScore: data.resolutionScore,
      empathyScore: data.empathyScore,
      callControlScore: data.callControlScore,
      overallScore: data.overallScore,
      strengths: data.strengths,
      improvements: data.improvements,
      managerComments: data.managerComments,
      submittedBy: data.submittedBy,
    });
    return (result as any).insertId as number;
  }
}

// ─── Handler personal call metrics ───────────────────────────────────────────
export async function getHandlerCallMetrics(handlerName: string) {
  const db = await getDb();
  if (!db) return null;

   const client = (db as any).$client.promise();
  const { canonicalClaimsDeskName } = await import("./claimsDeskMetrics");
  const confirmedAliases = canonicalClaimsDeskName(handlerName) === "Giovanni Cabrera" ? ["Geovanni Cabrera", "Giovanni Cabrera"] : [handlerName];
  const aliasPlaceholders = confirmedAliases.map(() => "?").join(",");
  const [statsRows] = await client.query(
    `SELECT
       COUNT(*) as total,
       SUM(CASE WHEN direction='inbound' AND status='answered' THEN 1 ELSE 0 END) as answered,
       SUM(CASE WHEN status='missed'   THEN 1 ELSE 0 END) as missed,
       SUM(CASE WHEN direction='inbound'  THEN 1 ELSE 0 END) as inbound,
       SUM(CASE WHEN direction='outbound' THEN 1 ELSE 0 END) as outbound,
       ROUND(AVG(durationSeconds)/60,1) as avgDurationMin,
       ROUND(SUM(durationSeconds)/3600,1) as totalHours
     FROM call_history
     WHERE agentName IN (${aliasPlaceholders})`,
    confirmedAliases
  );
  const stats = statsRows[0] ?? {};

  const [byDayRows] = await client.query(
    `SELECT
       DATE(startedAt) as day,
       COUNT(*) as total,
       SUM(CASE WHEN direction='inbound' AND status='answered' THEN 1 ELSE 0 END) as answered
     FROM call_history
     WHERE agentName IN (${aliasPlaceholders}) AND startedAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)
     GROUP BY DATE(startedAt)
     ORDER BY day ASC`,
    confirmedAliases
  );

  const [openRecords] = await client.query(
    `SELECT id, callerName, callerOrg, whipClaimNumber, priority, createdAt, callbackDueBy, callbackAt, status
     FROM intake_records
     WHERE handlerName IN (${aliasPlaceholders}) AND status IN ('open','escalated')
     ORDER BY FIELD(priority,'high','medium','low'), createdAt ASC
     LIMIT 20`,
    confirmedAliases
  );

  const [qaRows] = await client.query(
    `SELECT * FROM qa_scorecards WHERE handlerName IN (${aliasPlaceholders}) ORDER BY weekOf DESC LIMIT 1`,
    confirmedAliases
  );

  const total = Number(stats.total ?? 0);
  const answered = Number(stats.answered ?? 0);

  return {
    stats: {
      total,
      answered,
      missed: Number(stats.missed ?? 0),
      inbound: Number(stats.inbound ?? 0),
      outbound: Number(stats.outbound ?? 0),
      avgDurationMin: Number(stats.avgDurationMin ?? 0),
      totalHours: Number(stats.totalHours ?? 0),
      answerRate: null as number | null,
      answerRateAvailable: false,
      answerRateValue: null,
      answerRateReason: "Actual handler ringing-attempt/queue denominator is not stored; answering-agent history cannot supply it.",
    },
    byDay: byDayRows as { day: string; total: number; answered: number }[],
    openRecords: openRecords as {
      id: number; callerName: string; callerOrg: string; whipClaimNumber: string;
      priority: string; createdAt: Date; callbackDueBy: Date | null; callbackAt: Date | null; status: string;
    }[],
    latestScorecard: qaRows[0] ?? null,
  };
}

// ─── Callback Logs ─────────────────────────────────────────────────────────

export async function logCallback(data: {
  intakeId: number;
  handlerName?: string;
  disposition: "reached" | "no_answer" | "left_voicemail" | "wrong_number" | "busy" | "emailed" | "sent_sms";
  notes?: string;
  outcome?: "resolved" | "escalated" | "follow_up" | "closed";
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(callbackLogs).values({
    intakeId: data.intakeId,
    handlerName: data.handlerName,
    disposition: data.disposition,
    notes: data.notes,
    outcome: data.outcome ?? "follow_up",
  });
  return (result[0] as any).insertId as number;
}

export async function getCallbackLogs(intakeId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(callbackLogs)
    .where(eq(callbackLogs.intakeId, intakeId))
    .orderBy(desc(callbackLogs.calledAt));
}

// ─── Call Scripts ─────────────────────────────────────────────────────────

export async function getCallScripts() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(callScripts).orderBy(callScripts.callerType);
}

export async function updateCallScript(
  callerType: string,
  script: string,
  updatedBy?: string,
  label?: string
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .insert(callScripts)
    .values({ callerType, script, label: label ?? callerType, updatedBy })
    .onDuplicateKeyUpdate({
      set: {
        script,
        updatedBy: updatedBy ?? null,
        ...(label ? { label } : {}),
      },
    });
}

// ─── Callback SLA ──────────────────────────────────────────────────────────

/**
 * Add N business hours to a date.
 * Business hours = Mon–Fri, 8am–6pm (10 hrs/day).
 * If the start time is outside business hours, it snaps to the next open window.
 */
export function addBusinessHours(start: Date, hours: number): Date {
  const BIZ_START = 8;  // 8am
  const BIZ_END   = 18; // 6pm
  const BIZ_HRS   = BIZ_END - BIZ_START; // 10 hrs/day

  let d = new Date(start.getTime());

  // Snap to start of next business window if outside hours
  const snapToNextBizOpen = (dt: Date) => {
    const day = dt.getDay(); // 0=Sun, 6=Sat
    const h = dt.getHours() + dt.getMinutes() / 60;
    if (day === 0) { dt.setDate(dt.getDate() + 1); dt.setHours(BIZ_START, 0, 0, 0); return; }
    if (day === 6) { dt.setDate(dt.getDate() + 2); dt.setHours(BIZ_START, 0, 0, 0); return; }
    if (h < BIZ_START) { dt.setHours(BIZ_START, 0, 0, 0); return; }
    if (h >= BIZ_END)  { dt.setDate(dt.getDate() + (day === 5 ? 3 : 1)); dt.setHours(BIZ_START, 0, 0, 0); }
  };

  snapToNextBizOpen(d);

  let remaining = hours;
  while (remaining > 0) {
    const h = d.getHours() + d.getMinutes() / 60;
    const hoursLeftToday = BIZ_END - h;
    if (remaining <= hoursLeftToday) {
      d.setTime(d.getTime() + remaining * 3600_000);
      remaining = 0;
    } else {
      remaining -= hoursLeftToday;
      // Move to next business day open
      const day = d.getDay();
      d.setDate(d.getDate() + (day === 5 ? 3 : 1));
      d.setHours(BIZ_START, 0, 0, 0);
    }
  }
  return d;
}

/**
 * Returns callback SLA metrics for a handler (or all handlers if handlerName is omitted).
 * Uses the same actual receipt/phone-callback collection and predicates as Claims Desk.
 * Closed-without-callback is explicitly excluded, never scored as a success.
 */
export async function getCallbackSLAMetrics(handlerName?: string) {
  const { collectLegacyClaimsDeskEvidence, deriveLegacyCallbackSla } = await import("./claimsDeskMetrics");
  const evidence = await collectLegacyClaimsDeskEvidence(handlerName);
  if (!evidence) return { total: 0, onTime: 0, overdue: 0, pending: 0, complianceRate: 0, late: 0, denominator: 0, available: false, excludedClosedWithoutCallback: 0 };
  const { overdueRows, ...stats } = deriveLegacyCallbackSla(evidence, new Date());
  return stats;
}

/**
 * Returns completed callback counts for a handler (or all handlers) broken down
 * by time period and disposition.  A "completed" callback is any intake_record
 * where callbackAt IS NOT NULL (i.e. the handler logged a callback attempt).
 */
export async function getCallbackCompletionStats(handlerName?: string) {
  const db = await getDb();
  if (!db) return { today: 0, thisWeek: 0, thisMonth: 0, allTime: 0, byDisposition: {} as Record<string, number>, byHandler: [] as { handlerName: string; completed: number; reached: number; today: number }[] };

  const handlerCondition = handlerName
    ? sql`callbackHandlerName LIKE ${`%${handlerName}%`}`
    : sql`1=1`;

  // Aggregate counts from intake_records where callbackAt is set
  const rows = await db.execute<{
    today: number;
    thisWeek: number;
    thisMonth: number;
    allTime: number;
  }>(sql`
    SELECT
      SUM(CASE WHEN DATE(callbackAt) = CURDATE() THEN 1 ELSE 0 END) AS today,
      SUM(CASE WHEN callbackAt >= DATE_SUB(NOW(), INTERVAL 7 DAY) THEN 1 ELSE 0 END) AS thisWeek,
      SUM(CASE WHEN callbackAt >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN 1 ELSE 0 END) AS thisMonth,
      COUNT(*) AS allTime
    FROM intake_records
    WHERE callbackAt IS NOT NULL
      AND ${handlerCondition}
  `);

  const r = ((rows as any[][])[0] ?? [])[0] ?? {};
  const today = Number(r.today ?? 0);
  const thisWeek = Number(r.thisWeek ?? 0);
  const thisMonth = Number(r.thisMonth ?? 0);
  const allTime = Number(r.allTime ?? 0);

  // Disposition breakdown from callback_logs (more granular — one row per attempt)
  const dispositionRows = await db.execute<{ disposition: string; count: number }>(sql`
    SELECT disposition, COUNT(*) AS count
    FROM callback_logs
    WHERE 1=1
    ${handlerName ? sql`AND handlerName LIKE ${`%${handlerName}%`}` : sql``}
    GROUP BY disposition
  `);
  const byDisposition: Record<string, number> = {};
  for (const row of ((dispositionRows as any[][])[0] ?? [])) {
    byDisposition[row.disposition] = Number(row.count ?? 0);
  }

  // Per-handler leaderboard (only when no specific handler is requested)
  let byHandler: { handlerName: string; completed: number; reached: number; today: number }[] = [];
  if (!handlerName) {
    const leaderRows = await db.execute<{
      handlerName: string;
      completed: number;
      reached: number;
      today: number;
    }>(sql`
      SELECT
        callbackHandlerName AS handlerName,
        COUNT(*) AS completed,
        SUM(CASE WHEN status = 'closed' THEN 1 ELSE 0 END) AS reached,
        SUM(CASE WHEN DATE(callbackAt) = CURDATE() THEN 1 ELSE 0 END) AS today
      FROM intake_records
      WHERE callbackAt IS NOT NULL
        AND callbackHandlerName IS NOT NULL
        AND callbackAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)
      GROUP BY callbackHandlerName
      ORDER BY completed DESC
    `);
    byHandler = ((leaderRows as any[][])[0] ?? []).map((row: any) => ({
      handlerName: row.handlerName,
      completed: Number(row.completed ?? 0),
      reached: Number(row.reached ?? 0),
      today: Number(row.today ?? 0),
    }));
  }

  return { today, thisWeek, thisMonth, allTime, byDisposition, byHandler };
}

/**
 * Returns all callback_logs joined with intake_records for a global callback log view.
 * Supports optional filtering by handlerName, disposition, and date range.
 */
export async function getCallbackLogAll(opts?: {
  handlerName?: string;
  disposition?: string;
  limit?: number;
  offset?: number;
}) {
  const db = await getDb();
  if (!db) return { rows: [], total: 0 };

  const limit = opts?.limit ?? 50;
  const offset = opts?.offset ?? 0;

  const conditions: ReturnType<typeof sql>[] = [sql`1=1`];
  if (opts?.handlerName) conditions.push(sql`cl.handlerName LIKE ${`%${opts.handlerName}%`}`);
  if (opts?.disposition) conditions.push(sql`cl.disposition = ${opts.disposition}`);

  const where = conditions.reduce((acc, c) => sql`${acc} AND ${c}`);

  type HistoryRow = {
    id: number;
    intakeId: number;
    handlerName: string | null;
    calledAt: Date | null;
    disposition: string;
    outcome: string | null;
    notes: string | null;
    callerName: string | null;
    callerPhone: string | null;
    callerOrg: string | null;
    callerType: string | null;
    status: string;
    intakeCreatedAt: Date | null;
  };
  const rows = await db.execute<HistoryRow>(sql`
    SELECT
      cl.id,
      cl.intakeId,
      cl.handlerName,
      cl.calledAt,
      cl.disposition,
      cl.outcome,
      cl.notes,
      ir.callerName,
      ir.callerPhone,
      ir.callerOrg,
      ir.callerType,
      ir.status,
      ir.createdAt AS intakeCreatedAt
    FROM callback_logs cl
    JOIN intake_records ir ON ir.id = cl.intakeId
    WHERE ${where}
    ORDER BY cl.calledAt DESC
    LIMIT ${limit} OFFSET ${offset}
  `);

  const countRows = await db.execute<{ total: number }>(sql`
    SELECT COUNT(*) AS total
    FROM callback_logs cl
    JOIN intake_records ir ON ir.id = cl.intakeId
    WHERE ${where}
  `);

  const total = Number(((countRows as any[][])[0] ?? [])[0]?.total ?? 0);
  const { collectLegacyClaimsDeskEvidence } = await import("./claimsDeskMetrics");
  const { callbackHistoryReporting } = await import("./intakeReporting");
  const historyRows = ((rows as unknown as HistoryRow[][])[0] ?? []);
  // Handler/disposition/page filters must not hide an earlier telephone attempt.
  // Retain all history entries; enrichment neither updates nor removes anything.
  const evidence = historyRows.length ? await collectLegacyClaimsDeskEvidence() : null;
  return {
    rows: callbackHistoryReporting(historyRows, evidence ?? { handlers: [], calls: [], intakes: [], callbacks: [] }, new Date()),
    total,
  };
}

export async function getCallbackSpeedMetrics(handlerName?: string) {
  const { collectLegacyClaimsDeskEvidence, normalizeClaimsDeskEvidence, metricPercent, canonicalClaimsDeskName } = await import("./claimsDeskMetrics");
  const evidence = await collectLegacyClaimsDeskEvidence(handlerName);
  if (!evidence) return { avgMinutes: null, slaPercent: null, totalCbs: 0, byHandler: [] as { handlerName: string; avgMinutes: number | null; totalCbs: number; slaPercent: number | null }[] };
  const rows = normalizeClaimsDeskEvidence(evidence, new Date()).records.filter(r => r.callbackRequired && r.callbackAt && (r.slaState === "on_time" || r.slaState === "late"));
  const summarize = (subset: typeof rows) => ({ avgMinutes: subset.length ? Math.round(subset.reduce((sum, r) => sum + (r.waitingBusinessMinutes ?? 0), 0) / subset.length) : null, slaPercent: metricPercent(subset.filter(r => r.slaState === "on_time").length, subset.length), totalCbs: subset.length });
  const names = Array.from(new Set(rows.map(r => canonicalClaimsDeskName(r.handlerName)).filter(Boolean)));
  return { ...summarize(rows), byHandler: handlerName ? [] : names.map(name => ({ handlerName: name, ...summarize(rows.filter(r => canonicalClaimsDeskName(r.handlerName) === name)) })).sort((a, b) => (a.avgMinutes ?? 0) - (b.avgMinutes ?? 0)) };
}

// ─── Dashboard: Overdue Callback Details ──────────────────────────────────────
export async function getOverdueCallbackDetails() {
  const { collectLegacyClaimsDeskEvidence, deriveLegacyCallbackSla } = await import("./claimsDeskMetrics");
  const evidence = await collectLegacyClaimsDeskEvidence();
  if (!evidence) return [];
  const priorityById = new Map(evidence.intakes.map(i => [i.id, i.priority]));
  // No LIMIT 20: callers historically used .length as the overdue count.
  return deriveLegacyCallbackSla(evidence, new Date()).overdueRows.map(r => ({ id: r.intakeId!, callerName: r.callerName, callerOrg: r.callerOrg, callerPhone: r.callerPhone, handlerName: r.handlerName, callbackDueBy: r.callbackDueAt?.toISOString() ?? null, priority: priorityById.get(r.intakeId!) ?? null, createdAt: r.receivedAt.toISOString() }));
}

// ─── Dashboard: 7-Day Intake Trend by Caller Type ─────────────────────────────
export async function get7DayIntakeTrend() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.execute<{ day: string; callerType: string | null; count: number }>(sql`
    SELECT DATE_FORMAT(createdAt, '%Y-%m-%d') AS day, callerType, COUNT(*) AS count
    FROM intake_records
    WHERE createdAt >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
    GROUP BY DATE_FORMAT(createdAt, '%Y-%m-%d'), callerType
    ORDER BY day ASC, count DESC
  `);
  // Drizzle execute() returns [[rows], [fieldPackets]] — use [0] to get just the rows
  const rowsArr = (rows as any[][])[0] ?? [];
  return rowsArr.map((r: any) => ({
    day: String(r.day ?? '').slice(0, 10),
    callerType: (r.callerType ?? 'unknown') as string,
    count: Number(r.count),
  }));
}

// ─── Dashboard: Call Analytics by Month ───────────────────────────────────────
export async function getCallAnalyticsByMonth(yearMonth: string) {
  const { collectLegacyClaimsDeskEvidence, deriveLegacyCallAnalytics } = await import("./claimsDeskMetrics");
  const evidence = await collectLegacyClaimsDeskEvidence();
  return evidence ? deriveLegacyCallAnalytics(evidence, yearMonth, new Date()) : null;
}

// ─── Handler Weekly Stats (for QA page) ──────────────────────────────────────
export type HandlerWeeklyStats = {
  handlerName: string; totalCalls: number; answeredCalls: number; answerRate: number | null;
  answerRateAvailable: boolean; answerRateReason: string;
  callsByCallerType: Record<string, number>; overdueCallbacks: number;
  callbackRate: number; avgCallDurationMin: number;
};

export async function getHandlerWeeklyStats(weekStart: string): Promise<HandlerWeeklyStats[]> {
  const { collectLegacyClaimsDeskEvidence, normalizeClaimsDeskEvidence, easternDate, shiftDay, metricPercent } = await import("./claimsDeskMetrics");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return [];
  const evidence = await collectLegacyClaimsDeskEvidence();
  if (!evidence) return [];
  const now = new Date();
  const normalized = normalizeClaimsDeskEvidence(evidence, now);
  const start = easternDate(weekStart); const end = easternDate(shiftDay(weekStart, 7));
  const callsById = new Map(evidence.calls.map(c => [c.id, c]));
  return normalized.groups.map(h => {
    const rows = normalized.records.filter(r => r.receivedAt >= start && r.receivedAt < end);
    const calls = rows.filter(r => r.hasCall && r.callHandlerId === h.id);
    const intakes = rows.filter(r => r.hasIntake && r.intakeHandlerId === h.id);
    const voicemail = intakes.filter(r => r.intakeVoicemail);
    const callsByCallerType: Record<string, number> = {};
    for (const r of intakes) callsByCallerType[r.category] = (callsByCallerType[r.category] ?? 0) + 1;
    return { handlerName: h.name, totalCalls: calls.length,
      answeredCalls: calls.filter(r => r.direction === "inbound" && r.callStatus === "answered").length,
      answerRate: null, answerRateAvailable: false, answerRateReason: "No actual handler ring/queue denominator is stored.",
      callsByCallerType,
      overdueCallbacks: normalized.records.filter(r => r.intakeHandlerId === h.id && r.slaState === "overdue" && r.receivedAt <= now).length,
      callbackRate: metricPercent(voicemail.filter(r => r.callbackAt).length, voicemail.length) ?? 0,
      avgCallDurationMin: calls.length ? Math.round(calls.reduce((sum, r) => sum + (callsById.get(r.callHistoryId!)?.durationSeconds ?? 0), 0) / calls.length / 6) / 10 : 0 };
  }).filter(h => h.totalCalls > 0 || Object.keys(h.callsByCallerType).length > 0 || h.overdueCallbacks > 0);
}

// Read-only QA preparation: keep the legacy sampling bounds and reuse only the
// exact configured canonical aliases; do not infer near-name handler matches.
export async function groupWeeklyQATranscripts(rows: {
  handlerName: string | null; callerType: string | null; transcription: string | null;
}[]): Promise<Record<string, string[]>> {
  const { canonicalClaimsDeskName } = await import("./claimsDeskMetrics");
  const transcriptsByHandler: Record<string, string[]> = {};
  for (const row of rows) {
    const hn = canonicalClaimsDeskName(row.handlerName);
    if (!transcriptsByHandler[hn]) transcriptsByHandler[hn] = [];
    if (transcriptsByHandler[hn].length < 5) { // max 5 transcripts per handler
      transcriptsByHandler[hn].push(
        `[${row.callerType ?? "unknown"} caller] ${(row.transcription ?? "").slice(0, 400)}`
      );
    }
  }
  return transcriptsByHandler;
}

export function buildWeeklyQAReviewPrompt(weekStart: string, handler: HandlerWeeklyStats, transcripts: string[]) {
  const callerTypeSummary = Object.entries(handler.callsByCallerType)
    .map(([type, count]) => `${count} ${type}`)
    .join(", ") || "no intake records this week";
  const answerRate = handler.answerRateAvailable && handler.answerRate != null
    ? `${handler.answerRate}%`
    : `Unavailable — ${handler.answerRateReason}`;

  return `You are a call center QA manager reviewing a claims handler's performance for the week of ${weekStart}.

Handler: ${handler.handlerName}
Total calls: ${handler.totalCalls} (${handler.answeredCalls} answered, ${answerRate} answer rate)
Avg call duration: ${handler.avgCallDurationMin} min
Caller types handled: ${callerTypeSummary}
Overdue callbacks: ${handler.overdueCallbacks}
Callback rate: ${handler.callbackRate}%

${transcripts.length > 0 ? `Sample call transcripts (${transcripts.length} of ${handler.totalCalls} calls):\n${transcripts.map((t, i) => `--- Call ${i + 1} ---\n${t}`).join("\n\n")}` : "No transcripts available for this week — base scores on call volume and callback metrics only."}

Score this handler 1-10 on each dimension and provide coaching feedback. Be specific and actionable. Base your assessment on the data provided. Do not grade, penalize, or infer an answer rate when the actual handler ringing/offer/queue denominator is missing; an unavailable rate is not 0%.`;
}

// ─── Generate Weekly QA Report via LLM ───────────────────────────────────────
export async function generateWeeklyQAReport(weekStart: string): Promise<{
  handlerName: string;
  weekOf: string;
  greetingScore: number;
  holdManagementScore: number;
  resolutionScore: number;
  empathyScore: number;
  callControlScore: number;
  overallScore: number;
  strengths: string[];
  improvements: string[];
  coachingNote: string;
  callsAnalyzed: number;
}[]> {
  const { invokeLLM } = await import("./_core/llm");
  const { canonicalClaimsDeskName } = await import("./claimsDeskMetrics");
  const db = await getDb();
  if (!db) return [];
  const client = (db as any).$client.promise();

  // Get handler stats for the week
  const stats = await getHandlerWeeklyStats(weekStart);
  if (stats.length === 0) return [];

  // Get recent transcripts for each handler (last 7 days)
  const [transcriptRows] = await client.query(
    `SELECT ir.handlerName, ir.rawTranscript AS transcription, ir.callerType, ir.createdAt
     FROM intake_records ir
     WHERE ir.handlerName IS NOT NULL
       AND ir.rawTranscript IS NOT NULL
       AND ir.createdAt >= ?
       AND ir.createdAt < DATE_ADD(?, INTERVAL 7 DAY)
     ORDER BY ir.createdAt DESC
     LIMIT 100`,
    [weekStart, weekStart]
  );

  const transcriptsByHandler = await groupWeeklyQATranscripts(transcriptRows as any[]);

  const results = [];

  for (const handler of stats) {
    const transcripts = transcriptsByHandler[canonicalClaimsDeskName(handler.handlerName)] ?? [];
    const prompt = buildWeeklyQAReviewPrompt(weekStart, handler, transcripts);

    try {
      const response = await invokeLLM({
        messages: [
          { role: "system", content: "You are a professional call center QA manager. Output structured JSON only." },
          { role: "user", content: prompt },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "qa_report",
            strict: true,
            schema: {
              type: "object",
              properties: {
                greetingScore: { type: "number" },
                holdManagementScore: { type: "number" },
                resolutionScore: { type: "number" },
                empathyScore: { type: "number" },
                callControlScore: { type: "number" },
                overallScore: { type: "number" },
                strengths: { type: "array", items: { type: "string" } },
                improvements: { type: "array", items: { type: "string" } },
                coachingNote: { type: "string" },
              },
              required: ["greetingScore","holdManagementScore","resolutionScore","empathyScore","callControlScore","overallScore","strengths","improvements","coachingNote"],
              additionalProperties: false,
            },
          },
        },
      });

      const content = response?.choices?.[0]?.message?.content;
      if (!content) continue;
      const parsed = typeof content === "string" ? JSON.parse(content) : content;

      results.push({
        handlerName: handler.handlerName,
        weekOf: weekStart,
        greetingScore: Number(parsed.greetingScore ?? 7),
        holdManagementScore: Number(parsed.holdManagementScore ?? 7),
        resolutionScore: Number(parsed.resolutionScore ?? 7),
        empathyScore: Number(parsed.empathyScore ?? 7),
        callControlScore: Number(parsed.callControlScore ?? 7),
        overallScore: Number(parsed.overallScore ?? 7),
        strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
        improvements: Array.isArray(parsed.improvements) ? parsed.improvements : [],
        coachingNote: String(parsed.coachingNote ?? ""),
        callsAnalyzed: handler.totalCalls,
      });
    } catch (err: any) {
      console.warn(`[QA] Failed to generate report for ${handler.handlerName}:`, err.message);
    }
  }

  return results;
}

// ─── QA: Get scorecards for a specific week ─────────────────────────────────
export async function getScorecardsByWeek(weekOf: string) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(qaScorecards)
    .where(eq(qaScorecards.weekOf, weekOf))
    .orderBy(desc(qaScorecards.overallScore));
}

// ─── QA: Delete all scorecards for a specific week (before regenerating) ────
export async function deleteScorecardsByWeek(weekOf: string) {
  const db = await getDb();
  if (!db) return;
  await db.delete(qaScorecards).where(eq(qaScorecards.weekOf, weekOf));
}

// ─── QA: Get all available weeks that have scorecards ───────────────────────
export async function getQaWeeks(): Promise<{ week: string; hasScorecards: boolean; callCount: number }[]> {
  const db = await getDb();
  if (!db) return [];
  const client = (db as any).$client.promise();

  // All weeks that have inbound answered calls
  const [callWeeks] = await client.query(
    `SELECT
       DATE_FORMAT(DATE_SUB(startedAt, INTERVAL WEEKDAY(startedAt) DAY), '%Y-%m-%d') as week,
       COUNT(*) as callCount
     FROM call_history
     WHERE direction='inbound' AND status='answered'
     GROUP BY week
     ORDER BY week DESC
     LIMIT 30`
  );

  // Weeks that already have scorecards
  const scorecardWeeks = new Set(
    (await db.selectDistinct({ weekOf: qaScorecards.weekOf }).from(qaScorecards)).map((r) => r.weekOf)
  );

  return (callWeeks as any[]).map((r: any) => ({
    week: String(r.week),
    hasScorecards: scorecardWeeks.has(String(r.week)),
    callCount: Number(r.callCount),
  }));
}

// ─── Batch generate QA for all weeks since launch ─────────────────────────────
export async function batchGenerateAllWeeks(): Promise<{ week: string; count: number; error?: string }[]> {
  const weeks = await getQaWeeks();
  const results: { week: string; count: number; error?: string }[] = [];
  for (const { week, hasScorecards } of weeks) {
    if (hasScorecards) {
      results.push({ week, count: 0, error: 'skipped (already scored)' });
      continue;
    }
    try {
      const generated = await generateWeeklyQAReport(week);
      const handlers = await getHandlers();
      let saved = 0;
      for (const r of generated) {
        const handler = handlers.find((h) =>
          h.name.toLowerCase().includes(r.handlerName.toLowerCase()) ||
          r.handlerName.toLowerCase().includes(h.name.toLowerCase())
        );
        if (handler) {
          await saveHandlerScorecard({
            handlerId: handler.id,
            handlerName: r.handlerName,
            weekOf: r.weekOf,
            greetingScore: r.greetingScore,
            holdManagementScore: r.holdManagementScore,
            resolutionScore: r.resolutionScore,
            empathyScore: r.empathyScore,
            callControlScore: r.callControlScore,
            overallScore: r.overallScore,
            strengths: r.strengths.join('\n'),
            improvements: r.improvements.join('\n'),
            submittedBy: 'AI QA System (Retroactive)',
          });
          saved++;
        }
      }
      results.push({ week, count: saved });
    } catch (err: any) {
      results.push({ week, count: 0, error: err.message });
    }
  }
  return results;
}

// ─── Handler Performance Digest ──────────────────────────────────────────────
export async function getHandlerPerformanceDigest(handlerName: string): Promise<{
  handlerName: string;
  today: { calls: number; answered: number; avgDurationMin: number };
  thisWeek: { calls: number; answered: number; callbacksCompleted: number; callbacksPending: number; avgDurationMin: number };
  thisMonth: { calls: number; answered: number; callbacksCompleted: number; avgDurationMin: number };
  teamAvgAnswerRate: number;
  teamAvgDurationMin: number;
  latestQaScore: number | null;
  latestQaWeek: string | null;
  coachingNote: string;
  handlerAnswerRateAvailable: boolean;
  handlerAnswerRateReason: string;
} | null> {
  const db = await getDb();
  if (!db) return null;
  const client = (db as any).$client.promise();
  const { invokeLLM } = await import("./_core/llm");

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString().slice(0, 19).replace("T", " ");
  const weekStart = new Date(now.getTime() - now.getDay() * 86400000);
  weekStart.setHours(0, 0, 0, 0);
  const weekStartStr = weekStart.toISOString().slice(0, 19).replace("T", " ");
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 19).replace("T", " ");

  const [[todayRows], [weekRows], [monthRows], [teamRows], [qaRows]] = await Promise.all([
    client.query(
      `SELECT COUNT(*) as calls, SUM(CASE WHEN status='answered' THEN 1 ELSE 0 END) as answered,
       ROUND(AVG(CASE WHEN status='answered' THEN durationSeconds ELSE NULL END)/60,1) as avgDur
       FROM call_history WHERE agentName=? AND startedAt >= ?`,
      [handlerName, todayStart]
    ),
    client.query(
      `SELECT COUNT(*) as calls, SUM(CASE WHEN status='answered' THEN 1 ELSE 0 END) as answered,
       ROUND(AVG(CASE WHEN status='answered' THEN durationSeconds ELSE NULL END)/60,1) as avgDur
       FROM call_history WHERE agentName=? AND startedAt >= ?`,
      [handlerName, weekStartStr]
    ),
    client.query(
      `SELECT COUNT(*) as calls, SUM(CASE WHEN status='answered' THEN 1 ELSE 0 END) as answered,
       ROUND(AVG(CASE WHEN status='answered' THEN durationSeconds ELSE NULL END)/60,1) as avgDur
       FROM call_history WHERE agentName=? AND startedAt >= ?`,
      [handlerName, monthStart]
    ),
    client.query(
      `SELECT ROUND(SUM(CASE WHEN direction='inbound' AND status='answered' THEN 1 ELSE 0 END)*100.0 / NULLIF(SUM(CASE WHEN direction='inbound' THEN 1 ELSE 0 END),0),1) as answerRate,
       ROUND(AVG(CASE WHEN status='answered' THEN durationSeconds ELSE NULL END)/60,1) as avgDur
       FROM call_history WHERE startedAt >= ?`,
      [monthStart]
    ),
    client.query(
      `SELECT overallScore, weekOf FROM qa_scorecards WHERE handlerName=? ORDER BY weekOf DESC LIMIT 1`,
      [handlerName]
    ),
  ]);

  // Callbacks from callback_logs (authoritative source — intake_records.callbackAt is sparsely populated)
  const [[cbWeek], [cbMonth], [cbPending]] = await Promise.all([
    client.query(
      `SELECT COUNT(*) as done FROM callback_logs WHERE handlerName=? AND calledAt >= ?`,
      [handlerName, weekStartStr]
    ),
    client.query(
      `SELECT COUNT(*) as done FROM callback_logs WHERE handlerName=? AND calledAt >= ?`,
      [handlerName, monthStart]
    ),
    client.query(
      `SELECT COUNT(*) as pending FROM intake_records
       WHERE handlerName=? AND status != 'closed' AND callbackDueBy IS NOT NULL
       AND (callbackAt IS NULL AND id NOT IN (SELECT DISTINCT intakeId FROM callback_logs WHERE intakeId IS NOT NULL))`,
      [handlerName]
    ),
  ]);

  const today = { calls: Number(todayRows[0]?.calls ?? 0), answered: Number(todayRows[0]?.answered ?? 0), avgDurationMin: Number(todayRows[0]?.avgDur ?? 0) };
  const week = { calls: Number(weekRows[0]?.calls ?? 0), answered: Number(weekRows[0]?.answered ?? 0), callbacksCompleted: Number(cbWeek[0]?.done ?? 0), callbacksPending: Number(cbPending[0]?.pending ?? 0), avgDurationMin: Number(weekRows[0]?.avgDur ?? 0) };
  const month = { calls: Number(monthRows[0]?.calls ?? 0), answered: Number(monthRows[0]?.answered ?? 0), callbacksCompleted: Number(cbMonth[0]?.done ?? 0), avgDurationMin: Number(monthRows[0]?.avgDur ?? 0) };
  const teamAnswerRate = Number(teamRows[0]?.answerRate ?? 0);
  const teamAvgDur = Number(teamRows[0]?.avgDur ?? 0);
  const latestQa = qaRows[0] ? { score: Number(qaRows[0].overallScore), week: String(qaRows[0].weekOf) } : null;

  // Actual offered-to-handler denominator is not stored; do not invent a rate.
  const myAnswerRate = "unavailable: ring/queue denominator not recorded";
  const prompt = `You are a supportive but direct call center manager writing a brief daily performance note for a claims handler.

Handler: ${handlerName}
Today: ${today.calls} calls received, ${today.answered} answered, avg ${today.avgDurationMin} min
This week: ${week.calls} calls, ${week.answered} answered (handler answer rate ${myAnswerRate}), ${week.callbacksCompleted} callbacks completed, ${week.callbacksPending} callbacks pending
This month: ${month.calls} calls, ${month.answered} answered, ${month.callbacksCompleted} callbacks completed
Team avg this month: ${teamAnswerRate}% answer rate, ${teamAvgDur} min avg handle time
${latestQa ? `Latest QA score: ${latestQa.score}/10 (week of ${latestQa.week})` : "No QA scores yet"}

Write a 2-3 sentence coaching note. Be specific about what they're doing well and one concrete thing to improve. Keep it encouraging but honest. Do not use bullet points.`;

  let coachingNote = "";
  try {
    const resp = await invokeLLM({ messages: [{ role: "user", content: prompt }] });
    const raw = resp?.choices?.[0]?.message?.content;
    coachingNote = typeof raw === "string" ? raw : "";
  } catch {
    coachingNote = "";
  }

  return {
    handlerName,
    today,
    thisWeek: week,
    thisMonth: month,
    teamAvgAnswerRate: teamAnswerRate,
    teamAvgDurationMin: teamAvgDur,
    latestQaScore: latestQa?.score ?? null,
    latestQaWeek: latestQa?.week ?? null,
    coachingNote,
    handlerAnswerRateAvailable: false,
    handlerAnswerRateReason: "Actual handler ring/queue denominator is not recorded.",
  };
}

// ─── All-handler digest (admin view) ─────────────────────────────────────────
export async function getAllHandlerDigests(): Promise<Awaited<ReturnType<typeof getHandlerPerformanceDigest>>[]> {
  const allHandlers = await getHandlers();
  const results = await Promise.all(
    allHandlers.map((h) => getHandlerPerformanceDigest(h.name))
  );
  return results.filter(Boolean);
}

// ─── Missed Call Breakdown (business hours deep-dive) ────────────────────────
export async function getMissedCallBreakdown(yearMonth: string) {
  const { collectLegacyClaimsDeskEvidence, deriveLegacyMissedBreakdown } = await import("./claimsDeskMetrics");
  const evidence = await collectLegacyClaimsDeskEvidence();
  return evidence ? deriveLegacyMissedBreakdown(evidence, yearMonth, new Date()) : null;
}
// ─── Document Generator: Drafts ───────────────────────────────────────────────

export async function saveDocgenDraft(userId: number, tabKey: string, tabLabel: string, claimNumber: string | null, formData: Record<string, unknown>, draftId?: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  if (draftId !== undefined) {
    const unavailable = () => new Error("Draft is unavailable or cannot be updated. Reload drafts and try again.");
    if (!Number.isSafeInteger(draftId) || draftId <= 0) throw unavailable();
    return db.transaction(async tx => {
      const [draft] = await tx.select({ id: docgenDrafts.id, userId: docgenDrafts.userId, tabKey: docgenDrafts.tabKey, status: docgenDrafts.status })
        .from(docgenDrafts).where(and(eq(docgenDrafts.id, draftId), eq(docgenDrafts.userId, userId))).limit(1).for("update");
      if (!draft || draft.id !== draftId || draft.userId !== userId || draft.tabKey !== tabKey || draft.status !== "draft") throw unavailable();
      // The locked row proves a valid target exists, even when MySQL reports zero changed rows.
      await tx.update(docgenDrafts).set({ formData, claimNumber, updatedAt: new Date() })
        .where(and(eq(docgenDrafts.id, draftId), eq(docgenDrafts.userId, userId), eq(docgenDrafts.tabKey, tabKey), eq(docgenDrafts.status, "draft")));
      return draftId;
    });
  }
  const result = await db.insert(docgenDrafts).values({ userId, tabKey, tabLabel, claimNumber, formData });
  const insertedId = result[0]?.insertId;
  if (!Number.isSafeInteger(insertedId) || insertedId <= 0) throw new Error("Draft could not be saved. Please try again.");
  return insertedId;
}

export async function getDocgenDrafts(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(docgenDrafts).where(eq(docgenDrafts.userId, userId)).orderBy(desc(docgenDrafts.updatedAt)).limit(50);
}

export async function deleteDocgenDraft(userId: number, draftId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(docgenDrafts).where(and(eq(docgenDrafts.id, draftId), eq(docgenDrafts.userId, userId)));
}

// ─── Document Generator: Favorites ────────────────────────────────────────────
export async function toggleDocgenFavorite(userId: number, tabKey: string, tabLabel: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await db.select().from(docgenFavorites).where(and(eq(docgenFavorites.userId, userId), eq(docgenFavorites.tabKey, tabKey))).limit(1);
  if (existing.length > 0) {
    await db.delete(docgenFavorites).where(and(eq(docgenFavorites.userId, userId), eq(docgenFavorites.tabKey, tabKey)));
    return false;
  } else {
    await db.insert(docgenFavorites).values({ userId, tabKey, tabLabel });
    return true;
  }
}

export async function getDocgenFavorites(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(docgenFavorites).where(eq(docgenFavorites.userId, userId)).orderBy(docgenFavorites.createdAt);
}

// ─── Document Generator: Recent Docs ──────────────────────────────────────────
export async function addDocgenRecentDoc(userId: number, tabKey: string, tabLabel: string, documentName: string, claimNumber: string | null, status: "draft" | "sent" | "finalized", pdfDataUrl?: string) {
  const db = await getDb();
  if (!db) return;
  await db.insert(docgenRecentDocs).values({ userId, tabKey, tabLabel, documentName, claimNumber, status, pdfDataUrl });
  // Keep only last 20 per user
  const all = await db.select({ id: docgenRecentDocs.id }).from(docgenRecentDocs).where(eq(docgenRecentDocs.userId, userId)).orderBy(desc(docgenRecentDocs.createdAt));
  if (all.length > 20) {
    const toDelete = all.slice(20).map(r => r.id);
    if (toDelete.length > 0) await db.delete(docgenRecentDocs).where(and(eq(docgenRecentDocs.userId, userId), inArray(docgenRecentDocs.id, toDelete)));
  }
}

export async function getDocgenRecentDocs(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(docgenRecentDocs).where(eq(docgenRecentDocs.userId, userId)).orderBy(desc(docgenRecentDocs.createdAt)).limit(10);
}

// ─── Document Generator: Shared Templates ─────────────────────────────────────
export async function shareDocgenTemplate(fromUserId: number, toUserId: number, tabKey: string, tabLabel: string, templateName: string, formData: Record<string, unknown>, message?: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(docgenSharedTemplates).values({ fromUserId, toUserId, tabKey, tabLabel, templateName, formData, message });
}

export async function getDocgenSharedTemplates(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(docgenSharedTemplates).where(eq(docgenSharedTemplates.toUserId, userId)).orderBy(desc(docgenSharedTemplates.createdAt));
}

export async function markDocgenTemplateRead(userId: number, templateId: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(docgenSharedTemplates).set({ isRead: true }).where(and(eq(docgenSharedTemplates.id, templateId), eq(docgenSharedTemplates.toUserId, userId)));
}

// ─── Carrier Rebuttal OEM Evidence Library ───────────────────────────────────
// These helpers operate on citation metadata only. No raw source document,
// extracted manual text, screenshot, storage key, or case-upload content belongs
// in either of these tables.
export async function listOemProcedureSources() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(oemProcedureSources).orderBy(oemProcedureSources.make, oemProcedureSources.modelKey, oemProcedureSources.modelYearStart, oemProcedureSources.title);
}

export async function getOemProcedureSourcesByKeys(sourceKeys: string[]) {
  const uniqueKeys = Array.from(new Set(sourceKeys.filter(Boolean)));
  if (!uniqueKeys.length) return [];
  const db = await getDb();
  if (!db) return [];
  return db.select().from(oemProcedureSources).where(inArray(oemProcedureSources.sourceKey, uniqueKeys));
}

export type CarrierRebuttalClaimSource = {
  sourceId: string;
  claimNumber: string;
  itemId: number;
  fileId: number | null;
  kind: "mail_body" | "attachment";
  title: string;
  sourceLabel: string;
  receivedAt: Date;
  summary: string;
  hasReadableText: boolean;
  fileName: string | null;
  contentType: string | null;
};

export type CarrierRebuttalClaimSourceMaterial = CarrierRebuttalClaimSource & {
  text: string | null;
  storageKey: string | null;
};

function claimSourceLabel(source: "email" | "mail" | "fax" | "manual") {
  if (source === "email") return "Claim correspondence email";
  if (source === "mail") return "Claim correspondence mail";
  if (source === "fax") return "Claim correspondence fax";
  return "Claim correspondence record";
}

// This claim-source bridge reads existing claim correspondence only. It does not
// enable Mailroom jobs, expose a storage key to the browser, or create a duplicate
// copy of any claim attachment/body in DocGen tables.
export async function listCarrierRebuttalClaimSources(input: {
  claimNumber: string;
  handlerProfileId?: number | null;
  isAdmin: boolean;
}): Promise<CarrierRebuttalClaimSource[]> {
  const db = await getDb();
  if (!db) return [];
  const conditions = [eq(mailItems.claimNumber, input.claimNumber)];
  if (!input.isAdmin) {
    if (!input.handlerProfileId) return [];
    conditions.push(eq(mailItems.assignedHandlerId, input.handlerProfileId));
  }
  const rows = await db.select({ item: mailItems, file: mailItemFiles })
    .from(mailItems)
    .leftJoin(mailItemFiles, eq(mailItemFiles.itemId, mailItems.id))
    .where(and(...conditions))
    .orderBy(desc(mailItems.receivedAt))
    .limit(100);
  const sources: CarrierRebuttalClaimSource[] = [];
  for (const row of rows) {
    const item = row.item;
    const baseTitle = item.subject?.trim() || item.summaryNote?.trim() || claimSourceLabel(item.source);
    if (item.bodyText?.trim()) {
      sources.push({
        sourceId: `mail:${item.id}:body`, claimNumber: item.claimNumber ?? input.claimNumber, itemId: item.id, fileId: null,
        kind: "mail_body", title: baseTitle.slice(0, 255), sourceLabel: claimSourceLabel(item.source), receivedAt: item.receivedAt,
        summary: (item.summaryNote || item.requestedAction || "Claim correspondence message body").slice(0, 600), hasReadableText: true,
        fileName: null, contentType: null,
      });
    }
    if (row.file) {
      sources.push({
        sourceId: `mail:${item.id}:file:${row.file.id}`, claimNumber: item.claimNumber ?? input.claimNumber, itemId: item.id, fileId: row.file.id,
        kind: "attachment", title: (row.file.filename || baseTitle).slice(0, 255), sourceLabel: claimSourceLabel(item.source), receivedAt: item.receivedAt,
        summary: (item.summaryNote || item.requestedAction || "Claim correspondence attachment").slice(0, 600), hasReadableText: false,
        fileName: row.file.filename, contentType: row.file.contentType,
      });
    }
  }
  return sources.slice(0, 48);
}

export async function getCarrierRebuttalClaimSourceMaterial(input: {
  claimNumber: string;
  sourceId: string;
  handlerProfileId?: number | null;
  isAdmin: boolean;
}): Promise<CarrierRebuttalClaimSourceMaterial | null> {
  const match = /^mail:(\d+):(body|file:(\d+))$/.exec(input.sourceId);
  if (!match) return null;
  const itemId = Number(match[1]);
  const expectedFileId = match[3] ? Number(match[3]) : null;
  const db = await getDb();
  if (!db) return null;
  const conditions = [eq(mailItems.id, itemId), eq(mailItems.claimNumber, input.claimNumber)];
  if (!input.isAdmin) {
    if (!input.handlerProfileId) return null;
    conditions.push(eq(mailItems.assignedHandlerId, input.handlerProfileId));
  }
  const itemRows = await db.select().from(mailItems).where(and(...conditions)).limit(1);
  const item = itemRows[0];
  if (!item) return null;
  const baseTitle = item.subject?.trim() || item.summaryNote?.trim() || claimSourceLabel(item.source);
  if (match[2] === "body") {
    if (!item.bodyText?.trim()) return null;
    return {
      sourceId: input.sourceId, claimNumber: item.claimNumber ?? input.claimNumber, itemId: item.id, fileId: null,
      kind: "mail_body", title: baseTitle.slice(0, 255), sourceLabel: claimSourceLabel(item.source), receivedAt: item.receivedAt,
      summary: (item.summaryNote || item.requestedAction || "Claim correspondence message body").slice(0, 600), hasReadableText: true,
      fileName: null, contentType: null, text: item.bodyText, storageKey: null,
    };
  }
  const fileRows = await db.select().from(mailItemFiles)
    .where(and(eq(mailItemFiles.itemId, item.id), eq(mailItemFiles.id, expectedFileId!))).limit(1);
  const file = fileRows[0];
  if (!file) return null;
  return {
    sourceId: input.sourceId, claimNumber: item.claimNumber ?? input.claimNumber, itemId: item.id, fileId: file.id,
    kind: "attachment", title: (file.filename || baseTitle).slice(0, 255), sourceLabel: claimSourceLabel(item.source), receivedAt: item.receivedAt,
    summary: (item.summaryNote || item.requestedAction || "Claim correspondence attachment").slice(0, 600), hasReadableText: false,
    fileName: file.filename, contentType: file.contentType, text: null, storageKey: file.storageKey,
  };
}

export type CreateCarrierRebuttalAiReviewInput = {
  claimNumber: string;
  vehicleYear: number;
  vehicleMake: string;
  vehicleModel: string;
  vin?: string | null;
  selectedSourceKeys: string[];
  selectedClaimSourceIds: string[];
  inputFingerprint: string;
  modelId: string;
  status: "claude_completed" | "claude_unavailable" | "claude_malformed" | "manual_review_required";
  reviewOutput: Record<string, unknown>;
  createdByUserId: number;
  createdByName?: string | null;
};

export async function createCarrierRebuttalAiReview(input: CreateCarrierRebuttalAiReviewInput) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(carrierRebuttalAiReviews).values({
    ...input,
    vin: input.vin || null,
    createdByName: input.createdByName || null,
  });
  return (result[0] as { insertId: number }).insertId;
}

export async function listCarrierRebuttalAiReviews(claimNumber?: string) {
  const db = await getDb();
  if (!db) return [];
  const query = db.select().from(carrierRebuttalAiReviews);
  return claimNumber
    ? query.where(eq(carrierRebuttalAiReviews.claimNumber, claimNumber)).orderBy(desc(carrierRebuttalAiReviews.createdAt)).limit(25)
    : query.orderBy(desc(carrierRebuttalAiReviews.createdAt)).limit(100);
}

export async function createInsuranceDirectDvReview(input: {
  claimNumber: string; modelId: string; status: "parsed" | "failed";
  reviewOutput: Record<string, unknown>; createdByUserId: number; createdByName?: string | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(insuranceDirectDvReviews).values({ ...input, createdByName: input.createdByName || null });
  return (result[0] as { insertId: number }).insertId;
}

/** Exact claim scope, including reviews created by other team members. No source file is returned. */
export async function listInsuranceDirectDvReviews(claimNumber: string) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(insuranceDirectDvReviews).where(eq(insuranceDirectDvReviews.claimNumber, claimNumber))
    .orderBy(desc(insuranceDirectDvReviews.createdAt)).limit(20);
}

export async function issueTotalReconPaymentReceipt(input: {
  requestKey: string; fields: TotalReconReceiptFields; userId: number; userName?: string | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable. No receipt was issued; please retry.");
  const fields = totalReconReceiptSchema.parse(input.fields);
  const inputHash = createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  // A database unique key, not a client counter or timestamp, protects concurrency.
  // Identical transport retries return the original immutable receipt.
  await db.insert(totalReconPaymentReceipts).values({ requestKey: input.requestKey,
    claimNumber: fields.claimNumber, inputSnapshot: { ...fields, receiptNumberFormat: "compact-v1" }, inputHash,
    createdByUserId: input.userId, createdByName: input.userName || null,
  }).onDuplicateKeyUpdate({ set: { requestKey: input.requestKey } });
  const [row] = await db.select().from(totalReconPaymentReceipts)
    .where(eq(totalReconPaymentReceipts.requestKey, input.requestKey)).limit(1);
  if (!row || row.createdByUserId !== input.userId || row.inputHash !== inputHash)
    throw new Error("Receipt retry does not match the original request. Start a new receipt.");
  // Older snapshots have no marker: preserve their already-printed long number.
  const format = (row.inputSnapshot as { receiptNumberFormat?: string }).receiptNumberFormat === "compact-v1" ? "compact-v1" : "legacy";
  return { receiptNumber: receiptNumber(row.id, row.createdAt, format), fields: totalReconReceiptSchema.parse(row.inputSnapshot), issuedAt: row.createdAt };
}

// ─── Claim Correspondence: Document Generator ─────────────────────────────────
// Saving correspondence never sends an email. This intentionally stays separate
// from Mailroom/Mail Bot and records the prepared recipient/message as
// created-not-sent claim documentation only.
export async function createClaimCorrespondence(input: {
  claimNumber: string;
  recipientName?: string | null;
  recipientEmail: string;
  subject: string;
  bodyText: string;
  createdByUserId: number;
  createdByName?: string | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(claimCorrespondence).values({
    claimNumber: input.claimNumber,
    recipientName: input.recipientName || null,
    recipientEmail: input.recipientEmail,
    subject: input.subject,
    bodyText: input.bodyText,
    status: "created_not_sent",
    createdByUserId: input.createdByUserId,
    createdByName: input.createdByName || null,
  });
  return (result[0] as any).insertId as number;
}

export async function getClaimCorrespondence(claimNumber: string) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(claimCorrespondence)
    .where(eq(claimCorrespondence.claimNumber, claimNumber))
    .orderBy(desc(claimCorrespondence.createdAt), desc(claimCorrespondence.id))
    .limit(25);
}

// ─── Document Generator: Claim Lookup ─────────────────────────────────────────
/**
 * Look up a claim by claim number for pre-populating DocGenerator forms.
 * Searches intakeRecords (whipClaimNumber) and lossIntakeClaims (channelName/memberName).
 * Returns the best available data: memberName, dateOfLoss, vinLastSix, market.
 */
export async function lookupClaimForDocgen(claimNumber: string) {
  const db = await getDb();
  if (!db) return null;

  const normalized = claimNumber.trim().toUpperCase();

  // 1. Search intakeRecords by whipClaimNumber (exact or partial match)
  const intakeMatches = await db
    .select({
      whipClaimNumber: intakeRecords.whipClaimNumber,
      callerName: intakeRecords.callerName,
      callerOrg: intakeRecords.callerOrg,
      message: intakeRecords.message,
      createdAt: intakeRecords.createdAt,
    })
    .from(intakeRecords)
    .where(like(intakeRecords.whipClaimNumber, `%${normalized}%`))
    .orderBy(desc(intakeRecords.createdAt))
    .limit(3);

  // 2. Search lossIntakeClaims by memberName or channelName
  const lossMatches = await db
    .select({
      memberName: lossIntakeClaims.memberName,
      dateOfLoss: lossIntakeClaims.dateOfLoss,
      vinLastSix: lossIntakeClaims.vinLastSix,
      market: lossIntakeClaims.market,
      channelName: lossIntakeClaims.channelName,
    })
    .from(lossIntakeClaims)
    .where(
      or(
        like(lossIntakeClaims.channelName, `%${normalized}%`),
        like(lossIntakeClaims.memberName, `%${normalized}%`)
      )
    )
    .orderBy(desc(lossIntakeClaims.createdAt))
    .limit(3);

  // Merge best available data
  const intake = intakeMatches[0] ?? null;
  const loss = lossMatches[0] ?? null;

  if (!intake && !loss) return null;

  return {
    claimNumber: intake?.whipClaimNumber ?? normalized,
    memberName: loss?.memberName ?? intake?.callerOrg ?? intake?.callerName ?? null,
    dateOfLoss: loss?.dateOfLoss ?? null,
    vinLastSix: loss?.vinLastSix ?? null,
    market: loss?.market ?? null,
    // Derived from market: try to infer state
    stateOfCoverage: loss?.market
      ? (loss.market.toUpperCase().includes("VA") ? "VA"
        : loss.market.toUpperCase().includes("PA") ? "PA"
        : loss.market.toUpperCase().includes("FL") ? "FL"
        : loss.market.toUpperCase().includes("IL") ? "IL"
        : loss.market.toUpperCase().includes("GA") ? "GA"
        : loss.market.toUpperCase().includes("MA") ? "MA"
        : loss.market.toUpperCase().includes("TX") || loss.market.toUpperCase().includes("DALLAS") ? "TX"
        : loss.market.toUpperCase().includes("NJ") || loss.market.toUpperCase().includes("JERSEY") ? "NJ"
        : loss.market.toUpperCase().includes("NC") || loss.market.toUpperCase().includes("CAROLINA") ? "NC"
        : "MD")
      : null,
    source: intake ? "intake" : "loss_intake",
  };
}

import { randomBytes, randomUUID } from "node:crypto";
import { isIP as netIsIP } from "node:net";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { AvowNotificationInput } from "./avowprintNotifications";
import { RENTAL_GMAIL_MAX_PDF_BYTES } from "./rentalHandoffGmail";
import { buildAvowprintEmail } from "./avowprintEmailTemplate";
import { AVOW_WORKSPACE_ORIGIN } from "./avowWorkspaceEmail";
import { avowSigningEmailSubject } from "../shared/avowprintFileTitle";
import { getAvowSignatureSizeIssue } from "../shared/avowprintFieldSize";
import { normalizeTLApprovedHandler, tlHandlerCompletionRecipientIds, validateTLHandlerCopy } from "../shared/tlHandlerCopies";
import { assertAvowSignatureAppearance, type AvowSignatureAppearance } from "./avowprintSignatureAppearance";
import {
  avowDraftValidationMessage,
  validateSigningFields,
  validateTLRequiredSigning,
  workspaceDraftSchema,
  type AvowField,
} from "../shared/avowprint";
import {
  AVOW_CONSENT,
  nativeCorrectRecipientSchema,
  nativeSendSchema,
  nativeSubmitSchema,
  nativeTokenSchema,
  type AvowNativeReadiness,
  type AvowPublicRequest,
  type AvowRequest,
  type AvowNativeSubmission,
  type AvowNativeRecipientCorrection,
} from "../shared/avowprintNative";
import {
  avowDocuments,
  avowEvents,
  avowVersions,
  type AvowDocumentRow,
  type AvowVersionRow,
} from "../drizzle/avowprintSchema";
import {
  avowSigningRequests as requests,
  avowSigningRecipients as recipients,
  avowSigningSubmissions as submissions,
  avowSigningEvents as events,
  avowSigningKeys as keys,
  avowSigningDeliveries as deliveries,
  publicAvowEvent,
  type AvowSigningRequestRow as RequestRow,
  type AvowSigningRecipientRow as RecipientRow,
  type AvowSigningSubmissionRow as SubmissionRow,
  type AvowSigningEventRow as EventRow,
  type AvowSigningKeyRow as KeyRow,
  type AvowSigningDeliveryRow as DeliveryRow,
  type AvowStoredArtifact,
} from "../drizzle/avowprintSigningSchema";
import {
  assertAvowActor,
  assertDocumentAccess,
  assertAvowApplicationAccess,
  nativeAvowPermissionPolicy,
  type AvowPermissionPolicy,
  assertCurrentVersion,
  hasValidTLFieldCheckpoint,
  encryptAvowBytes,
  decryptAvowBytes,
  sha256,
  AVOW_PRIVATE_PREFIX,
  MAX_ARTIFACT_BYTES,
  readBoundedResponse,
  type AvowActor,
  type AvowContext,
} from "./avowprintService";
import { avowSigningReminders, type AvowSigningReminderRow } from "../drizzle/avowprintReminderSchema";
import { avowReminderDeploymentReady, avowReminderSession, createAvowReminderService, type AvowReminderDependencies } from "./avowprintReminders";
import { createHeartbeatJob, updateHeartbeatJob, deleteHeartbeatJob } from "./_core/heartbeat";
import { isAvowDrawnSignature, parseAvowDrawnSignature } from "../shared/avowprintSignature";
import type { AvowTeamRequest, AvowTeamSigner } from "../shared/avowprintTeam";

type LifecyclePatch = Partial<
  Pick<
    RequestRow,
    "status" | "completedAt" | "completed" | "audit" | "certificateFingerprint"
  >
>;
export interface AvowSigningRepository {
  transaction<T>(fn: (tx: AvowSigningRepository) => Promise<T>): Promise<T>;
  document(id: string, lock?: boolean): Promise<AvowDocumentRow | undefined>;
  version(id: string, lock?: boolean): Promise<AvowVersionRow | undefined>;
  ownerEmail(id: number): Promise<string | null>;
  ownerActor?(id: number): Promise<AvowActor | undefined>;
  request(id: string, lock?: boolean): Promise<RequestRow | undefined>;
  requests(documentId: string): Promise<RequestRow[]>;
  forVersion(
    documentId: string,
    versionId: string
  ): Promise<RequestRow | undefined>;
  token(hash: string): Promise<RecipientRow | undefined>;
  recipients(requestId: string): Promise<RecipientRow[]>;
  submissions(requestId: string): Promise<SubmissionRow[]>;
  events(requestId: string): Promise<EventRow[]>;
  deliveries(requestId: string): Promise<DeliveryRow[]>;
  key(id?: string, lock?: boolean): Promise<KeyRow | undefined>;
  reminders?(requestId: string): Promise<AvowSigningReminderRow[]>;
  reminderByTaskUid?(taskUid: string): Promise<AvowSigningReminderRow | undefined>;
  saveReminder?(row: AvowSigningReminderRow): Promise<void>;
  insertRequest(row: RequestRow): Promise<void>;
  insertRecipient(row: RecipientRow): Promise<void>;
  insertSubmission(row: SubmissionRow): Promise<void>;
  insertEvent(row: EventRow): Promise<void>;
  insertKey(row: KeyRow): Promise<void>;
  insertDelivery(row: DeliveryRow): Promise<void>;
  patchRequest(id: string, patch: LifecyclePatch): Promise<void>;
  patchRecipient(
    id: string,
    patch: Pick<RecipientRow, "signer" | "revokedAt"> & Partial<Pick<RecipientRow, "tokenHash" | "tokenEncrypted">>
  ): Promise<void>;
  patchDelivery(
    id: string,
    patch: Partial<
      Pick<DeliveryRow, "status" | "attempts" | "messageId" | "lastAttemptAt">
    >
  ): Promise<void>;
}
function mysqlSigningRepository(
  db: any,
  inTransaction = false
): AvowSigningRepository {
  const fresh = (query: any) => (inTransaction ? query.for("update") : query);
  const one = async (table: any, where: any, lock = false) => {
    const q = db.select().from(table).where(where).limit(1);
    return (await (lock ? q.for("update") : q))[0];
  };
  return {
    transaction: fn =>
      db.transaction((tx: any) => fn(mysqlSigningRepository(tx, true))),
    async document(id, lock) {
      const doc = await one(avowDocuments, eq(avowDocuments.id, id), lock);
      if (!doc) return undefined;
      const tombstone = db.select({ id: avowEvents.id }).from(avowEvents).where(and(eq(avowEvents.documentId, id), eq(avowEvents.type, "draft_deleted"))).limit(1);
      // Current read after the same document lock used by draft deletion; do not
      // let a repeatable-read snapshot reopen a concurrently tombstoned draft.
      if ((await (lock ? tombstone.for("update") : tombstone)).length) return undefined;
      return doc;
    },
    version: (id, lock) => one(avowVersions, eq(avowVersions.id, id), lock),
    async ownerEmail(id) {
      const { users } = await import("../drizzle/schema");
      return (await one(users, eq(users.id, id)))?.email ?? null;
    },
    async ownerActor(id) {
      const { users } = await import("../drizzle/schema");
      return await one(users, eq(users.id, id));
    },
    request: (id, lock) => one(requests, eq(requests.id, id), lock),
    requests: id =>
      db
        .select()
        .from(requests)
        .where(eq(requests.documentId, id))
        .orderBy(desc(requests.createdAt)),
    forVersion: (doc, version) =>
      one(
        requests,
        and(eq(requests.documentId, doc), eq(requests.versionId, version))
      ),
    token: hash => one(recipients, eq(recipients.tokenHash, hash)),
    recipients: id =>
      fresh(db.select().from(recipients).where(eq(recipients.requestId, id))),
    submissions: id =>
      fresh(
        db
          .select()
          .from(submissions)
          .where(eq(submissions.requestId, id))
          .orderBy(asc(submissions.signedAt), asc(submissions.id))
      ),
    events: id =>
      fresh(
        db
          .select()
          .from(events)
          .where(eq(events.requestId, id))
          .orderBy(asc(events.occurredAt), asc(events.id))
      ),
    deliveries: id =>
      fresh(db.select().from(deliveries).where(eq(deliveries.requestId, id))),
    key: (id = SEAL_KEY_ID, lock) => one(keys, eq(keys.id, id), lock),
    reminders: id => fresh(db.select().from(avowSigningReminders).where(eq(avowSigningReminders.requestId, id))),
    reminderByTaskUid: uid => one(avowSigningReminders, eq(avowSigningReminders.scheduleCronTaskUid, uid), inTransaction),
    async saveReminder(row) {
      await db.insert(avowSigningReminders).values(row).onDuplicateKeyUpdate({ set: row });
    },
    async insertRequest(row) {
      await db.insert(requests).values(row);
    },
    async insertRecipient(row) {
      await db.insert(recipients).values(row);
    },
    async insertSubmission(row) {
      await db.insert(submissions).values(row);
    },
    async insertEvent(row) {
      await db.insert(events).values(row);
    },
    async insertKey(row) {
      await db.insert(keys).values(row);
    },
    async insertDelivery(row) {
      await db.insert(deliveries).values(row);
    },
    async patchRequest(id, patch) {
      await db.update(requests).set(patch).where(eq(requests.id, id));
    },
    async patchRecipient(id, patch) {
      await db.update(recipients).set(patch).where(eq(recipients.id, id));
    },
    async patchDelivery(id, patch) {
      await db.update(deliveries).set(patch).where(eq(deliveries.id, id));
    },
  };
}
export type AvowPublicContext = {
  req?: {
    ip?: string;
    socket?: { remoteAddress?: string };
    headers?: Record<string, unknown>;
  };
};
export type AvowSealInput = {
  original: Uint8Array;
  avowId: string;
  title: string;
  sourceSha256: string;
  completedAt: number;
  signatureAppearance?: AvowSignatureAppearance;
  consent?: { version: string; text: string; sha256: string };
  recipients: {
    id: string;
    name: string;
    email: string;
    role: "signer" | "cc";
    authentication: string;
    authenticatedAt?: number;
    consentedAt?: number;
    signedAt?: number;
    ip?: string;
    timeZone?: string;
  }[];
  fields: AvowField[];
  submissions: {
    recipientId: string;
    values: Record<string, string | boolean>;
    signedAt: number;
    receiptSha256: string;
  }[];
  events: { type: string; occurredAt: number; description: string }[];
  p12: Uint8Array;
  passphrase: string;
  certificatePem: string;
  trust: "self-issued" | "organization-configured";
};
export interface AvowSigningDependencies {
  repository(): Promise<AvowSigningRepository>;
  permissions?: AvowPermissionPolicy;
  /** Construction-only scheduled owner proof; never supplied by a public context. */
  scheduledActor?(actor: AvowActor): Promise<(AvowActor & { avowGoogleVerified: true }) | undefined>;
  put(key: string, bytes: Buffer, mime: string): Promise<{ key: string }>;
  read(key: string, maximum: number): Promise<Buffer>;
  secret(): string;
  now(): number;
  id(): string;
  token(): string;
  origin(): string;
  reminders?: Partial<Pick<AvowReminderDependencies, "deployed" | "session" | "create" | "update" | "remove">>;
  notificationReadiness(): Promise<{
    ready: boolean;
    email: string | null;
    reason?: string;
  }>;
  notify(input: AvowNotificationInput): Promise<{ messageId: string }>;
  validatePdf(bytes: Uint8Array): Promise<unknown>;
  validateValues(input: {
    original: Uint8Array;
    avowId: string;
    signatureAppearance?: AvowSignatureAppearance;
    consent?: AvowSealInput["consent"];
    recipient: AvowSealInput["recipients"][number];
    fields: AvowField[];
    values: Record<string, string | boolean>;
    signedAt: number;
  }): Promise<void>;
  assemble(input: AvowSealInput): Promise<{
    bytes: Uint8Array;
    pages: number;
    sha256: string;
    certificateFingerprint: string;
  }>;
  makeCertificate(input: { commonName: string; now?: number }): Promise<{
    p12: Uint8Array;
    passphrase: string;
    certificatePem: string;
    fingerprint: string;
    expiresAt: number | Date;
  }>;
}
const fail = (
  code:
    | "BAD_REQUEST"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "CONFLICT"
    | "PRECONDITION_FAILED"
    | "TOO_MANY_REQUESTS"
    | "INTERNAL_SERVER_ERROR",
  message: string
): never => {
  throw new TRPCError({ code, message });
};
const invalidToken = (): never =>
  fail("FORBIDDEN", "This private invitation is invalid, expired or revoked.");
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const SEAL_KEY_ID = "00000000-0000-4000-8000-000000000001";
export const AVOW_CONSENT_VERSION = "2026-12-07-v1";
const COMPLETION_COPY_ACCOUNT_REASON = "The requesting account needs a valid email address for automatic completion notifications.";
type TLHandlerCopySnapshot = RequestRow["snapshot"] & { tlHandlerCopiesVersion?: 1; tlHandlerCopyEmail?: string };
export function avowPublicOrigin(): string {
  const value =
    process.env.AVOWPRINT_PUBLIC_ORIGIN ||
    process.env.PUBLIC_APP_URL ||
    "https://whipclaimsivr.com";
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/" ||
      url.origin === AVOW_WORKSPACE_ORIGIN
    )
      throw new Error();
    return url.origin;
  } catch {
    return fail(
      "PRECONDITION_FAILED",
      "Configure an HTTPS native Claims Desk application origin without path, credentials or query, not the company-only AvowPrint hostname."
    );
  }
}
export function assertAvowNativeOrigin(
  headers: Record<string, unknown>,
  configured = avowPublicOrigin()
) {
  if (headers["sec-fetch-site"] === "cross-site")
    fail("FORBIDDEN", "Cross-site native signing requests are not accepted.");
  const origin = headers.origin;
  if (origin === undefined) return; // bearer/non-browser calls have no ambient capability
  const allowed = new Set([configured]);
  if (!process.env.AVOWPRINT_PUBLIC_ORIGIN && !process.env.PUBLIC_APP_URL) {
    allowed.add("https://whipclaimsivr.com");
    allowed.add("https://www.whipclaimsivr.com");
    allowed.add("https://avowprint.drivewhip.com");
    allowed.add("https://whipivr-tyswfku7.manus.space");
    allowed.add("https://whipclaimsdesk.manus.space");
  }
  if (typeof origin !== "string" || !allowed.has(origin))
    fail("FORBIDDEN", "Use the configured same-origin AvowPrint application.");
}
export function assertNativeAvowActor(ctx: AvowContext): AvowActor {
  // Deny-only browser marker; never confers access. Includes iframe/downloads.
  const cookie = ctx.req?.headers?.cookie;
  if (
    typeof cookie === "string" &&
    /(?:^|;\s*)whip_handler_preview=1(?:;|$)/.test(cookie)
  )
    fail("FORBIDDEN", "Exit Handler View before using AvowPrint.");
  return assertAvowActor(ctx);
}
async function verifiedScheduledCompanyActor(actor: AvowActor): Promise<(AvowActor & { avowGoogleVerified: true }) | undefined> {
  const email = (actor as AvowActor & { email?: string | null }).email;
  if (!Number.isSafeInteger(actor.id) || actor.id <= 0 || actor.isCron || actor.impersonating || actor.isImpersonating || typeof email !== "string") return undefined;
  const normalized = email.trim().toLowerCase();
  if (normalized.length > 320 || !/^[^\s@]+@(drivewhip\.com|drivewhip\.page)$/.test(normalized)) return undefined;
  const { getDb } = await import("./db");
  const db = await getDb();
  if (!db) return undefined;
  const { avowGoogleIdentities } = await import("../drizzle/avowGoogleSchema");
  const { avowWorkspaceMembers } = await import("../drizzle/avowWorkspaceSchema");
  const [binding] = await db.select({ identity: avowGoogleIdentities, member: avowWorkspaceMembers })
    .from(avowGoogleIdentities)
    .leftJoin(avowWorkspaceMembers, eq(avowWorkspaceMembers.userId, avowGoogleIdentities.userId))
    .where(eq(avowGoogleIdentities.userId, actor.id)).limit(1);
  const identity = binding?.identity;
  if (!identity || identity.userId !== actor.id || identity.email !== normalized || !["drivewhip.com", "drivewhip.page"].includes(identity.hd) || !/^[\x21-\x7e]{1,255}$/.test(identity.sub)) return undefined;
  // A persisted verified organizational Google binding admits this company actor
  // for this internal cron path. No browser cookie is read, created or returned.
  return { ...actor, avowGoogleVerified: true };
}
const defaults: AvowSigningDependencies = {
  async repository() {
    const { getDb } = await import("./db");
    const db = await getDb();
    if (!db)
      return fail(
        "PRECONDITION_FAILED",
        "Native signing database is unavailable; apply the reviewed additive migration before use."
      );
    return mysqlSigningRepository(db);
  },
  async put(key, bytes, mime) {
    const { storagePut } = await import("./storage");
    return storagePut(key, bytes, mime);
  },
  async read(key, maximum) {
    if (!key.startsWith(AVOW_PRIVATE_PREFIX))
      throw new Error("Private namespace required");
    const { storageGetSignedUrl } = await import("./storage");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      return await readBoundedResponse(
        await fetch(await storageGetSignedUrl(key), {
          redirect: "error",
          signal: controller.signal,
        }),
        maximum
      );
    } finally {
      clearTimeout(timer);
    }
  },
  secret: () => process.env.JWT_SECRET ?? "",
  now: Date.now,
  id: randomUUID,
  token: () => randomBytes(32).toString("base64url"),
  origin: avowPublicOrigin,
  async notificationReadiness() {
    const adapter = await import("./avowprintNotifications");
    return adapter.getAvowNotificationReadiness();
  },
  async notify(input) {
    const adapter = await import("./avowprintNotifications");
    return adapter.sendAvowNotification(input);
  },
  async validatePdf(bytes) {
    const seal = await import("./avowprintSeal");
    return seal.validateAvowSignablePdf(bytes);
  },
  async validateValues(input) {
    const seal = await import("./avowprintSeal");
    return seal.validateAvowFieldValues(input);
  },
  async assemble(input) {
    const seal = await import("./avowprintSeal");
    return seal.assembleAvowCompletion(input);
  },
  async makeCertificate(input) {
    const seal = await import("./avowprintSeal");
    return seal.makeSelfIssuedAvowCertificate(input);
  },
};
// Local abuse control, bounded memory, no timers and no untrusted XFF parsing.
// A shared reverse-proxy limit remains recommended for multi-instance deployment.
export function createAvowPublicLimiter(now: () => number = Date.now) {
  const buckets = new Map<string, { tokens: number; at: number }>();
  return (context: AvowPublicContext, token: string) => {
    const rawIp = context.req?.ip || context.req?.socket?.remoteAddress;
    const ip =
      typeof rawIp === "string" && netIsIP(rawIp) ? rawIp : "unavailable";
    for (const [key, capacity, period] of [
      [`ip:${ip}`, 100, 60_000],
      [`token:${sha256(token)}`, 50, 60_000],
    ] as const) {
      const time = now();
      const old = buckets.get(key);
      const available = old
        ? Math.min(
            capacity,
            old.tokens + (Math.max(0, time - old.at) * capacity) / period
          )
        : capacity;
      if (!old && buckets.size >= 10_000)
        buckets.delete(buckets.keys().next().value!);
      buckets.set(key, { tokens: Math.max(0, available - 1), at: time });
      if (available < 1)
        fail(
          "TOO_MANY_REQUESTS",
          "Too many signing requests. Please wait and try again."
        );
    }
  };
}
function accessEvidence(ctx: AvowPublicContext) {
  const raw = ctx.req?.ip || ctx.req?.socket?.remoteAddress;
  return {
    ip: typeof raw === "string" && netIsIP(raw) ? raw.slice(0, 128) : null,
    userAgent:
      typeof ctx.req?.headers?.["user-agent"] === "string"
        ? (ctx.req.headers["user-agent"] as string).slice(0, 512)
        : null,
  };
}
function eligible(request: RequestRow, rows: RecipientRow[]): string[] {
  if (request.status !== "active") return [];
  const signers = request.snapshot.recipients.filter(r => r.role === "signer");
  const pending = signers.filter(
    s => rows.find(r => r.recipientId === s.id)?.signer.status !== "signed"
  );
  if (request.snapshot.routing === "parallel") return pending.map(r => r.id);
  const ordered = pending
    .slice()
    .sort(
      (a, b) => a.order - b.order || signers.indexOf(a) - signers.indexOf(b)
    );
  if (!ordered.length) return [];
  return request.snapshot.routing === "sequential"
    ? [ordered[0].id]
    : ordered.filter(s => s.order === ordered[0].order).map(s => s.id);
}
function validateRectangles(fields: AvowField[]) {
  for (let i = 0; i < fields.length; i++)
    for (let j = i + 1; j < fields.length; j++) {
      const a = fields[i],
        b = fields[j];
      if (
        a.page === b.page &&
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height
      )
        fail(
          "BAD_REQUEST",
          "Signing fields must not overlap; an earlier signature appearance must never be covered."
        );
    }
}
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value as object)
    .sort()
    .map(
      k =>
        `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`
    )
    .join(",")}}`;
}

export function createAvowPrintSigningService(
  overrides: Partial<AvowSigningDependencies> = {}
) {
  const deps: AvowSigningDependencies = { ...defaults, ...overrides };
  const permissions = overrides.permissions ?? (overrides.repository ? undefined : nativeAvowPermissionPolicy);
  const rateLimit = createAvowPublicLimiter(deps.now);
  async function teamActor(context: AvowContext) {
    const actor = assertNativeAvowActor(context);
    if (actor.avowGoogleVerified === true)
      return fail("FORBIDDEN", "Native Claims sign-in is required for Team files.");
    // This new cross-owner read path must fail closed even for injected adapters.
    if (!permissions) return fail("PRECONDITION_FAILED", "Team file access policy is unavailable.");
    await assertAvowApplicationAccess(permissions, actor, "claims");
    return actor;
  }
  async function teamRequestAccess(actor: AvowActor, row: RequestRow) {
    if (!permissions) return fail("PRECONDITION_FAILED", "Team file access policy is unavailable.");
    await assertAvowApplicationAccess(permissions, actor, "claims");
    // A persisted company registry entry excludes the resource, even for Claims
    // admins/owners and even when a company Google principal could read it.
    if (await permissions.scope(row.documentId))
      return fail("NOT_FOUND", "Team signing request not found.");
    await permissions.resource(actor, row.documentId, "read");
    if (await permissions.scope(row.documentId))
      return fail("NOT_FOUND", "Team signing request not found.");
  }
  async function documentAccess(actor: AvowActor, doc: AvowDocumentRow | undefined, mode: "read" | "write") {
    if (!doc) return fail("NOT_FOUND", "AvowPrint document not found.");
    await permissions?.resource(actor, doc.id, mode);
    const company = !!permissions && await permissions.scope(doc.id);
    if (company) {
      if (mode === "write" && doc.ownerUserId !== actor.id) return fail("NOT_FOUND", "AvowPrint document not found.");
    } else assertDocumentAccess(actor, doc);
    if (doc.kind === "total_loss") await assertAvowApplicationAccess(permissions, actor, "claims");
    return doc;
  }
  async function requestAccess(actor: AvowActor, row: RequestRow, mode: "read" | "write") {
    await permissions?.resource(actor, row.documentId, mode);
    const company = !!permissions && await permissions.scope(row.documentId);
    if ((mode === "write" || !company) && row.ownerUserId !== actor.id && (company || actor.role !== "admin"))
      return fail("NOT_FOUND", "AvowPrint signing request not found.");
    if (row.snapshot.source.manifest.kind === "total_loss") await assertAvowApplicationAccess(permissions, actor, "claims");
    return row;
  }
  async function authorizedReminderOwner(repo: AvowSigningRepository, row: RequestRow): Promise<boolean> {
    if (!permissions) return true; // Explicit injected legacy memory adapters only.
    try {
      let actor = await repo.ownerActor?.(row.ownerUserId);
      if (!actor || actor.id !== row.ownerUserId) return false;
      if (await permissions.scope(row.documentId)) {
        actor = await (deps.scheduledActor ?? verifiedScheduledCompanyActor)(actor);
        if (!actor || actor.id !== row.ownerUserId || (actor as AvowActor & { avowGoogleVerified?: true }).avowGoogleVerified !== true) return false;
      }
      await requestAccess(actor, row, "write");
      return true;
    } catch { return false; } // Revocation or unavailable policy cannot send.
  }
  async function addEvent(
    repo: AvowSigningRepository,
    requestId: string,
    type: string,
    description: string,
    recipientId?: string,
    ip?: string | null
  ) {
    await repo.insertEvent({
      id: deps.id(),
      requestId,
      type,
      description,
      occurredAt: deps.now(),
      recipientId: recipientId ?? null,
      ip: ip ?? null,
    });
  }
  async function owned(
    repo: AvowSigningRepository,
    id: string,
    actor: AvowActor,
    lock = false
  ) {
    const row = await repo.request(id, lock);
    if (!row) return fail("NOT_FOUND", "AvowPrint signing request not found.");
    return requestAccess(actor, row, "write");
  }
  function decryptSmall(
    encoded: string,
    id: string,
    hash: string,
    size: number
  ) {
    return decryptAvowBytes(
      Buffer.from(encoded, "base64"),
      id,
      deps.secret(),
      hash,
      size
    );
  }
  function keyMaterial(key: KeyRow): { p12: Buffer; passphrase: string } {
    try {
      const value = JSON.parse(
        decryptSmall(
          key.encrypted,
          key.id,
          key.materialSha256,
          key.materialSize
        ).toString()
      );
      if (typeof value.p12 !== "string" || typeof value.passphrase !== "string")
        throw new Error();
      return {
        p12: Buffer.from(value.p12, "base64"),
        passphrase: value.passphrase,
      };
    } catch {
      return fail(
        "PRECONDITION_FAILED",
        "Native seal key is unavailable or cannot be decrypted with the stable application master secret."
      );
    }
  }
  async function readiness(context: AvowContext): Promise<AvowNativeReadiness> {
    const actor = assertNativeAvowActor(context);
    await assertAvowApplicationAccess(permissions, actor);
    const reasons: string[] = [];
    let key: KeyRow | undefined;
    let sealReady = false;
    let repo: AvowSigningRepository | undefined;
    try {
      repo = await deps.repository();
      key = await repo.key();
      if (!key)
        reasons.push(
          "Explicit native administrator seal initialization is required."
        );
      else if (key.expiresAt <= deps.now())
        reasons.push("The native document-seal certificate has expired.");
      else {
        keyMaterial(key);
        sealReady = true;
      }
    } catch {
      reasons.push(
        "Native signing persistence or encrypted seal material is unavailable."
      );
    }
    let completionCopyEmail: string | null = null;
    try {
      // Match Send's server-account lookup, never client identity fields, the
      // shared notification From mailbox, or a document-owner fallback.
      const email = await repo?.ownerEmail(actor.id);
      if (email && z.string().email().safeParse(email).success)
        completionCopyEmail = email;
    } catch {
      /* account lookup failures expose no provider details or credentials */
    }
    const completionCopyReady = completionCopyEmail !== null;
    if (!completionCopyReady) reasons.push(COMPLETION_COPY_ACCOUNT_REASON);
    let sender = {
      ready: false,
      email: null as string | null,
      reason: "Notification sender is unavailable.",
    };
    try {
      sender = { ...sender, ...(await deps.notificationReadiness()) };
    } catch {
      /* no provider details or credentials exposed */
    }
    if (!sender.ready)
      reasons.push(
        sender.reason || "Connect the application's Gmail notification sender."
      );
    try {
      deps.origin();
      encryptAvowBytes(
        Buffer.from("readiness"),
        "avow-readiness",
        deps.secret()
      );
    } catch {
      sealReady = false;
      reasons.push(
        "A valid HTTPS public origin and stable application encryption master are required."
      );
    }
    return {
      // Keep infrastructure readiness compatible with existing requests and
      // delivery recovery. New Send separately validates and freezes the account
      // email inside its transaction; this notice never replaces that check.
      enabled: sealReady && sender.ready,
      sealReady,
      senderReady: sender.ready,
      reasons,
      trust: key?.trust ?? null,
      certificateFingerprint: key?.fingerprint ?? null,
      senderEmail: sender.email,
      completionCopyEmail,
      completionCopyReady,
      ...(key ? { certificateUrl: "/api/avowprint/seal/certificate" } : {}),
    };
  }
  function resendBlocked(row: RequestRow, recipient: RecipientRow, delivery: DeliveryRow | undefined, rr: RecipientRow[], ss: SubmissionRow[], at = deps.now()) {
    if (row.status !== "active" || row.expiresAt <= at) return "Only an active, unexpired signing request can be resent.";
    if (recipient.signer.role !== "signer") return "Copy recipients are not signers.";
    if (recipient.signer.status === "signed" || recipient.signer.signedAt != null || ss.some(s => s.recipientId === recipient.recipientId)) return "Already signed. Corrections require a new version and fresh signatures.";
    if (recipient.revokedAt || recipient.signer.declinedAt) return "This signer link was revoked or declined.";
    if (!eligible(row, rr).includes(recipient.recipientId) || !["invited", "viewed"].includes(recipient.signer.status)) return "This signer is waiting for an earlier signer or stage.";
    if (!delivery || delivery.status === "pending") return "Invitation delivery is pending. Refresh before resending.";
    if (delivery.status === "uncertain") return "Email acceptance is uncertain. Resend is blocked; review sender mail history before taking further action.";
    if (delivery.status === "accepted" && delivery.lastAttemptAt != null && at - delivery.lastAttemptAt < 60_000) return "Wait one minute after the last accepted invitation, then refresh before resending.";
    return null;
  }
  function correctionBlocked(row: RequestRow, recipient: RecipientRow, delivery: DeliveryRow | undefined, rr: RecipientRow[], ss: SubmissionRow[]) {
    if (row.status !== "active" || row.expiresAt <= deps.now()) return "Only an active, unexpired signing request can be corrected.";
    if (recipient.signer.role !== "signer") return "Copy recipients are not signers.";
    if (recipient.signer.status === "signed" || recipient.signer.signedAt != null || ss.some(s => s.recipientId === recipient.recipientId)) return "Already signed. Corrections require a new version and fresh signatures.";
    if (recipient.revokedAt != null || recipient.signer.declinedAt != null) return "This signer link was revoked or declined.";
    if (recipient.signer.status === "waiting") {
      // Future stages have no outbox entry. Never reset a pending or ambiguous
      // delivery, or repair inconsistent routing state through this mutation.
      if (delivery || eligible(row, rr).includes(recipient.recipientId)) return "This waiting signer's invitation state changed. Refresh signing history before correcting.";
      return null;
    }
    return resendBlocked(row, recipient, delivery, rr, ss);
  }
  async function requestDto(
    repo: AvowSigningRepository,
    row: RequestRow,
    actor?: AvowActor
  ): Promise<
    AvowRequest & { ownerUserId: number; readOnly: boolean; canWrite: boolean }
  > {
    const [rr, ee, kk, dd, ss] = await Promise.all([
      repo.recipients(row.id),
      repo.events(row.id),
      repo.key(row.keyId),
      repo.deliveries(row.id),
      repo.submissions(row.id),
    ]);
    // Before the additive migration/launch, original signing reads stay usable.
    // Once enabled, database failures must surface rather than hide schedules.
    let reminders: AvowSigningReminderRow[] = [];
    if (repo.reminders) {
      try {
        reminders = await repo.reminders(row.id);
      } catch (error) {
        if ((deps.reminders?.deployed ?? avowReminderDeploymentReady)())
          throw error;
      }
    }
    const company = !!permissions && (await permissions.scope(row.documentId));
    if (actor) await permissions?.resource(actor, row.documentId, "read");
    const canWrite =
      !actor ||
      row.ownerUserId === actor.id ||
      (!company && actor.role === "admin");
    const deliveryProgress = canWrite
      ? (() => {
          const destinations: NonNullable<
            AvowRequest["deliveryProgress"]
          >["destinations"] = [];
          const frozen = row.snapshot.recipients;
          for (const recipient of frozen) {
            const current = rr.find(r => r.recipientId === recipient.id);
            const invitation = dd.find(
              d => d.recipientId === recipient.id && d.kind === "invitation"
            );
            // Future signing stages and copy-only recipients have no invitation
            // outbox row. Do not fabricate a failed/pending email for them.
            if (invitation) {
              destinations.push({
                recipientId: recipient.id,
                kind: "invitation",
                status: invitation?.status ?? "pending",
                attempts: invitation?.attempts ?? 0,
                ...(invitation?.lastAttemptAt != null
                  ? { lastAttemptAt: invitation.lastAttemptAt }
                  : {}),
                email: current?.signer.email ?? recipient.email,
                ...((current?.signer.name ?? recipient.name)
                  ? { name: current?.signer.name ?? recipient.name }
                  : {}),
              });
            }
            const completion = dd.find(
              d => d.recipientId === recipient.id && d.kind === "completion"
            );
            if (completion)
              destinations.push({
                recipientId: recipient.id,
                kind: "completion",
                status: completion.status,
                attempts: completion.attempts,
                ...(completion.lastAttemptAt != null
                  ? { lastAttemptAt: completion.lastAttemptAt }
                  : {}),
                email: current?.signer.email ?? recipient.email,
                ...((current?.signer.name ?? recipient.name)
                  ? { name: current?.signer.name ?? recipient.name }
                  : {}),
              });
          }
          const sender = dd.find(
            d => d.recipientId === "sender" && d.kind === "sender_completion"
          );
          if (sender)
            destinations.push({
              recipientId: "sender",
              kind: "sender_completion",
              status: sender.status,
              attempts: sender.attempts,
              ...(sender.lastAttemptAt != null
                ? { lastAttemptAt: sender.lastAttemptAt }
                : {}),
              email: row.snapshot.senderEmail,
            });
          const active = eligible(row, rr);
          const runnable = destinations.some(d => {
            if (d.status !== "pending" && d.status !== "failed") return false;
            if (d.kind === "invitation")
              return (
                row.status === "active" &&
                row.expiresAt > deps.now() &&
                active.includes(d.recipientId) &&
                !rr.find(r => r.recipientId === d.recipientId)?.revokedAt
              );
            if (row.status !== "completed") return false;
            if (d.kind === "sender_completion") return !!row.snapshot.senderEmail;
            const recipient = rr.find(candidate => candidate.recipientId === d.recipientId);
            return !!recipient && recipient.revokedAt == null;
          });
          const signers = frozen.filter(r => r.role === "signer");
          const immutableEvidence =
            signers.length > 0 &&
            signers.every(r => ss.some(s => s.recipientId === r.id));
          const awaitingCompletion =
            immutableEvidence &&
            row.status !== "completed" &&
            !["declined", "voided"].includes(row.status);
          const completionRecoverable = awaitingCompletion && hasValidCompletionEvidence(row, rr, ss);
          const oversized =
            row.completed?.size != null &&
            row.completed.size > RENTAL_GMAIL_MAX_PDF_BYTES &&
            destinations.some(
              d => d.kind !== "invitation" && d.status === "failed"
            );
          return {
            destinations,
            canRetry: !oversized && (runnable || completionRecoverable),
            awaitingCompletion,
            ...(oversized
              ? {
                  blockedReason:
                    "The completed PDF exceeds the 20 MB email attachment limit. Download the retained completed PDF from this file.",
                }
              : awaitingCompletion && !completionRecoverable ? { blockedReason: "Saved signing evidence cannot be finalized for this request. Retained signatures are unchanged; review the signing history before creating a new version." } : {}),
          };
        })()
      : undefined;
    return {
      ownerUserId: row.ownerUserId,
      readOnly: !canWrite,
      canWrite,
      id: row.id,
      documentId: row.documentId,
      avowId: row.snapshot.avowId,
      title: row.snapshot.title,
      claimNumber: row.snapshot.claimNumber,
      versionId: row.versionId,
      versionNumber: row.snapshot.source.number,
      sourceSha256: row.snapshot.source.sha256,
      status: row.status,
      routing: row.snapshot.routing,
      recipients: row.snapshot.recipients.map(r => {
        const recipient = rr.find(s => s.recipientId === r.id)!;
        const delivery = dd.find(
          d => d.recipientId === r.id && d.kind === "invitation"
        );
        const reason = canWrite
          ? resendBlocked(row, recipient, delivery, rr, ss)
          : "Only the sender can manage this company file.";
        const correctionReason = canWrite
          ? correctionBlocked(row, recipient, delivery, rr, ss)
          : "Only the sender can manage this company file.";
        const reminder = reminders.find(m => m.recipientId === r.id);
        return {
          ...clone(recipient.signer),
          ...(reminder
            ? {
                reminder: {
                  id: reminder.id,
                  status: reminder.status,
                  repeatDays: reminder.repeatDays,
                  ...(reminder.nextAt != null
                    ? { nextAt: reminder.nextAt }
                    : {}),
                },
              }
            : {}),
          resend: {
            allowed: !reason,
            invitationAttempts: delivery?.attempts ?? 0,
            ...(reason ? { reason } : {}),
          },
          correction: {
            allowed: !correctionReason,
            invitationAttempts: delivery?.attempts ?? 0,
            ...(correctionReason ? { reason: correctionReason } : {}),
          },
        };
      }),
      fields: clone(row.snapshot.fields),
      events: ee.map(publicAvowEvent),
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      ...(row.completedAt != null ? { completedAt: row.completedAt } : {}),
      ...(row.completed
        ? {
            completedUrl: `/api/avowprint/requests/${row.id}/completed`,
            completedSha256: row.completed.sha256,
          }
        : {}),
      ...(row.audit
        ? { auditUrl: `/api/avowprint/requests/${row.id}/audit` }
        : {}),
      ...(row.certificateFingerprint
        ? { certificateFingerprint: row.certificateFingerprint }
        : {}),
      trust: kk?.trust ?? "self-issued",
      nextRecipientIds: eligible(row, rr),
      ...(deliveryProgress ? { deliveryProgress } : {}),
    };
  }
  async function publicDto(
    repo: AvowSigningRepository,
    row: RequestRow,
    recipient: RecipientRow
  ): Promise<AvowPublicRequest> {
    const rr = await repo.recipients(row.id);
    const active = eligible(row, rr);
    const signer = recipient.signer;
    const key = await repo.key(row.keyId);
    return {
      id: row.id,
      avowId: row.snapshot.avowId,
      title: row.snapshot.title,
      sourceSha256: row.snapshot.source.sha256,
      status: row.status,
      recipient: {
        id: signer.id,
        name: signer.name,
        email: signer.email,
        status: signer.status,
        ...(signer.signedAt ? { signedAt: signer.signedAt } : {}),
      },
      fields:
        signer.role === "signer"
          ? clone(row.snapshot.fields.filter(f => f.recipientId === signer.id))
          : [],
      canSign:
        signer.role === "signer" &&
        active.includes(signer.id) &&
        !recipient.revokedAt &&
        row.expiresAt > deps.now(),
      waitingFor: active
        .filter(id => id !== signer.id)
        .map(id => rr.find(r => r.recipientId === id)!.signer.name),
      expiresAt: row.expiresAt,
      completed: row.status === "completed",
      consentText: row.snapshot.consent.text,
      trust: key?.trust ?? "self-issued",
    };
  }
  async function resolveToken(
    repo: AvowSigningRepository,
    token: string,
    lock = true
  ) {
    if (!nativeTokenSchema.safeParse({ token }).success) return invalidToken();
    const found = await repo.token(sha256(token));
    if (!found) return invalidToken();
    const row = await repo.request(found.requestId, lock);
    if (!row) return invalidToken();
    // Re-read AFTER locking request: void/decline/revocation may have raced lookup.
    const recipient = (await repo.recipients(row.id)).find(
      r => r.id === found.id
    );
    if (
      !recipient ||
      recipient.tokenHash !== sha256(token) ||
      recipient.revokedAt != null ||
      row.expiresAt <= deps.now() ||
      ["voided", "declined"].includes(row.status)
    )
      return invalidToken();
    return { row, recipient };
  }
  async function readSource(row: RequestRow) {
    const source = row.snapshot.source;
    if (
      source.size <= 0 ||
      source.size > MAX_ARTIFACT_BYTES ||
      !source.storageKey.startsWith(AVOW_PRIVATE_PREFIX)
    )
      return fail(
        "INTERNAL_SERVER_ERROR",
        "Retained source metadata is invalid."
      );
    try {
      return decryptAvowBytes(
        await deps.read(source.storageKey, source.size + 36),
        source.id,
        deps.secret(),
        source.sha256,
        source.size
      );
    } catch {
      return fail(
        "INTERNAL_SERVER_ERROR",
        "The retained original could not be verified. No bytes released."
      );
    }
  }
  async function putArtifact(bytes: Buffer): Promise<AvowStoredArtifact> {
    if (!bytes.length || bytes.length > MAX_ARTIFACT_BYTES)
      return fail(
        "INTERNAL_SERVER_ERROR",
        "Completion artifact exceeds the retained artifact limit."
      );
    const id = deps.id();
    const container = encryptAvowBytes(bytes, id, deps.secret());
    const stored = await deps.put(
      `${AVOW_PRIVATE_PREFIX}${id}.avowenc`,
      container,
      "application/octet-stream"
    );
    if (!stored.key.startsWith(AVOW_PRIVATE_PREFIX))
      return fail(
        "INTERNAL_SERVER_ERROR",
        "Private storage namespace mismatch."
      );
    return { id, key: stored.key, sha256: sha256(bytes), size: bytes.length };
  }
  async function readArtifact(artifact: AvowStoredArtifact) {
    if (
      !artifact.key.startsWith(AVOW_PRIVATE_PREFIX) ||
      artifact.size <= 0 ||
      artifact.size > MAX_ARTIFACT_BYTES
    )
      return fail("INTERNAL_SERVER_ERROR", "Invalid retained artifact.");
    try {
      return decryptAvowBytes(
        await deps.read(artifact.key, artifact.size + 36),
        artifact.id,
        deps.secret(),
        artifact.sha256,
        artifact.size
      );
    } catch {
      return fail(
        "INTERNAL_SERVER_ERROR",
        "The completed artifact could not be verified. No bytes released."
      );
    }
  }
  async function queueDelivery(
    repo: AvowSigningRepository,
    row: RequestRow,
    recipientId: string,
    kind: DeliveryRow["kind"]
  ) {
    if (
      (await repo.deliveries(row.id)).some(
        d => d.recipientId === recipientId && d.kind === kind
      )
    )
      return;
    await repo.insertDelivery({
      id: deps.id(),
      requestId: row.id,
      recipientId,
      kind,
      status: "pending",
      attempts: 0,
      messageId: null,
      lastAttemptAt: null,
    });
  }
  async function activateStage(repo: AvowSigningRepository, row: RequestRow) {
    const rr = await repo.recipients(row.id);
    for (const id of eligible(row, rr)) {
      const recipient = rr.find(r => r.recipientId === id)!;
      if (recipient.signer.status === "waiting") {
        recipient.signer.status = "invited";
        recipient.signer.invitedAt = deps.now();
        recipient.signer.delivery = "pending";
        await repo.patchRecipient(recipient.id, {
          signer: recipient.signer,
          revokedAt: recipient.revokedAt,
        });
      }
      await queueDelivery(repo, row, id, "invitation");
    }
  }
  async function flushDeliveries(
    requestId: string,
    onlyDeliveryId?: string,
    reminderClaim?: {
      taskUid: string;
      id: string;
      revision: number;
      attempts: number;
    },
    nativeActor?: AvowActor
  ) {
    const repo = await deps.repository();
    const candidates = (await repo.deliveries(requestId)).filter(
      d =>
        (!onlyDeliveryId || d.id === onlyDeliveryId) &&
        (!reminderClaim || d.attempts === reminderClaim.attempts) &&
        (d.status === "pending" || d.status === "failed")
    );
    for (const candidate of candidates) {
      // Commit a conservative uncertain marker BEFORE network. A worker crash or
      // commit loss after Gmail acceptance must never result in blind resend.
      let job: any;
      try {
        job = await repo.transaction(async tx => {
          const row = await tx.request(requestId, true);
          if (!row || ["voided", "declined"].includes(row.status)) return null;
          if (nativeActor) await requestAccess(nativeActor, row, "write");
          if (reminderClaim) {
            const reminder = await tx.reminderByTaskUid?.(
              reminderClaim.taskUid
            );
            if (
              !reminder ||
              reminder.requestId !== requestId ||
              reminder.id !== reminderClaim.id ||
              reminder.revision !== reminderClaim.revision ||
              reminder.status !== "paused"
            )
              return null;
            if (!(await authorizedReminderOwner(tx, row))) return null;
          }
          const delivery = (await tx.deliveries(requestId)).find(
            d => d.id === candidate.id
          );
          if (
            !delivery ||
            delivery.attempts !== candidate.attempts ||
            !["pending", "failed"].includes(delivery.status)
          )
            return null;
          const recipient = (await tx.recipients(requestId)).find(
            r => r.recipientId === delivery.recipientId
          );
          if (
            reminderClaim &&
            (!recipient ||
              recipient.signer.role !== "signer" ||
              !["invited", "viewed"].includes(recipient.signer.status) ||
              recipient.signer.declinedAt != null ||
              (await tx.submissions(requestId)).some(
                s => s.recipientId === delivery.recipientId
              ))
          )
            return null;
          if (
            delivery.kind === "invitation" &&
            (!recipient ||
              recipient.revokedAt ||
              row.expiresAt <= deps.now() ||
              !eligible(row, await tx.recipients(requestId)).includes(
                delivery.recipientId
              ))
          )
            return null;
          if (delivery.kind !== "invitation" && row.status !== "completed")
            return null;
          // Only the persisted document registry selects company email links.
          // Request hosts and principals never choose a document's application.
          const company =
            !!permissions && (await permissions.scope(row.documentId));
          const origin = company ? AVOW_WORKSPACE_ORIGIN : deps.origin();
          let to: string;
          let actionUrl: string;
          if (delivery.kind === "sender_completion") {
            to = row.snapshot.senderEmail;
            const id = encodeURIComponent(row.documentId);
            actionUrl = company
              ? `${origin}/avowprint/workspace/${id}`
              : row.snapshot.source.manifest.kind === "total_loss"
                ? `${origin}/doc-generator?tab=tl-settlement&file=${id}`
                : `${origin}/avowprint/${id}`;
          } else {
            if (!recipient || recipient.revokedAt) return null;
            const token = decryptSmall(
              recipient.tokenEncrypted,
              `token:${recipient.id}`,
              recipient.tokenHash,
              43
            ).toString();
            to = recipient.signer.email;
            actionUrl = `${origin}/avowprint/sign#token=${token}`;
          }
          await tx.patchDelivery(delivery.id, {
            status: "uncertain",
            attempts: delivery.attempts + 1,
            lastAttemptAt: deps.now(),
          });
          await addEvent(
            tx,
            row.id,
            "notification_attempt",
            "Gmail API notification attempt started; acceptance or inbox delivery is not yet established.",
            delivery.recipientId === "sender" ? undefined : delivery.recipientId
          );
          return {
            delivery,
            recipient,
            to,
            title: row.snapshot.title,
            emailInput: {
              kind: delivery.kind,
              documentKind:
                row.snapshot.source.manifest.kind === "total_loss"
                  ? ("tl_packet" as const)
                  : ("standalone" as const),
              title: row.snapshot.title,
              avowId: row.snapshot.avowId,
              claimNumber: row.snapshot.claimNumber ?? undefined,
              recipientName:
                delivery.kind === "sender_completion"
                  ? undefined
                  : recipient?.signer.name,
              actionUrl,
              expiresAt:
                delivery.kind === "sender_completion"
                  ? undefined
                  : row.expiresAt,
              // The requesting account email was resolved and frozen at send time.
              // Do not pair a different document signatory's name with this address.
              handlerEmail: row.snapshot.senderEmail,
              copyOnly: recipient?.signer.role === "cc",
            },
            isCompletion: delivery.kind !== "invitation",
            completed: row.completed,
            filename: `AvowPrint-${row.snapshot.avowId.replace(/[^A-Za-z0-9_-]/g, "_")}-completed.pdf`,
          };
        });
      } catch {
        try {
          await repo.transaction(async tx => {
            const current = await tx.request(requestId, true);
            const delivery = (await tx.deliveries(requestId)).find(
              d =>
                d.id === candidate.id &&
                d.attempts === candidate.attempts &&
                (d.status === "pending" || d.status === "failed")
            );
            if (!current || !delivery || ["voided", "declined"].includes(current.status)) return;
            if (nativeActor) await requestAccess(nativeActor, current, "write");
            if (reminderClaim) {
              const reminder = await tx.reminderByTaskUid?.(reminderClaim.taskUid);
              if (!reminder || reminder.id !== reminderClaim.id || reminder.revision !== reminderClaim.revision || reminder.status !== "paused" || !await authorizedReminderOwner(tx, current)) return;
            }
            await tx.patchDelivery(delivery.id, {
              status: "failed",
              lastAttemptAt: deps.now(),
            });
            await addEvent(
              tx,
              requestId,
              "notification_failed",
              "Notification could not be prepared for this destination. Review this delivery and correct the addressed recipient if needed.",
              delivery.recipientId === "sender"
                ? undefined
                : delivery.recipientId
            );
          });
        } catch {
          /* persistence is retried by the owner */
        }
        continue;
      }
      if (!job) continue;
      let status: DeliveryRow["status"] = "accepted";
      let messageId: string | null = null;
      let preparationError: string | undefined;
      try {
        let pdfAttachment: AvowNotificationInput["pdfAttachment"];
        if (job.isCompletion) {
          preparationError =
            "The retained completed PDF could not be verified for email. No attachment email was sent; the saved signing evidence is unchanged.";
          if (!job.completed) throw new Error("Missing retained completion");
          if (job.completed.size > RENTAL_GMAIL_MAX_PDF_BYTES) {
            preparationError =
              "The completed PDF exceeds the 20 MB email attachment limit. No attachment email was sent; download the retained completed PDF from this file.";
            throw new Error("Completion exceeds attachment limit");
          }
          // Authenticate/decrypt the persisted FINAL artifact, never regenerate,
          // append, optimize or re-save a digitally sealed PDF for email.
          const bytes = await readArtifact(job.completed);
          pdfAttachment = { filename: job.filename, bytes };
          preparationError = undefined;
        }
        const email = buildAvowprintEmail(job.emailInput);
        if (reminderClaim || nativeActor) {
          const authorized = await repo.transaction(async tx => {
            const current = await tx.request(requestId, true);
            if (!current) return false;
            if (reminderClaim) {
              const reminder = await tx.reminderByTaskUid?.(
                reminderClaim.taskUid
              );
              if (
                !reminder ||
                reminder.requestId !== requestId ||
                reminder.id !== reminderClaim.id ||
                reminder.revision !== reminderClaim.revision ||
                reminder.status !== "paused" ||
                !(await authorizedReminderOwner(tx, current))
              )
                return false;
            }
            if (nativeActor) await requestAccess(nativeActor, current, "write");
            return true;
          });
          if (!authorized)
            throw new Error("Current send authorization unavailable");
        }
        const result = await deps.notify({
          to: job.to,
          subject: avowSigningEmailSubject(job.title),
          text: email.text,
          html: email.html,
          ...(pdfAttachment ? { pdfAttachment } : {}),
        });
        if (!result.messageId)
          throw Object.assign(new Error("Unconfirmed acceptance"), {
            deliveryUncertain: true,
          });
        messageId = result.messageId.slice(0, 256);
      } catch (error) {
        status =
          (error as { deliveryUncertain?: boolean } | null)
            ?.deliveryUncertain === true
            ? "uncertain"
            : "failed";
      }
      try {
        await repo.transaction(async tx => {
          const row = await tx.request(requestId, true);
          if (!row) return;
          await tx.patchDelivery(job.delivery.id, { status, messageId });
          const recipient = (await tx.recipients(requestId)).find(
            r => r.recipientId === job.delivery.recipientId
          );
          if (recipient) {
            const signer = clone(recipient.signer);
            signer.delivery = status === "uncertain" ? "pending" : status;
            if (status === "accepted") delete signer.deliveryError;
            else
              signer.deliveryError =
                status === "uncertain"
                  ? "Gmail acceptance is uncertain. No automatic resend; review sender mail history before any new invitation."
                  : (preparationError ??
                    "Gmail rejected the notification before acceptance. Retry is available.");
            await tx.patchRecipient(recipient.id, {
              signer,
              revokedAt: recipient.revokedAt,
            });
          }
          await addEvent(
            tx,
            requestId,
            status === "accepted"
              ? "notification_accepted"
              : status === "failed"
                ? "notification_failed"
                : "notification_uncertain",
            status === "accepted"
              ? "Gmail API accepted the notification; this is not confirmation of inbox delivery."
              : status === "failed"
                ? (preparationError ??
                  "Notification failed before Gmail API acceptance; pending/failed delivery can be retried.")
                : "Notification acceptance is uncertain; automatic resend is blocked to avoid duplicate delivery.",
            recipient?.recipientId
          );
        });
      } catch {
        try {
          await repo.transaction(async tx => {
            const current = await tx.request(requestId, true);
            const delivery = (await tx.deliveries(requestId)).find(
              d => d.id === job.delivery.id
            );
            if (!current || !delivery || delivery.status !== "uncertain")
              return;
            await tx.patchDelivery(delivery.id, {
              status: "uncertain",
              messageId,
            });
            await addEvent(
              tx,
              requestId,
              "notification_uncertain",
              "Notification outcome could not be committed after the provider call; automatic resend is blocked.",
              delivery.recipientId === "sender"
                ? undefined
                : delivery.recipientId
            );
          });
        } catch {
          /* leave the marker untouched when persistence is unavailable */
        }
      }
    }
  }
  function hasValidCompletionEvidence(row: RequestRow, rr: RecipientRow[], ss: SubmissionRow[]) {
    const signers = row.snapshot.recipients.filter(recipient => recipient.role === "signer");
    return signers.length > 0 && ss.length === signers.length && signers.every(signer => {
      const recipient = rr.find(candidate => candidate.recipientId === signer.id);
      const submission = ss.find(candidate => candidate.recipientId === signer.id);
      const evidence = submission?.evidence;
      return !!recipient && recipient.revokedAt == null && !!submission &&
        Number.isFinite(submission.signedAt) && submission.signedAt < row.expiresAt &&
        evidence?.signedAt === submission.signedAt && evidence.sourceSha256 === row.snapshot.source.sha256 &&
        evidence.consent?.sha256 === row.snapshot.consent.sha256 && evidence.consent.text === row.snapshot.consent.text && evidence.consent.version === row.snapshot.consent.version;
    });
  }
  async function finalize(requestId: string, nativeActor?: AvowActor) {
    const repo = await deps.repository();
    await repo.transaction(async tx => {
      const row = await tx.request(requestId, true);
      if (row && nativeActor) await requestAccess(nativeActor, row, "write");
      if (!row || !["active", "completing"].includes(row.status)) return;
      const rr = await tx.recipients(row.id);
      const ss = await tx.submissions(row.id);
      // Expiry blocks new signatures, not recovery of valid evidence captured
      // before expiry. Never complete with missing, late or mismatched evidence.
      if (!hasValidCompletionEvidence(row, rr, ss)) return;
      // Request-row lock held through sealing/storage: concurrent submissions and
      // retry calls cannot create a second completion. Evidence committed earlier.
      await tx.patchRequest(row.id, { status: "completing" });
      let retained: {
        completed: AvowStoredArtifact;
        audit: AvowStoredArtifact;
        completedAt: number;
        completionEvent: EventRow;
        fingerprint: string;
      };
      try {
        assertAvowSignatureAppearance(row.snapshot.signatureAppearance);
        const key = await tx.key(row.keyId);
        if (!key || key.expiresAt <= deps.now())
          fail(
            "PRECONDITION_FAILED",
            "Native seal certificate is unavailable or expired."
          );
        const material = keyMaterial(key!);
        const original = await readSource(row);
        const completedAt = deps.now();
        const ee = await tx.events(row.id);
        const completionEvent: EventRow = {
          id: deps.id(),
          requestId: row.id,
          type: "completed",
          description:
            "All required immutable electronic signature records assembled with the completion certificate before the final document seal.",
          occurredAt: completedAt,
          recipientId: null,
          ip: null,
        };
        const completionRecipients = row.snapshot.recipients.map(r => {
          const evidence = ss.find(s => s.recipientId === r.id)?.evidence;
          const signer = rr.find(x => x.recipientId === r.id)!.signer;
          return {
            id: r.id,
            // Corrections never change frozen snapshot/source or signed rows.
            // The effective identity is bound before this recipient can submit.
            name: signer.name,
            email: signer.email,
            role: r.role,
            authentication: "email-link-possession",
            ...(signer.authenticatedAt
              ? { authenticatedAt: signer.authenticatedAt }
              : {}),
            ...(evidence
              ? {
                  consentedAt: evidence.consentedAt,
                  signedAt: evidence.signedAt,
                  ip: evidence.ip ?? undefined,
                  timeZone: evidence.timeZone.slice(0, 80),
                }
              : {}),
          };
        });
        const output = await deps.assemble({
          original,
          avowId: row.snapshot.avowId,
          signatureAppearance: row.snapshot.signatureAppearance,
          consent: clone(row.snapshot.consent),
          title: row.snapshot.title,
          sourceSha256: row.snapshot.source.sha256,
          completedAt,
          recipients: completionRecipients.map(r => ({
            ...r,
            authentication: "email-link",
          })),
          fields: clone(row.snapshot.fields),
          submissions: ss.map(s => ({
            recipientId: s.recipientId,
            values: clone(s.evidence.values),
            signedAt: s.signedAt,
            receiptSha256: s.receiptSha256,
          })),
          events: [...ee, completionEvent].map(e => ({
            type: e.type,
            occurredAt: e.occurredAt,
            description: e.description,
          })),
          ...material,
          certificatePem: key!.certificatePem,
          trust: key!.trust,
        });
        const bytes = Buffer.from(output.bytes);
        if (
          sha256(bytes) !== output.sha256 ||
          output.certificateFingerprint !== key!.fingerprint
        )
          throw new Error("Completion verification failed");
        // Never load/rewrite/merge this output. Exact returned sealed bytes retained.
        const completed = await putArtifact(bytes);
        const auditBytes = Buffer.from(
          JSON.stringify(
            {
              format: "avowprint-native-audit-v1",
              requestId: row.id,
              documentId: row.documentId,
              avowId: row.snapshot.avowId,
              signatureAppearance: row.snapshot.signatureAppearance,
              title: row.snapshot.title,
              source: {
                versionId: row.versionId,
                sha256: row.snapshot.source.sha256,
                size: row.snapshot.source.size,
                pages: row.snapshot.source.pages,
              },
              routing: row.snapshot.routing,
              recipients: completionRecipients,
              fields: row.snapshot.fields,
              consent: row.snapshot.consent,
              submissions: ss.map(s => ({
                id: s.id,
                recipientId: s.recipientId,
                evidence: s.evidence,
                receiptSha256: s.receiptSha256,
              })),
              events: [...ee, completionEvent].map(publicAvowEvent),
              completedAt,
              completedSha256: completed.sha256,
              certificateFingerprint: key!.fingerprint,
              certificatePem: key!.certificatePem,
              trust: key!.trust,
              trustNotice:
                "The self-issued organizational document seal establishes integrity, not public Adobe trust, independent identity verification or an individual PKI signature. Email-link possession is the recorded access authentication. Client timezone labels are unverified. Application audit is not WORM storage.",
            },
            null,
            2
          )
        );
        const audit = await putArtifact(auditBytes);
        retained = {
          completed,
          audit,
          completedAt,
          completionEvent,
          fingerprint: key!.fingerprint,
        };
      } catch {
        // No evidence deletion/overwrite. Next exact duplicate submit or explicit
        // owner retryDelivery will attempt final assembly again from originals.
        // All valid signatures are already retained. Keep the visible finalizing
        // state instead of falsely requesting more signatures or hiding at expiry.
        await addEvent(
          tx,
          row.id,
          "completion_failed",
          "Final assembly or private retention failed. All signed evidence is retained unchanged; retry completion safely."
        );
        return;
      }
      // Persistence failures must escape and roll back this transaction. Never
      // catch a partial completion/outbox write and reset status to active.
      await tx.patchRequest(row.id, {
        status: "completed",
        completedAt: retained.completedAt,
        completed: retained.completed,
        audit: retained.audit,
        certificateFingerprint: retained.fingerprint,
      });
      await tx.insertEvent(retained.completionEvent);
      const completionRecipients = new Set((row.snapshot as TLHandlerCopySnapshot).tlHandlerCopiesVersion === 1
        ? tlHandlerCompletionRecipientIds(row.snapshot.source.manifest.draft, row.snapshot.senderEmail,
          rr.map(recipient => ({ id: recipient.recipientId, email: recipient.signer.email })),
          (row.snapshot as TLHandlerCopySnapshot).tlHandlerCopyEmail)
        : rr.map(recipient => recipient.recipientId));
      for (const recipient of rr)
        if (completionRecipients.has(recipient.recipientId))
          await queueDelivery(tx, row, recipient.recipientId, "completion");
      await queueDelivery(tx, row, "sender", "sender_completion");
    });
  }
  function submissionValues(
    row: RequestRow,
    recipient: RecipientRow,
    input: AvowNativeSubmission,
    now: number
  ) {
    const fields = row.snapshot.fields.filter(
      f => f.recipientId === recipient.recipientId
    );
    if (Object.keys(input.values).some(id => !fields.some(f => f.id === id)))
      return fail(
        "BAD_REQUEST",
        "Values must match only this signer's assigned frozen fields."
      );
    const values: Record<string, string | boolean> = {};
    for (const field of fields) {
      const own = Object.hasOwn(input.values, field.id);
      const value = own ? input.values[field.id] : undefined;
      if (field.type === "name" || field.type === "date") {
        const automatic =
          field.type === "name"
            ? recipient.signer.name
            : new Date(now).toISOString().slice(0, 10);
        if (own && value !== automatic)
          return fail(
            "BAD_REQUEST",
            "Automatic identity and UTC date fields cannot be changed."
          );
        values[field.id] = automatic;
        continue;
      }
      if (field.type === "checkbox") {
        if (value !== undefined && typeof value !== "boolean")
          fail("BAD_REQUEST", "Checkbox values must be booleans.");
        if (field.required && value !== true)
          fail("BAD_REQUEST", "Every required checkbox must be checked.");
        if (value !== undefined) values[field.id] = value;
        continue;
      }
      if (
        value !== undefined &&
        (typeof value !== "string" ||
          /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))
      )
        fail("BAD_REQUEST", "Text values must be valid plain text.");
      const string = typeof value === "string" ? value.trim() : "";
      if (field.required && !string)
        fail("BAD_REQUEST", "Complete every required assigned field.");
      // Reserved vector encodings are accepted only for signature fields, with
      // strict bounded parsing BEFORE consent/submission/evidence writes. Parse
      // the original untrimmed value; malformed versions never become typed text.
      if (isAvowDrawnSignature(value)) {
        if (field.type !== "signature") fail("BAD_REQUEST", "Drawn signatures are only accepted in assigned signature fields.");
        try { parseAvowDrawnSignature(value); }
        catch { return fail("BAD_REQUEST", "Draw a valid bounded signature in the signing pad."); }
        values[field.id] = value as string;
        continue;
      }
      if (
        string &&
        (string.startsWith("data:") ||
          /^(?:https?:|\/\/|<svg|<img|file:|blob:)/i.test(string))
      )
        fail(
          "BAD_REQUEST",
          "Enter a typed name or text; image and remote signature inputs are not accepted."
        );
      if (field.type === "signature" && string.length > 256)
        fail(
          "BAD_REQUEST",
          "Typed signature name must be at most 256 characters."
        );
      if (value !== undefined) values[field.id] = string;
    }
    return values;
  }
  const reminderService = createAvowReminderService({
    repository: deps.repository, now: deps.now, id: deps.id,
    actor: assertNativeAvowActor,
    origin: context => assertAvowNativeOrigin(context.req?.headers ?? {}, deps.origin()),
    deployed: deps.reminders?.deployed ?? avowReminderDeploymentReady,
    session: deps.reminders?.session ?? avowReminderSession,
    create: deps.reminders?.create ?? createHeartbeatJob,
    update: deps.reminders?.update ?? updateHeartbeatJob,
    remove: deps.reminders?.remove ?? deleteHeartbeatJob,
    blocked: resendBlocked, dto: requestDto, event: addEvent, flush: flushDeliveries,
    authorize: (actor, row) => requestAccess(actor, row, "write").then(() => undefined),
    authorizedOwner: authorizedReminderOwner,
  });
  return {
    readiness,
    setReminder: reminderService.set,
    cancelReminder: reminderService.cancel,
    reminderHeartbeat: reminderService.sweep,
    async initializeSeal(context: AvowContext, input: { confirm: true }) {
      const actor = assertNativeAvowActor(context);
      await assertAvowApplicationAccess(permissions, actor, "claims");
      if (actor.role !== "admin")
        return fail(
          "FORBIDDEN",
          "Only a native administrator may explicitly initialize the document seal."
        );
      if (input.confirm !== true)
        return fail("BAD_REQUEST", "Explicit confirmation is required.");
      // Validate master before creating a dedicated key. No import-time keygen.
      encryptAvowBytes(
        Buffer.from("seal-setup-check"),
        "seal-setup-check",
        deps.secret()
      );
      const repo = await deps.repository();
      const existing = await repo.key();
      if (!existing) {
        const generated = await deps.makeCertificate({
          commonName:
            "AvowPrint by Whip organizational document seal (self-issued)",
          now: deps.now(),
        });
        const material = Buffer.from(
          JSON.stringify({
            p12: Buffer.from(generated.p12).toString("base64"),
            passphrase: generated.passphrase,
          })
        );
        const row: KeyRow = {
          id: SEAL_KEY_ID,
          encrypted: encryptAvowBytes(
            material,
            SEAL_KEY_ID,
            deps.secret()
          ).toString("base64"),
          materialSha256: sha256(material),
          materialSize: material.length,
          certificatePem: generated.certificatePem,
          fingerprint: generated.fingerprint,
          trust: "self-issued",
          createdAt: deps.now(),
          expiresAt: Number(generated.expiresAt),
          createdByUserId: actor.id,
        };
        try {
          await repo.transaction(async tx => {
            if (!(await tx.key(SEAL_KEY_ID, true))) await tx.insertKey(row);
          });
        } catch {
          if (!(await repo.key()))
            return fail(
              "INTERNAL_SERVER_ERROR",
              "The dedicated seal could not be retained securely. No document was signed."
            );
        }
      }
      return readiness(context);
    },
    async requests(
      context: AvowContext,
      input: { documentId: string }
    ): Promise<(AvowRequest & { ownerUserId: number; readOnly: boolean; canWrite: boolean })[]> {
      const actor = assertNativeAvowActor(context);
      const repo = await deps.repository();
      const doc = await repo.document(input.documentId);
      await documentAccess(actor, doc, "read");
      const result = await Promise.all((await repo.requests(input.documentId)).map(async row => {
        await requestAccess(actor, row, "read");
        const dto = await requestDto(repo, row, actor);
        await permissions?.resource(actor, row.documentId, "read");
        return dto;
      }));
      // A privacy change during a slow history read must also deny empty lists;
      // per-request checks alone do not run when the history has no rows.
      await permissions?.resource(actor, input.documentId, "read");
      return result;
    },
    async send(
      context: AvowContext,
      raw: z.infer<typeof nativeSendSchema>
    ): Promise<AvowRequest> {
      const actor = assertNativeAvowActor(context);
      const input = nativeSendSchema.parse(raw);
      const repo = await deps.repository();
      const id = await repo.transaction(async tx => {
        const doc = await documentAccess(actor, await tx.document(input.id, true), "write");
        // Idempotent duplicate even after source draft changes: it returns the
        // original request only, never adopts newer configuration or dispatches.
        const prior = await tx.forVersion(doc.id, input.versionId);
        if (prior) {
          assertAvowSignatureAppearance(prior.snapshot.signatureAppearance);
          if (
            prior.snapshot.source.sha256 !== input.sha256 ||
            prior.snapshot.source.revision !== input.revision
          )
            fail(
              "CONFLICT",
              "The previously sent request does not match this frozen version."
            );
          return prior.id;
        }
        const source = await tx.version(input.versionId, true);
        assertCurrentVersion(doc, source, input);
        const ready = await readiness(context);
        if (!ready.enabled)
          return fail("PRECONDITION_FAILED", ready.reasons.join(" "));
        const key = await tx.key();
        if (!key || key.expiresAt <= deps.now())
          return fail(
            "PRECONDITION_FAILED",
            "Initialize the native document-seal certificate first."
          );
        // MySQL JSON normalizes key order, so a legacy JSON.stringify manifest
        // digest cannot safely be recomputed after persistence. The immutable
        // source row/hash is authoritative; compare semantic snapshot to the
        // locked source metadata and draft instead of trusting key order.
        if (
          !source ||
          source.manifest.title !== doc.title ||
          source.manifest.claimNumber !== doc.claimNumber ||
          source.manifest.kind !== doc.kind ||
          source.manifest.sourceRevision !== source.revision - 1
        )
          return fail(
            "CONFLICT",
            "Frozen preview manifest does not match the locked source document."
          );
        const parsedDraft = workspaceDraftSchema.safeParse(source.manifest.draft);
        if (!parsedDraft.success)
          return fail("BAD_REQUEST", `${avowDraftValidationMessage(parsedDraft.error)} Generate and review a fresh preview. No invitations were sent.`);
        const draft = parsedDraft.data;
        if (canonical(draft) !== canonical(doc.draft))
          return fail(
            "CONFLICT",
            "The signing configuration no longer matches the frozen preview."
          );
        const errors = validateSigningFields(
          draft.recipients,
          draft.fields,
          source.pages
        );
        errors.push(...validateTLRequiredSigning(draft, source.manifest.suggestedFields ?? [], source.pages));
        if (errors.length) return fail("BAD_REQUEST", errors.join(" "));
        validateRectangles(draft.fields);
        // New TL requests need the durable proof created only by an explicit
        // final generate. Existing sent versions returned above are untouched.
        if (doc.kind === "total_loss" && !hasValidTLFieldCheckpoint(source))
          return fail("BAD_REQUEST", "Complete Step 2 Place fields, then Save fields & generate final preview and review that version. No invitations were sent.");
        // Resolve the authenticated requester from server storage, not a browser
        // address or the shared From mailbox. Document ownership/ACL stays intact.
        const senderEmail = await tx.ownerEmail(actor.id);
        if (!senderEmail || !z.string().email().safeParse(senderEmail).success)
          return fail(
            "PRECONDITION_FAILED",
            COMPLETION_COPY_ACCOUNT_REASON
          );
        // New TL sends must already contain the reviewed approved-handler copy,
        // or address that handler as a signer/manual copy/requester. Never add a
        // hidden recipient after preview; prior sent-version replay stays above.
        const handlerCopyErrors = validateTLHandlerCopy(draft, senderEmail);
        if (handlerCopyErrors.length)
          return fail("BAD_REQUEST", handlerCopyErrors.join(" "));
        const requestId = deps.id();
        if (!z.string().uuid().safeParse(requestId).success)
          return fail(
            "INTERNAL_SERVER_ERROR",
            "Request identity generation failed."
          );
        const compactAvowId = `AP${Buffer.from(requestId.replace(/-/g, ""), "hex").toString("base64url")}`;
        const row: RequestRow = {
          id: requestId,
          documentId: doc.id,
          versionId: source.id,
          ownerUserId: doc.ownerUserId,
          snapshot: {
            avowId: compactAvowId,
            signatureAppearance: "compact-v2",
            title: source.manifest.title,
            claimNumber: source.manifest.claimNumber,
            source: clone(source),
            recipients: clone(draft.recipients),
            fields: clone(draft.fields),
            routing: draft.routing,
            senderEmail,
            ...(draft.tl ? { tlHandlerCopiesVersion: 1 as const, tlHandlerCopyEmail: normalizeTLApprovedHandler(draft.tl.handlerName)!.email! } : {}),
            consent: {
              version: AVOW_CONSENT_VERSION,
              text: AVOW_CONSENT,
              sha256: sha256(AVOW_CONSENT),
            },
          },
          status: "active",
          keyId: key.id,
          createdAt: deps.now(),
          expiresAt: deps.now() + 30 * 24 * 60 * 60 * 1000,
          completedAt: null,
          completed: null,
          audit: null,
          certificateFingerprint: null,
        };
        const original = await readSource(row);
        try {
          await deps.validatePdf(original);
        } catch {
          return fail(
            "BAD_REQUEST",
            "This PDF is unsupported for native signing: encrypted, active, previously signed, malformed or rotated inputs must be replaced with a reviewed static original." + (doc.kind === "total_loss" ? " Generate a fresh Total Loss preview with the updated generator, review every page, and send that new version. The saved preview was not modified and no invitations were sent." : "")
          );
        }
        // Geometry is in document coordinates. Reject stamp/text overflow before
        // invitations rather than collecting signatures that cannot be rendered.
        const { PDFDocument } = await import("pdf-lib");
        const pdf = await PDFDocument.load(original, { updateMetadata: false });
        // A completion certificate is mandatory. Do not collect signatures on a
        // new source that leaves insufficient room for its continuation pages.
        const { AVOW_SEAL_MAX_PAGES, reserveAvowCompletionPages } = await import("./avowprintSeal");
        if (pdf.getPageCount() >= AVOW_SEAL_MAX_PAGES)
          fail("BAD_REQUEST", "The 250-page completion limit includes the Certificate of Completion. Shorten this source, generate and review a new version before sending. No invitations were sent.");
        if (pdf.getPageCount() > 100) {
          let reserved: number;
          try { reserved = await reserveAvowCompletionPages({ avowId: compactAvowId, title: source.manifest.title, recipients: draft.recipients, fields: draft.fields, signatureAppearance: row.snapshot.signatureAppearance, consent: row.snapshot.consent }); }
          catch { return fail("BAD_REQUEST", "The required completion certificate could not fit or render for this source. Shorten the document, review recipient details and generate a new version. No invitations were sent."); }
          if (pdf.getPageCount() + reserved > AVOW_SEAL_MAX_PAGES)
            fail("BAD_REQUEST", `This source needs room for ${reserved} completion certificate pages within the 250-page final limit. Shorten the source, generate and review a new version. No invitations were sent.`);
        }
        for (const f of draft.fields) {
          const page = pdf.getPage(f.page - 1).getCropBox();
          const signatureSizeIssue = getAvowSignatureSizeIssue(f, page);
          if (signatureSizeIssue)
            fail(
              "BAD_REQUEST",
              signatureSizeIssue
            );
          if (f.x + f.width > 100 || f.y + f.height > 100)
            fail(
              "BAD_REQUEST",
              "Signing fields must fit fully on the PDF page."
            );
        }
        await tx.insertRequest(row);
        for (const r of draft.recipients) {
          const recipientId = deps.id();
          const token = deps.token();
          nativeTokenSchema.parse({ token });
          await tx.insertRecipient({
            id: recipientId,
            requestId: row.id,
            recipientId: r.id,
            signer: { ...clone(r), status: r.role === "cc" ? "cc" : "waiting" },
            tokenHash: sha256(token),
            tokenEncrypted: encryptAvowBytes(
              Buffer.from(token),
              `token:${recipientId}`,
              deps.secret()
            ).toString("base64"),
            revokedAt: null,
          });
        }
        await addEvent(
          tx,
          row.id,
          "sent",
          "Exact frozen preview bytes, source hash, recipient identities, routing, fields and electronic consent text retained for native signing. No identity certification asserted."
        );
        await activateStage(tx, row);
        return row.id;
      });
      await flushDeliveries(id, undefined, undefined, actor);
      return requestDto(repo, await owned(repo, id, actor), actor);
    },
    // A failed opening response may follow a committed view. Recovery must not
    // replay that mutation or create authentication/view/signature evidence.
    async check(
      context: AvowPublicContext,
      raw: { token: string }
    ): Promise<AvowPublicRequest> {
      assertAvowNativeOrigin(context.req?.headers ?? {}, deps.origin());
      rateLimit(context, raw.token);
      const parsed = nativeTokenSchema.safeParse(raw);
      if (!parsed.success) return invalidToken();
      const repo = await deps.repository();
      return repo.transaction(async tx => {
        const { row, recipient } = await resolveToken(tx, parsed.data.token, false);
        return publicDto(tx, row, recipient);
      });
    },
    async open(
      context: AvowPublicContext,
      raw: { token: string }
    ): Promise<AvowPublicRequest> {
      assertAvowNativeOrigin(context.req?.headers ?? {}, deps.origin());
      rateLimit(context, raw.token);
      const parsed = nativeTokenSchema.safeParse(raw);
      if (!parsed.success) return invalidToken();
      const input = parsed.data;
      const repo = await deps.repository();
      return repo.transaction(async tx => {
        const { row, recipient } = await resolveToken(tx, input.token);
        const signer = clone(recipient.signer);
        const now = deps.now();
        if (!signer.authenticatedAt) {
          signer.authenticatedAt = now;
          signer.authenticationResult =
            "email-link-possession (not independent identity)";
          await addEvent(
            tx,
            row.id,
            "access_authenticated",
            "Private email invitation possession validated; no independent identity verification asserted.",
            signer.id,
            accessEvidence(context).ip
          );
        }
        if (!signer.viewedAt) {
          signer.viewedAt = now;
          if (signer.status === "invited") signer.status = "viewed";
          await addEvent(
            tx,
            row.id,
            "viewed",
            "Recipient opened the frozen signing request.",
            signer.id,
            accessEvidence(context).ip
          );
        }
        await tx.patchRecipient(recipient.id, {
          signer,
          revokedAt: recipient.revokedAt,
        });
        return publicDto(tx, row, { ...recipient, signer });
      });
    },
    async submit(
      context: AvowPublicContext,
      raw: AvowNativeSubmission
    ): Promise<AvowPublicRequest> {
      assertAvowNativeOrigin(context.req?.headers ?? {}, deps.origin());
      rateLimit(context, raw.token);
      const input = nativeSubmitSchema.parse(raw);
      const repo = await deps.repository();
      const result = await repo.transaction(async tx => {
        const { row, recipient } = await resolveToken(tx, input.token);
        assertAvowSignatureAppearance(row.snapshot.signatureAppearance);
        if (input.sourceSha256 !== row.snapshot.source.sha256)
          return fail(
            "CONFLICT",
            "Submission does not match the reviewed frozen source PDF."
          );
        if (recipient.signer.role !== "signer")
          return fail(
            "FORBIDDEN",
            "Copy-only recipients cannot submit signing fields."
          );
        const inputSha256 = sha256(
          canonical({
            sourceSha256: input.sourceSha256,
            consent: input.consent,
            values: input.values,
            timeZone: input.timeZone,
          })
        );
        async function captureReceipt(signedRecipient: RecipientRow) {
          const ss = await tx.submissions(row.id);
          const signers = row.snapshot.recipients.filter(r => r.role === "signer");
          const allSignersSubmitted = ss.length === signers.length &&
            signers.every(r => ss.some(s => s.recipientId === r.id));
          const rr = await tx.recipients(row.id);
          const active = eligible(row, rr);
          // Match flush eligibility, not just invitation status: activateStage
          // may have queued the next sequential invitation in this transaction.
          const needsDelivery = (await tx.deliveries(row.id)).some(d => {
            if (d.status !== "pending" && d.status !== "failed") return false;
            const target = rr.find(r => r.recipientId === d.recipientId);
            if (d.kind === "invitation")
              return !!target && !target.revokedAt && row.expiresAt > deps.now() &&
                active.includes(d.recipientId);
            return row.status === "completed" &&
              (d.kind === "sender_completion" || (!!target && !target.revokedAt));
          });
          return {
            requestId: row.id,
            receipt: await publicDto(tx, row, signedRecipient),
            allSignersSubmitted,
            needsDelivery,
          };
        }
        const prior = (await tx.submissions(row.id)).find(
          s => s.recipientId === recipient.recipientId
        );
        if (prior) {
          if (prior.evidence.inputSha256 !== inputSha256)
            return fail(
              "CONFLICT",
              "This signer already submitted an immutable signature. It cannot be replaced."
            );
          return captureReceipt(recipient);
        }
        if (
          row.status !== "active" ||
          !eligible(row, await tx.recipients(row.id)).includes(
            recipient.recipientId
          )
        )
          return fail("FORBIDDEN", "It is not this recipient's signing stage.");
        const now = deps.now();
        const values = submissionValues(row, recipient, input, now);
        try {
          await deps.validateValues({
            original: await readSource(row),
            avowId: row.snapshot.avowId,
            signatureAppearance: row.snapshot.signatureAppearance,
            consent: clone(row.snapshot.consent),
            recipient: {
              id: recipient.signer.id,
              name: recipient.signer.name,
              email: recipient.signer.email,
              role: recipient.signer.role,
              authentication: "email-link",
              authenticatedAt: recipient.signer.authenticatedAt ?? now,
              consentedAt: now,
              signedAt: now,
            },
            fields: clone(row.snapshot.fields),
            values,
            signedAt: now,
          });
        } catch {
          return fail(
            "BAD_REQUEST",
            row.snapshot.signatureAppearance === "compact-v2"
              ? "These entries cannot fit the frozen signing fields or use unsupported characters. Adopt a shorter supported signature mark, draw it, or ask the sender to void and provide a larger box. No signature was recorded."
              : "These entries cannot fit the frozen signing fields or use unsupported characters. Shorten the text/signature, or ask the sender to void and correct the field layout. No signature was recorded."
          );
        }
        const access = accessEvidence(context);
        const evidence = {
          values,
          inputSha256,
          sourceSha256: row.snapshot.source.sha256,
          consent: clone(row.snapshot.consent),
          consentedAt: now,
          signedAt: now,
          authentication: "email-link-possession" as const,
          validatedAt: now,
          ...access,
          timeZone: input.timeZone,
          timeZoneTrust: "client-supplied-unverified" as const,
        };
        await tx.insertSubmission({
          id: deps.id(),
          requestId: row.id,
          recipientId: recipient.recipientId,
          evidence,
          signedAt: now,
          receiptSha256: sha256(canonical(evidence)),
        });
        const signer = {
          ...clone(recipient.signer),
          status: "signed" as const,
          authenticatedAt: recipient.signer.authenticatedAt ?? now,
          consentedAt: now,
          signedAt: now,
          authenticationResult:
            "email-link-possession (not independent identity)",
        };
        await tx.patchRecipient(recipient.id, {
          signer,
          revokedAt: recipient.revokedAt,
        });
        await addEvent(
          tx,
          row.id,
          "signed",
          "Signer explicitly accepted the retained electronic consent and submitted only assigned frozen fields; immutable receipt retained.",
          recipient.recipientId,
          access.ip
        );
        await activateStage(tx, row);
        return captureReceipt({ ...recipient, signer });
      });
      // Signature evidence commits before potentially failing final assembly.
      // No-work receipts need no finalizer, outbox scan or locking DTO reread.
      if (!result.allSignersSubmitted && !result.needsDelivery)
        return result.receipt;
      const requestId = result.requestId;
      await finalize(requestId);
      await flushDeliveries(requestId);
      return repo.transaction(async tx => {
        const { row, recipient } = await resolveToken(tx, input.token);
        return publicDto(tx, row, recipient);
      });
    },
    async decline(
      context: AvowPublicContext,
      raw: { token: string; reason: string }
    ): Promise<AvowPublicRequest> {
      assertAvowNativeOrigin(context.req?.headers ?? {}, deps.origin());
      rateLimit(context, raw.token);
      const input = nativeTokenSchema
        .extend({ reason: z.string().trim().min(1).max(1000) })
        .strict()
        .parse(raw);
      const repo = await deps.repository();
      return repo.transaction(async tx => {
        const { row, recipient } = await resolveToken(tx, input.token);
        if (
          row.status !== "active" ||
          recipient.signer.role !== "signer" ||
          recipient.signer.status === "signed" ||
          !eligible(row, await tx.recipients(row.id)).includes(
            recipient.recipientId
          )
        )
          return fail(
            "FORBIDDEN",
            "This request cannot be declined by this recipient."
          );
        await tx.patchRequest(row.id, { status: "declined" });
        const updated = { ...row, status: "declined" as const };
        for (const rr of await tx.recipients(row.id)) {
          const signer = clone(rr.signer);
          if (rr.id === recipient.id) signer.declinedAt = deps.now();
          await tx.patchRecipient(rr.id, { signer, revokedAt: deps.now() });
        }
        // The reason is user content: retain bounded separately in an event; it
        // never feeds completion because decline permanently blocks completion.
        await addEvent(
          tx,
          row.id,
          "declined",
          `Recipient declined: ${input.reason.replace(/[\r\n\x00-\x1f]/g, " ")}`,
          recipient.recipientId,
          accessEvidence(context).ip
        );
        return publicDto(tx, updated, {
          ...recipient,
          revokedAt: deps.now(),
          signer: { ...recipient.signer, declinedAt: deps.now() },
        });
      });
    },
    async void(
      context: AvowContext,
      input: { id: string; reason: string }
    ): Promise<AvowRequest> {
      const actor = assertNativeAvowActor(context);
      const reason = z.string().trim().min(1).max(1000).parse(input.reason);
      const repo = await deps.repository();
      await repo.transaction(async tx => {
        const row = await owned(tx, input.id, actor, true);
        if (row.status === "voided") return;
        if (row.status === "completed" || row.status === "declined")
          return fail(
            "CONFLICT",
            "A completed or declined request cannot be voided or rewritten."
          );
        await tx.patchRequest(row.id, { status: "voided" });
        for (const r of await tx.recipients(row.id))
          await tx.patchRecipient(r.id, {
            signer: r.signer,
            revokedAt: deps.now(),
          });
        await addEvent(
          tx,
          row.id,
          "voided",
          `Native owner/admin voided this request: ${reason.replace(/[\r\n\x00-\x1f]/g, " ")}`
        );
      });
      return requestDto(repo, await owned(repo, input.id, actor), actor);
    },
    async correctRecipient(
      context: AvowContext,
      raw: AvowNativeRecipientCorrection
    ): Promise<AvowRequest> {
      const actor = assertNativeAvowActor(context);
      const input = nativeCorrectRecipientSchema.parse(raw);
      const repo = await deps.repository();
      const deliveryId = await repo.transaction(async tx => {
        const row = await owned(tx, input.id, actor, true);
        const rr = await tx.recipients(row.id);
        const recipient = rr.find(r => r.recipientId === input.recipientId);
        if (!recipient) return fail("NOT_FOUND", "Signing recipient not found.");
        const delivery = (await tx.deliveries(row.id)).find(d => d.recipientId === input.recipientId && d.kind === "invitation");
        const reason = correctionBlocked(row, recipient, delivery, rr, await tx.submissions(row.id));
        if (reason) return fail("CONFLICT", reason);
        if (recipient.signer.name !== input.expectedName || recipient.signer.email !== input.expectedEmail || (delivery?.attempts ?? 0) !== input.invitationAttempts)
          return fail("CONFLICT", "Recipient or invitation delivery changed. Refresh signing history before correcting.");
        if (recipient.signer.name === input.name && recipient.signer.email === input.email)
          return fail("BAD_REQUEST", "Change the name or email before saving a correction.");
        const token = deps.token();
        nativeTokenSchema.parse({ token });
        if (sha256(token) === recipient.tokenHash)
          return fail("INTERNAL_SERVER_ERROR", "A new private invitation could not be created.");
        const signer = clone(recipient.signer);
        signer.name = input.name;
        signer.email = input.email;
        // Old access timestamps belong to the revoked invitation, not the newly
        // addressed link. Their append-only events remain in the audit history.
        delete signer.viewedAt;
        delete signer.authenticatedAt;
        delete signer.authenticationResult;
        delete signer.consentedAt;
        delete signer.signedAt;
        delete signer.deliveryError;
        if (signer.status === "waiting") {
          delete signer.invitedAt;
          delete signer.delivery;
        } else {
          signer.status = "invited";
          signer.invitedAt = deps.now();
          signer.delivery = "pending";
        }
        await tx.patchRecipient(recipient.id, {
          signer,
          revokedAt: null,
          tokenHash: sha256(token),
          tokenEncrypted: encryptAvowBytes(Buffer.from(token), `token:${recipient.id}`, deps.secret()).toString("base64"),
        });
        if (delivery) await tx.patchDelivery(delivery.id, { status: "pending", messageId: null });
        // JSON escaping preserves exact bounded identities while preventing user
        // text from becoming URLs/credential-like syntax in the PDF audit events.
        const auditIdentity = (name: string, email: string) => JSON.stringify({ name, email })
          .replace(/https?:\/\//gi, match => match.replace(":", "\\u003a"))
          .replace(/\b(token|passphrase|password|secret|authorization|bearer)(\s*)[:=]/gi, "$1$2\\u003a");
        await addEvent(tx, row.id, "recipient_corrected",
          `Native account ${actor.id} (${actor.role === "admin" ? "administrator" : "owner"}) confirmed the same intended person and corrected this unsigned recipient from ${auditIdentity(recipient.signer.name, recipient.signer.email)} to ${auditIdentity(input.name, input.email)}. The old private invitation was revoked and replaced. Frozen bytes, fields, routing, previous signatures and future drafts are unchanged. A different person or document change requires a new version.`,
          recipient.recipientId, accessEvidence(context).ip);
        return delivery?.id;
      });
      // A waiting future stage stays waiting. Never resend other signers or
      // completion copies as a side effect of correcting this one recipient.
      if (deliveryId) await flushDeliveries(input.id, deliveryId, undefined, actor);
      return requestDto(repo, await owned(repo, input.id, actor), actor);
    },
    async resendSigner(
      context: AvowContext,
      input: { id: string; recipientId: string; invitationAttempts: number }
    ): Promise<AvowRequest> {
      const actor = assertNativeAvowActor(context);
      const repo = await deps.repository();
      const deliveryId = await repo.transaction(async tx => {
        const row = await owned(tx, input.id, actor, true);
        const rr = await tx.recipients(row.id);
        const recipient = rr.find(r => r.recipientId === input.recipientId);
        if (!recipient) return fail("NOT_FOUND", "Signing recipient not found.");
        const delivery = (await tx.deliveries(row.id)).find(d => d.recipientId === input.recipientId && d.kind === "invitation");
        const reason = resendBlocked(row, recipient, delivery, rr, await tx.submissions(row.id));
        if (reason) return fail("CONFLICT", reason);
        if (!delivery || delivery.attempts !== input.invitationAttempts) return fail("CONFLICT", "Invitation delivery changed. Refresh signing history before resending.");
        // Reuse the existing encrypted token, frozen request and unique outbox row.
        // Pending/uncertain cannot be reset. Concurrent clicks share the attempt fence.
        await tx.patchDelivery(delivery.id, { status: "pending", messageId: null });
        const signer = clone(recipient.signer); signer.delivery = "pending"; delete signer.deliveryError;
        await tx.patchRecipient(recipient.id, { signer, revokedAt: recipient.revokedAt });
        await addEvent(tx, row.id, "signer_resend_requested", `Native account ${actor.id} (${actor.role === "admin" ? "administrator" : "owner"}) explicitly requested another invitation for this unsigned signer. Frozen bytes, private link, prior signatures and evidence are unchanged.`, recipient.recipientId);
        return delivery.id;
      });
      // Never flush other failed signers or completion emails as a side effect.
      await flushDeliveries(input.id, deliveryId, undefined, actor);
      return requestDto(repo, await owned(repo, input.id, actor), actor);
    },
    async retryDelivery(
      context: AvowContext,
      input: { id: string }
    ): Promise<AvowRequest> {
      const actor = assertNativeAvowActor(context);
      const repo = await deps.repository();
      const row = await repo.transaction(tx => owned(tx, input.id, actor, true));
      if (["voided", "declined"].includes(row.status))
        return fail("CONFLICT", "Revoked requests cannot be resent.");
      await finalize(row.id, actor);
      await flushDeliveries(row.id, undefined, undefined, actor);
      return requestDto(repo, await owned(repo, row.id, actor), actor);
    },
    async publicDocument(
      context: AvowPublicContext,
      input: { token: string; completed?: boolean }
    ) {
      assertAvowNativeOrigin(context.req?.headers ?? {}, deps.origin());
      rateLimit(context, input.token);
      const repo = await deps.repository();
      return repo.transaction(async tx => {
        const { row, recipient } = await resolveToken(tx, input.token);
        // CC-only links grant the completed download, not source or signing.
        if (
          recipient.signer.role === "cc" &&
          (!input.completed || row.status !== "completed")
        )
          return fail(
            "FORBIDDEN",
            "Copy-only access is available only for the completed document."
          );
        if (input.completed) {
          if (row.status !== "completed" || !row.completed)
            return fail(
              "CONFLICT",
              "The completed document is not yet available."
            );
          return {
            bytes: await readArtifact(row.completed),
            filename: `${row.snapshot.avowId}-completed.pdf`,
            mimeType: "application/pdf",
            sha256: row.completed.sha256,
          };
        }
        return {
          bytes: await readSource(row),
          filename: row.snapshot.source.filename,
          mimeType: "application/pdf",
          sha256: row.snapshot.source.sha256,
        };
      });
    },
    async teamRequest(context: AvowContext, input: { id: string }): Promise<AvowTeamRequest> {
      z.object({ id: z.string().uuid() }).strict().parse(input);
      const actor = await teamActor(context);
      const repo = await deps.repository();
      const row = await repo.request(input.id);
      if (!row) return fail("NOT_FOUND", "Team signing request not found.");
      await teamRequestAccess(actor, row);
      const rr = await repo.recipients(row.id);
      // Explicit whitelist only. No requestDto(), keys, events, submission
      // values, delivery errors, private invitations or correction controls.
      const signers: AvowTeamSigner[] = row.snapshot.recipients.map(frozen => {
        const current = rr.find(r => r.recipientId === frozen.id);
        if (!current) return fail("INTERNAL_SERVER_ERROR", "Retained signer status is unavailable. No signing record was changed.");
        const signer = current.signer;
        return {
          id: frozen.id, name: signer.name, email: signer.email,
          role: frozen.role, order: frozen.order, status: signer.status,
          ...(signer.invitedAt != null ? { invitedAt: signer.invitedAt } : {}),
          ...(signer.viewedAt != null ? { viewedAt: signer.viewedAt } : {}),
          ...(signer.signedAt != null ? { signedAt: signer.signedAt } : {}),
          ...(signer.declinedAt != null ? { declinedAt: signer.declinedAt } : {}),
          ...(signer.delivery ? { delivery: signer.delivery } : {}),
          revoked: current?.revokedAt != null,
        };
      });
      const next = row.expiresAt > deps.now() ? eligible(row, rr).filter(id => {
        const signer = signers.find(s => s.id === id);
        return signer && !signer.revoked && signer.declinedAt == null;
      }) : [];
      await teamRequestAccess(actor, row);
      return {
        id: row.id, avowId: row.snapshot.avowId, title: row.snapshot.title,
        claimNumber: row.snapshot.claimNumber, versionNumber: row.snapshot.source.number,
        sourceSha256: row.snapshot.source.sha256, status: row.status,
        routing: row.snapshot.routing, recipients: signers, nextRecipientIds: next,
        createdAt: row.createdAt, expiresAt: row.expiresAt,
        ...(row.completedAt != null ? { completedAt: row.completedAt } : {}),
        sourceUrl: `/api/avowprint/requests/${encodeURIComponent(row.id)}/source`,
        ...(row.status === "completed" && row.completed ? { completedUrl: `/api/avowprint/requests/${encodeURIComponent(row.id)}/completed` } : {}),
        ...(row.status === "completed" && row.audit ? { auditUrl: `/api/avowprint/requests/${encodeURIComponent(row.id)}/audit` } : {}),
        readOnly: true, canWrite: false,
      };
    },
    async teamSource(context: AvowContext, input: { id: string }) {
      z.object({ id: z.string().uuid() }).strict().parse(input);
      const actor = await teamActor(context);
      const repo = await deps.repository();
      const row = await repo.request(input.id);
      if (!row) return fail("NOT_FOUND", "Team signing request not found.");
      await teamRequestAccess(actor, row);
      // Exact immutable request snapshot, not repo.document/version or current
      // draft. Existing bounded authenticated encryption + SHA verifier only.
      const bytes = await readSource(row);
      await teamRequestAccess(actor, row);
      return { bytes, filename: row.snapshot.source.filename, mimeType: "application/pdf", sha256: row.snapshot.source.sha256 };
    },
    async ownerArtifact(
      context: AvowContext,
      input: { id: string; kind: "completed" | "audit" }
    ) {
      const actor = assertNativeAvowActor(context);
      const repo = await deps.repository();
      // Shared-completed is a separate read-only capability. Do not reuse it
      // in owned(): source access, request details and all mutations keep ACLs.
      const row = await repo.request(input.id);
      if (!row || row.status !== "completed")
        return fail("NOT_FOUND", "Completed artifact is unavailable.");
      // Legacy all-Claims completion sharing stays broader than editable detail.
      // Company completion sharing requires verified company Google admission.
      await permissions?.resource(actor, row.documentId, "read");
      const company = !!permissions && await permissions.scope(row.documentId);
      await assertAvowApplicationAccess(permissions, actor, company ? "workspace" : "claims");
      if (row.snapshot.source.manifest.kind === "total_loss") await assertAvowApplicationAccess(permissions, actor, "claims");
      const artifact = input.kind === "completed" ? row.completed : row.audit;
      if (!artifact)
        return fail("NOT_FOUND", "Completed artifact is unavailable.");
      await addEvent(
        repo,
        row.id,
        actor.id === row.ownerUserId
          ? "completed_access"
          : company ? "workspace_completed_access" : actor.role === "admin" ? "admin_completed_access" : "team_completed_access",
        `Authorized native account ${actor.id} accessed retained ${input.kind} artifact (read only).`
      );
      await permissions?.resource(actor, row.documentId, "read");
      const bytes = await readArtifact(artifact);
      await permissions?.resource(actor, row.documentId, "read");
      return {
        bytes,
        filename: `${row.snapshot.avowId}-${input.kind}.${input.kind === "audit" ? "json" : "pdf"}`,
        mimeType:
          input.kind === "audit" ? "application/json" : "application/pdf",
        sha256: artifact.sha256,
      };
    },
    async certificate(context: AvowContext) {
      const actor = assertNativeAvowActor(context);
      await assertAvowApplicationAccess(permissions, actor);
      const repo = await deps.repository();
      const key = await repo.key();
      if (!key)
        return fail(
          "NOT_FOUND",
          "Native document-seal certificate not initialized."
        );
      return {
        bytes: Buffer.from(key.certificatePem),
        filename: "avowprint-self-issued-seal.pem",
        mimeType: "application/x-pem-file",
        sha256: sha256(key.certificatePem),
      };
    },
  };
}
export const avowPrintSigningService = createAvowPrintSigningService();

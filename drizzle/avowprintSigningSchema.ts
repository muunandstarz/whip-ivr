import {
  bigint,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import type { AvowField, AvowRecipient } from "../shared/avowprint";
import type {
  AvowNativeEvent,
  AvowRequestStatus,
  AvowSigner,
} from "../shared/avowprintNative";
import type { AvowVersionRow } from "./avowprintSchema";

export type AvowSigningSnapshot = {
  avowId: string;
  title: string;
  claimNumber: string | null;
  source: AvowVersionRow;
  recipients: AvowRecipient[];
  fields: AvowField[];
  routing: "sequential" | "parallel" | "mixed";
  senderEmail: string;
  /** Absent on historical requests: preserve their inline-metadata rendering. */
  signatureAppearance?: "compact-v2";
  consent: { version: string; text: string; sha256: string };
};
export type AvowStoredArtifact = {
  id: string;
  key: string;
  sha256: string;
  size: number;
};
// Frozen snapshots are inserted once. Only lifecycle/artifact columns may be updated.
export const avowSigningRequests = mysqlTable(
  "avowprint_signing_requests",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    documentId: varchar("document_id", { length: 36 }).notNull(),
    versionId: varchar("version_id", { length: 36 }).notNull(),
    ownerUserId: int("owner_user_id").notNull(),
    snapshot: json("snapshot").$type<AvowSigningSnapshot>().notNull(),
    status: mysqlEnum("status", [
      "active",
      "completing",
      "completed",
      "declined",
      "voided",
    ])
      .$type<AvowRequestStatus>()
      .notNull(),
    keyId: varchar("key_id", { length: 36 }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    completedAt: bigint("completed_at", { mode: "number" }),
    completed: json("completed").$type<AvowStoredArtifact>(),
    audit: json("audit").$type<AvowStoredArtifact>(),
    certificateFingerprint: varchar("certificate_fingerprint", { length: 128 }),
  },
  t => [
    uniqueIndex("avow_sign_request_version_uq").on(t.documentId, t.versionId),
    index("avow_sign_request_document_idx").on(t.documentId, t.createdAt),
  ]
);
export const avowSigningRecipients = mysqlTable(
  "avowprint_signing_recipients",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    requestId: varchar("request_id", { length: 36 }).notNull(),
    recipientId: varchar("recipient_id", { length: 80 }).notNull(),
    signer: json("signer").$type<AvowSigner>().notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    // Small encrypted token for resend only; never plaintext, DTO, URL query or log.
    tokenEncrypted: text("token_encrypted").notNull(),
    revokedAt: bigint("revoked_at", { mode: "number" }),
  },
  t => [
    uniqueIndex("avow_sign_token_hash_uq").on(t.tokenHash),
    uniqueIndex("avow_sign_recipient_uq").on(t.requestId, t.recipientId),
  ]
);
export type AvowEvidence = {
  values: Record<string, string | boolean>;
  inputSha256: string;
  sourceSha256: string;
  consent: { version: string; text: string; sha256: string };
  consentedAt: number;
  signedAt: number;
  authentication: "email-link-possession";
  validatedAt: number;
  ip: string | null;
  userAgent: string | null;
  timeZone: string;
  timeZoneTrust: "client-supplied-unverified";
};
// No update/delete methods are exposed for submissions or events. Unique signer
// evidence prevents overwrite and duplicate completion under a request-row lock.
export const avowSigningSubmissions = mysqlTable(
  "avowprint_signing_submissions",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    requestId: varchar("request_id", { length: 36 }).notNull(),
    recipientId: varchar("recipient_id", { length: 80 }).notNull(),
    evidence: json("evidence").$type<AvowEvidence>().notNull(),
    receiptSha256: varchar("receipt_sha256", { length: 64 }).notNull(),
    signedAt: bigint("signed_at", { mode: "number" }).notNull(),
  },
  t => [uniqueIndex("avow_sign_submission_uq").on(t.requestId, t.recipientId)]
);
export const avowSigningEvents = mysqlTable(
  "avowprint_signing_events",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    requestId: varchar("request_id", { length: 36 }).notNull(),
    type: varchar("type", { length: 64 }).notNull(),
    occurredAt: bigint("occurred_at", { mode: "number" }).notNull(),
    description: text("description").notNull(),
    recipientId: varchar("recipient_id", { length: 80 }),
    ip: varchar("ip", { length: 128 }),
  },
  t => [index("avow_sign_event_request_idx").on(t.requestId, t.occurredAt)]
);
export const avowSigningDeliveries = mysqlTable(
  "avowprint_signing_deliveries",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    requestId: varchar("request_id", { length: 36 }).notNull(),
    recipientId: varchar("recipient_id", { length: 80 }).notNull(),
    kind: mysqlEnum("kind", [
      "invitation",
      "completion",
      "sender_completion",
    ]).notNull(),
    status: mysqlEnum("status", [
      "pending",
      "accepted",
      "failed",
      "uncertain",
    ]).notNull(),
    attempts: int("attempts").notNull(),
    messageId: varchar("message_id", { length: 256 }),
    lastAttemptAt: bigint("last_attempt_at", { mode: "number" }),
  },
  t => [
    uniqueIndex("avow_sign_delivery_uq").on(t.requestId, t.recipientId, t.kind),
  ]
);
// Dedicated certificate, never a production dev key. AES-GCM under stable JWT
// master (domain-separated helper); rotation requires an offline re-encryption.
export const avowSigningKeys = mysqlTable("avowprint_signing_keys", {
  id: varchar("id", { length: 36 }).primaryKey(),
  encrypted: text("encrypted").notNull(),
  materialSha256: varchar("material_sha256", { length: 64 }).notNull(),
  materialSize: int("material_size").notNull(),
  certificatePem: text("certificate_pem").notNull(),
  fingerprint: varchar("fingerprint", { length: 128 }).notNull(),
  trust: mysqlEnum("trust", [
    "self-issued",
    "organization-configured",
  ]).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdByUserId: int("created_by_user_id").notNull(),
});
export type AvowSigningRequestRow = typeof avowSigningRequests.$inferSelect;
export type AvowSigningRecipientRow = typeof avowSigningRecipients.$inferSelect;
export type AvowSigningSubmissionRow =
  typeof avowSigningSubmissions.$inferSelect;
export type AvowSigningEventRow = typeof avowSigningEvents.$inferSelect;
export type AvowSigningDeliveryRow = typeof avowSigningDeliveries.$inferSelect;
export type AvowSigningKeyRow = typeof avowSigningKeys.$inferSelect;
export const publicAvowEvent = (
  event: AvowSigningEventRow
): AvowNativeEvent => ({
  id: event.id,
  type: event.type,
  occurredAt: event.occurredAt,
  description: event.description,
  ...(event.recipientId ? { recipientId: event.recipientId } : {}),
  ...(event.ip ? { ip: event.ip } : {}),
});

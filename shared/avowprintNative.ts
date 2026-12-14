import { z } from "zod";
import type { AvowField, AvowRecipient } from "./avowprint";

export type AvowRequestStatus = "active" | "completing" | "completed" | "declined" | "voided";
export type AvowSignerStatus = "waiting" | "invited" | "viewed" | "signed" | "cc";
export type AvowNativeEvent = { id: string; type: string; occurredAt: number; description: string; recipientId?: string; ip?: string | null };
export type AvowReminder = { id: string; status: "scheduled" | "paused" | "completed" | "cancelled"; nextAt?: number; repeatDays: number };
export type AvowSigner = AvowRecipient & { status: AvowSignerStatus; invitedAt?: number; viewedAt?: number; authenticatedAt?: number; consentedAt?: number; signedAt?: number; declinedAt?: number; authenticationResult?: string; delivery?: "pending" | "accepted" | "failed"; deliveryError?: string; resend?: { allowed: boolean; invitationAttempts: number; reason?: string }; correction?: { allowed: boolean; invitationAttempts: number; reason?: string }; reminder?: AvowReminder };
/** Persisted provider status, not a claim of inbox delivery. Owner-only metadata. */
export type AvowDeliveryDestination = { recipientId: string; kind: "invitation" | "completion" | "sender_completion"; status: "pending" | "accepted" | "failed" | "uncertain"; attempts: number; lastAttemptAt?: number; email: string; name?: string };
export type AvowDeliveryProgress = { destinations: AvowDeliveryDestination[]; canRetry: boolean; awaitingCompletion: boolean; blockedReason?: string };
export type AvowRequest = { id: string; documentId: string; avowId: string; title: string; claimNumber: string | null; versionId: string; versionNumber: number; sourceSha256: string; status: AvowRequestStatus; routing: "sequential" | "parallel" | "mixed"; recipients: AvowSigner[]; fields: AvowField[]; events: AvowNativeEvent[]; createdAt: number; expiresAt: number; completedAt?: number; completedUrl?: string; auditUrl?: string; completedSha256?: string; certificateFingerprint?: string; trust: "self-issued" | "organization-configured"; nextRecipientIds: string[]; deliveryProgress?: AvowDeliveryProgress };
export type AvowNativeReadiness = { enabled: boolean; sealReady: boolean; senderReady: boolean; reasons: string[]; trust: "self-issued" | "organization-configured" | null; certificateFingerprint: string | null; certificateUrl?: string; senderEmail?: string | null; completionCopyEmail?: string | null; completionCopyReady?: boolean };
export type AvowPublicRequest = { id: string; avowId: string; title: string; sourceSha256: string; status: AvowRequestStatus; recipient: Pick<AvowSigner, "id" | "name" | "email" | "status" | "signedAt">; fields: AvowField[]; canSign: boolean; waitingFor: string[]; expiresAt: number; completed: boolean; consentText: string; trust: "self-issued" | "organization-configured" };
export const AVOW_CONSENT = "I agree to use electronic records and signatures for this document. I have reviewed the complete document, can download and keep a copy, and intend my submitted signature and other field entries to be my electronic signature. I understand this link authenticates access to the addressed email invitation; it does not independently verify my legal identity.";
export const nativeSendSchema = z.object({ id: z.string().uuid(), revision: z.number().int().positive(), versionId: z.string().uuid(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const nativeTokenSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();
export const nativeSubmitSchema = nativeTokenSchema.extend({ sourceSha256: z.string().regex(/^[a-f0-9]{64}$/), consent: z.literal(true), values: z.record(z.string().max(80), z.union([z.string().max(10000), z.boolean()])), timeZone: z.string().max(100) }).strict();
export type AvowNativeSubmission = z.infer<typeof nativeSubmitSchema>;

const correctionName = z.string().regex(/^[^\u0000-\u001f\u007f-\u009f]*$/, "Control characters are not allowed.").trim().min(1).max(256);
const correctionEmail = z.string().regex(/^[^\u0000-\u001f\u007f-\u009f]*$/, "Control characters are not allowed.").trim().email().max(320);
export const nativeCorrectRecipientSchema = z.object({
  id: z.string().uuid(), recipientId: z.string().min(1).max(80),
  expectedName: correctionName, expectedEmail: correctionEmail,
  invitationAttempts: z.number().int().min(0).max(2_147_483_646),
  name: correctionName, email: correctionEmail, confirmSamePerson: z.literal(true),
}).strict();
export type AvowNativeRecipientCorrection = z.infer<typeof nativeCorrectRecipientSchema>;

export const nativeCancelReminderSchema = z.object({
  id: z.string().uuid(), recipientId: z.string().min(1).max(80), reminderId: z.string().uuid(),
}).strict();
export const nativeSetReminderSchema = nativeCancelReminderSchema.omit({ reminderId: true }).extend({
  invitationAttempts: z.number().int().min(0).max(2_147_483_646),
  firstAt: z.number().int().positive().max(8_640_000_000_000_000),
  repeatDays: z.union([z.literal(0), z.literal(1), z.literal(3), z.literal(7)]),
}).strict();
export type AvowSetReminderInput = z.infer<typeof nativeSetReminderSchema>;
export type AvowCancelReminderInput = z.infer<typeof nativeCancelReminderSchema>;

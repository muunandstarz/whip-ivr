import type { Request } from "express";
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { avowAssets, avowVersions } from "../drizzle/avowprintSchema";
import { avowSigningRequests } from "../drizzle/avowprintSigningSchema";
import { avowWorkspaceDocuments } from "../drizzle/avowWorkspaceSchema";
import { getDb } from "./db";
import { authenticateAvowGoogleRequest, type GoogleWorkspaceUser } from "./avowGoogleAuth";
import { sdk } from "./_core/sdk";
import type { AvowActor } from "./avowprintService";
import { isCompanyAvowWebRequest } from "./_core/avowCompanyWeb";
import { isCompanyAvowDevelopmentPreview } from "./_core/avowCompanyPreview";

export type AvowPrincipal =
  | { actor: GoogleWorkspaceUser; workspace: true; google: true }
  | { actor: AvowActor; workspace: false; google: false };

const idSchema = z.string().uuid();
const documentOperations = new Set([
  "avowprint.get", "avowprint.save", "avowprint.generate", "avowprint.send", "avowprint.deleteDraft",
  "avowprintSigning.send",
]);
const requestOperations = new Set([
  "avowprintSigning.void", "avowprintSigning.resendSigner", "avowprintSigning.correctRecipient",
  "avowprintSigning.retryDelivery", "avowprintSigning.setReminder", "avowprintSigning.cancelReminder",
  "avowprintSigning.ownerArtifact",
]);

async function scopeDb() {
  const db = await getDb();
  // No configured database supports legacy injected transport fixtures only.
  // A configured-but-unavailable database must not turn a company file legacy.
  if (!db && process.env.DATABASE_URL) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "AvowPrint scope storage is unavailable." });
  return db;
}

export async function getAvowSigningRequestDocumentId(id: string): Promise<string | null> {
  const db = await scopeDb();
  if (!db) return null;
  const [request] = await db.select({ documentId: avowSigningRequests.documentId }).from(avowSigningRequests).where(eq(avowSigningRequests.id, id)).limit(1);
  return request?.documentId ?? null;
}

/** Resolve only the identifier semantics of known operations, before actor/owner filters.
 * List/create/CCC, seal initialization, readiness and unknown methods are non-resource
 * operations. Their null result never makes a client scope flag authoritative. */
export async function getAvowOperationDocumentId(path: string, input: unknown): Promise<string | null> {
  const field = documentOperations.has(path) || requestOperations.has(path) ? "id"
    : path === "avowprintSigning.requests" ? "documentId" : null;
  if (!field || !input || typeof input !== "object" || Array.isArray(input) || !Object.hasOwn(input, field)) return null;
  const parsed = idSchema.safeParse((input as Record<string, unknown>)[field]);
  if (!parsed.success) return null;
  return requestOperations.has(path) ? getAvowSigningRequestDocumentId(parsed.data) : parsed.data;
}

/** Matches AvowRepository.artifact exactly: originals first, then frozen versions.
 * Document and signing-request IDs are not valid source artifact identifiers. */
export async function resourceDocumentId(id: string): Promise<string | null> {
  const db = await scopeDb();
  if (!db) return null;
  const [asset] = await db.select({ documentId: avowAssets.documentId }).from(avowAssets).where(eq(avowAssets.id, id)).limit(1);
  if (asset) return asset.documentId;
  const [version] = await db.select({ documentId: avowVersions.documentId }).from(avowVersions).where(eq(avowVersions.id, id)).limit(1);
  return version?.documentId ?? null;
}

export async function isCompanyDocument(documentId: string): Promise<boolean> {
  const db = await scopeDb();
  if (!db) return false;
  const [row] = await db.select({ documentId: avowWorkspaceDocuments.documentId }).from(avowWorkspaceDocuments).where(eq(avowWorkspaceDocuments.documentId, documentId)).limit(1);
  return !!row;
}

export async function resolveAvowPrincipal(req: Request, documentId?: string, authenticateClaims: (req: Request) => Promise<AvowActor | null> = sdk.authenticateRequest.bind(sdk)): Promise<AvowPrincipal | null> {
  const company = documentId ? await isCompanyDocument(documentId) : false;
  if (company) {
    const google = await authenticateAvowGoogleRequest(req).catch(() => null);
    return google?.avowGoogleVerified === true ? { actor: google, workspace: true, google: true } : null;
  }
  if (isCompanyAvowDevelopmentPreview()) return null;
  if (isCompanyAvowWebRequest(req) && (documentId || req.path?.toLowerCase().replace(/\/$/, "") !== "/api/avowprint/seal/certificate")) return null;
  // A Google cookie must neither replace nor block the actual legacy Claims actor.
  const claims = await authenticateClaims(req).catch(() => null);
  if (!claims || (claims as AvowActor & { avowGoogleVerified?: boolean }).avowGoogleVerified === true) return null;
  return { actor: claims, workspace: false, google: false };
}

export async function resolveAvowPrincipalForResource(req: Request, id: string, authenticateClaims?: (req: Request) => Promise<AvowActor | null>): Promise<AvowPrincipal | null> {
  const documentId = await resourceDocumentId(id);
  return resolveAvowPrincipal(req, documentId ?? undefined, authenticateClaims);
}

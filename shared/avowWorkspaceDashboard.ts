import type { AvowRequestStatus } from "./avowprintNative";

export const COMPANY_AVOW_DASHBOARD_RECENT_LIMIT = 8;

export const COMPANY_AVOW_DASHBOARD_CATEGORIES = ["drafts", "awaitingSignatures", "completed", "attention"] as const;
export type CompanyAvowDashboardCategory = typeof COMPANY_AVOW_DASHBOARD_CATEGORIES[number];
export function isCompanyAvowDashboardCategory(value: unknown): value is CompanyAvowDashboardCategory {
  return COMPANY_AVOW_DASHBOARD_CATEGORIES.some(category => category === value);
}
export type CompanyAvowDashboardStatus = "draft" | "preview_ready" | "awaiting_signatures" | "completing" | "completed" | "declined" | "voided" | "expired";

/** Exactly one category per non-deleted company document; totals are not page counts. */
export type CompanyAvowDashboardStats = {
  totalDocuments: number;
  drafts: number;
  awaitingSignatures: number;
  completed: number;
  attention: number;
};

/** Display metadata only: no request IDs, URLs, recipients, artifacts or signing evidence. */
export type CompanyAvowDashboardRecentDocument = {
  id: string;
  title: string;
  status: CompanyAvowDashboardStatus;
  /** Persisted document update time, in epoch milliseconds. */
  updatedAt: number;
  ownerName: string;
};

export type CompanyAvowDashboard = {
  /** One timestamp used for every expiry decision in the consistent read snapshot. */
  asOf: number;
  stats: CompanyAvowDashboardStats;
  /** At most eight, ordered by persisted updatedAt descending, then ID descending. */
  recentDocuments: CompanyAvowDashboardRecentDocument[];
};

export type CompanyAvowDashboardLatestRequest = {
  versionId: string;
  status: AvowRequestStatus;
  expiresAt: number;
};

/**
 * Latest means createdAt DESC, id DESC across all persisted request versions.
 * Drafts includes unsent previews and versions newer than that latest request.
 * Only a latest request for the current version determines its signing status:
 * active/unexpired or completing => awaitingSignatures; completed => completed;
 * declined/voided or active/expired => attention. Older completed history never
 * marks a new version completed, and no document contributes to two categories.
 * Completing is final artifact preparation, not a claim that more signers remain.
 */
export function classifyCompanyAvowDashboardDocument(
  currentVersionId: string | null,
  latestRequest: CompanyAvowDashboardLatestRequest | null | undefined,
  asOf: number,
): { category: CompanyAvowDashboardCategory; status: CompanyAvowDashboardStatus } {
  if (!latestRequest || !currentVersionId || latestRequest.versionId !== currentVersionId) {
    return { category: "drafts", status: currentVersionId ? "preview_ready" : "draft" };
  }
  switch (latestRequest.status) {
    case "active": return latestRequest.expiresAt > asOf
      ? { category: "awaitingSignatures", status: "awaiting_signatures" }
      : { category: "attention", status: "expired" };
    case "completing": return { category: "awaitingSignatures", status: "completing" };
    case "completed": return { category: "completed", status: "completed" };
    case "declined": return { category: "attention", status: "declined" };
    case "voided": return { category: "attention", status: "voided" };
  }
}

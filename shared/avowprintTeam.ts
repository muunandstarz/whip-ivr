import type { AvowRequestStatus, AvowSigner } from "./avowprintNative";

/** Authenticated Claims staff projection only; never a signer capability or draft. */
export type AvowTeamSigner = Pick<AvowSigner,
  "id" | "name" | "email" | "role" | "order" | "status" |
  "invitedAt" | "viewedAt" | "signedAt" | "declinedAt" | "delivery"
> & { revoked: boolean };
export type AvowTeamRequest = {
  id: string;
  avowId: string;
  title: string;
  claimNumber: string | null;
  versionNumber: number;
  sourceSha256: string;
  status: AvowRequestStatus;
  routing: "sequential" | "parallel" | "mixed";
  recipients: AvowTeamSigner[];
  nextRecipientIds: string[];
  createdAt: number;
  expiresAt: number;
  completedAt?: number;
  sourceUrl: string;
  completedUrl?: string;
  auditUrl?: string;
  readOnly: true;
  canWrite: false;
};

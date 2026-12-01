import type { Request } from "express";
import { canUseLiabilityCoi, type CertificateViewer } from "@shared/coiAccess";

type CertificateUser = {
  id: number;
  role: string;
  handlerProfileId?: number | null;
  impersonating?: boolean;
  isImpersonating?: boolean;
};

/** Only SDK-authenticated context grants roles/handler IDs; RPC input never does. */
export function nativeMetroCarsCoiAccess(user: CertificateUser, req: Pick<Request, "headers">, requestedPreviewId?: number | null) {
  const hasPreviewHeader = Object.prototype.hasOwnProperty.call(req.headers, "x-impersonate-handler-id");
  const header = req.headers["x-impersonate-handler-id"];
  const effectiveHandlerId = user.handlerProfileId ?? null;
  const identity: CertificateViewer = { viewerId: user.id, effectiveHandlerId, isImpersonating: hasPreviewHeader };

  // Context currently parses admin previews with parseInt. Do not allow a partial,
  // empty, array, malformed or mismatched header to borrow native admin privileges.
  const validPreview = !hasPreviewHeader || (user.role === "admin"
    && typeof header === "string" && /^[1-9]\d*$/.test(header)
    && Number.isSafeInteger(Number(header)) && Number(header) === effectiveHandlerId);
  const matchingInput = requestedPreviewId === undefined
    || requestedPreviewId === (hasPreviewHeader ? effectiveHandlerId : null);
  const allowed = validPreview && matchingInput && !user.impersonating && !user.isImpersonating
    && canUseLiabilityCoi({ authenticated: true, admin: user.role === "admin",
      isImpersonating: hasPreviewHeader, effectiveHandlerId });
  return { ...identity, allowed };
}

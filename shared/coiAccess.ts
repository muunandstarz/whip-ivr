/** The existing MetroCars Liability handler allowlist; native admins retain oversight. */
export const LIABILITY_COI_HANDLER_IDS = new Set([2, 90002, 330001]);

export type CertificateViewer = {
  viewerId: number;
  effectiveHandlerId: number | null;
  isImpersonating: boolean;
};

export function canUseLiabilityCoi(viewer: {
  authenticated: boolean;
  admin: boolean;
  isImpersonating: boolean;
  effectiveHandlerId?: number | null;
}): boolean {
  return viewer.authenticated && ((viewer.admin && !viewer.isImpersonating)
    || (viewer.effectiveHandlerId != null && LIABILITY_COI_HANDLER_IDS.has(viewer.effectiveHandlerId)));
}

/** Cached capabilities must belong to this authenticated viewer AND active preview. */
export function matchesCertificateViewer(access: CertificateViewer | undefined, viewer: {
  viewerId?: number;
  effectiveHandlerId?: number | null;
  isImpersonating: boolean;
}): boolean {
  return !!access && viewer.viewerId != null && access.viewerId === viewer.viewerId
    && access.effectiveHandlerId === (viewer.effectiveHandlerId ?? null)
    && access.isImpersonating === viewer.isImpersonating;
}

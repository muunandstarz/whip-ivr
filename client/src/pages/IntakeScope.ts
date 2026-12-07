import { useMemo } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { trpc } from "@/lib/trpc";
import type { ClaimsDeskScope } from "@shared/claimsDeskMetrics";
import { canonicalClaimsDeskName } from "@shared/claimsDeskIdentity";

export function useIntakeHandlerScope() {
  const { user: authUser } = useAuth();
  const { impersonating, isImpersonating } = useImpersonation();
  const isAdmin = authUser?.role === "admin";
  const nativeAdmin = isAdmin && !isImpersonating;
  const { data: handlers } = trpc.handlers.list.useQuery(undefined, {
    enabled: Boolean(authUser),
  });
  const effectiveHandlerId = isImpersonating
    ? impersonating?.id
    : !isAdmin
      ? (authUser?.handlerProfileId ?? undefined)
      : undefined;
  const effectiveHandlerName = useMemo(
    () =>
      nativeAdmin
        ? null
        : isImpersonating
          ? (impersonating?.name ?? "")
          : (handlers?.find(h => h.id === effectiveHandlerId)?.name ?? ""),
    [
      nativeAdmin,
      isImpersonating,
      impersonating?.name,
      handlers,
      effectiveHandlerId,
    ]
  );
  // No display-name fallback: an unlinked or unresolved profile is not team scope.
  const scopeReady =
    Boolean(authUser) &&
    (nativeAdmin || Boolean(effectiveHandlerId && effectiveHandlerName));
  const viewerKey = `${authUser?.id ?? "signed-out"}:${nativeAdmin ? "admin" : (effectiveHandlerId ?? "unlinked")}:${isImpersonating ? "preview" : "native"}`;
  return {
    authUser,
    isAdmin,
    nativeAdmin,
    isImpersonating,
    effectiveHandlerId,
    effectiveHandlerName,
    scopeReady,
    viewerKey,
    handlers,
  };
}

export function intakeScopeMatches(
  scope: ClaimsDeskScope | undefined,
  handlerId: number | undefined,
  nativeAdmin: boolean
): boolean {
  return Boolean(
    scope &&
      (nativeAdmin
        ? scope.kind === "all"
        : handlerId &&
          scope.kind === "handler" &&
          scope.sourceHandlerIds.includes(handlerId))
  );
}

export function intakeRecordIsOwn(
  record: { handlerId?: number | null; handlerName?: string | null },
  handlerId: number | undefined,
  handlerName: string | null,
  nativeAdmin: boolean,
  roster: readonly { id: number; name: string }[] = []
): boolean {
  if (nativeAdmin) return true;
  if (!handlerId) return false;
  const nameKey = (value: string | null | undefined) => canonicalClaimsDeskName(value).toLowerCase();
  const recognizedOwner = roster.find(handler => nameKey(handler.name) === nameKey(record.handlerName));
  if (recognizedOwner) return Boolean(handlerName && nameKey(recognizedOwner.name) === nameKey(handlerName));
  const ownerById = roster.find(handler => handler.id === record.handlerId);
  return record.handlerId != null
    ? record.handlerId === handlerId || Boolean(ownerById && handlerName && nameKey(ownerById.name) === nameKey(handlerName))
    : Boolean(
        handlerName &&
          record.handlerName?.trim().toLowerCase() ===
            handlerName.trim().toLowerCase()
      );
}

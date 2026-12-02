import React, { useMemo } from "react";
import { Link, useLocation } from "wouter";
import { FileText, LockKeyhole } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { trpc } from "@/lib/trpc";
import { LIABILITY_COI_HANDLER_IDS, matchesCertificateViewer } from "@shared/coiAccess";

export const COI_WORKSPACES = [
  { href: "/kb/acord-coi", label: "Klutch COIs", audience: "Management/Admin Only", access: "claims", note: null },
  { href: "/kb/metrocars-coi", label: "MetroCars ACORD", audience: "Liability Team + Admin", access: "liability", note: null },
  { href: "/kb/metrocars-coi-original", label: "Native MetroCars COI", audience: "Liability Only", access: "native", note: "Use only as permitted." },
] as const;

export function certificatePermissions(viewer: {
  authenticated: boolean; admin: boolean; isImpersonating: boolean;
  effectiveHandlerId?: number | null; nativeAllowed: boolean;
}) {
  const liability = viewer.authenticated && ((viewer.admin && !viewer.isImpersonating)
    || (viewer.effectiveHandlerId != null && LIABILITY_COI_HANDLER_IDS.has(viewer.effectiveHandlerId)));
  return {
    // The Management/Admin audience label is advisory, not an authorization gate.
    claims: viewer.authenticated,
    liability,
    native: liability && viewer.nativeAllowed,
  };
}

/** All certificates stay together; a restricted item is never an active anchor. */
export default function CertificateNavigation({ sidebar = false, stacked = false, onNavigate }: { sidebar?: boolean; stacked?: boolean; onNavigate?: () => void }) {
  const [location] = useLocation();
  const { user } = useAuth();
  const { impersonating, isImpersonating } = useImpersonation();
  const effectiveHandlerId = isImpersonating ? impersonating?.id : user?.handlerProfileId;
  const previewHandlerId = isImpersonating ? impersonating?.id ?? null : null;
  const queryInput = useMemo(() => ({ previewHandlerId }), [previewHandlerId]);
  const { data: certificateAccess, isError } = trpc.kb.certificateAccess.useQuery(queryInput,
    { enabled: !!user, retry: false, staleTime: 0 });
  const permissions = certificatePermissions({
    authenticated: !!user, admin: user?.role === "admin", isImpersonating, effectiveHandlerId,
    nativeAllowed: !isError && certificateAccess?.viewerId === user?.id
      && matchesCertificateViewer(certificateAccess, { viewerId: user?.id, effectiveHandlerId, isImpersonating })
      && certificateAccess?.canUseOriginalMetroCarsCoi === true,
  });
  if (!user) return null;
  return (
    <nav aria-label="Certificates of insurance" data-coi-navigation={sidebar ? "sidebar" : "workspace"}
      className={sidebar ? "my-1 space-y-0.5 rounded-lg border border-white/10 p-1" : stacked ? "grid min-w-0 gap-2" : "grid gap-2 sm:grid-cols-3"}>
      {COI_WORKSPACES.map(item => {
        const allowed = permissions[item.access];
        // Exact comparison matters: the original route starts with the primary route.
        const active = location === item.href;
        const className = sidebar
          ? `flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs transition-colors ${!allowed ? "text-white/35 cursor-not-allowed" : active ? "bg-background/15 text-white font-medium" : "text-white/70 hover:bg-background/8 hover:text-white"}`
          : `flex min-h-12 w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm ${!allowed ? "border-border bg-muted/30 text-muted-foreground cursor-not-allowed" : active ? "border-foreground/40 bg-accent text-accent-foreground" : "border-border bg-card text-card-foreground hover:bg-accent hover:text-accent-foreground"}`;
        const content = <>
          {allowed ? <FileText className="h-4 w-4 shrink-0" aria-hidden="true" /> : <LockKeyhole className="h-4 w-4 shrink-0" aria-hidden="true" />}
          <span className="min-w-0 break-words"><span className="block leading-4">{item.label}</span><span className={`mt-0.5 block text-[10px] leading-4 ${sidebar ? "opacity-70" : "text-muted-foreground"}`}>{item.audience}</span>{item.note && <span className={`mt-0.5 block text-[10px] font-medium leading-4 ${sidebar ? "text-red-400" : "text-red-600"}`}>{item.note}</span>}</span>
        </>;
        return allowed
          ? <Link key={item.href} href={item.href} onClick={onNavigate} aria-current={active ? "page" : undefined} className={className}>{content}</Link>
          : <button key={item.href} type="button" disabled aria-disabled="true" title={`Available to ${item.audience}`} className={className}>{content}</button>;
      })}
    </nav>
  );
}

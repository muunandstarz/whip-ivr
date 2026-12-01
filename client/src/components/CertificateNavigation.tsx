import React from "react";
import { Link, useLocation } from "wouter";
import { FileText, LockKeyhole } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { trpc } from "@/lib/trpc";

export const COI_WORKSPACES = [
  { href: "/kb/acord-coi", label: "ACORD COIs", audience: "All Claims · MetroCars / Klutch", access: "claims" },
  { href: "/kb/metrocars-coi", label: "MetroCars ACORD", audience: "Liability Team + Admin", access: "liability" },
  { href: "/kb/metrocars-coi-original", label: "Original MetroCars COI", audience: "Owner only", access: "owner" },
] as const;
const LIABILITY_COI_HANDLER_IDS = new Set([2, 90002, 330001]);

export function certificatePermissions(viewer: {
  authenticated: boolean; admin: boolean; isImpersonating: boolean;
  effectiveHandlerId?: number | null; ownerAllowed: boolean;
}) {
  return {
    claims: viewer.authenticated,
    liability: viewer.authenticated && ((viewer.admin && !viewer.isImpersonating)
      || (viewer.effectiveHandlerId != null && LIABILITY_COI_HANDLER_IDS.has(viewer.effectiveHandlerId))),
    owner: viewer.authenticated && viewer.admin && !viewer.isImpersonating && viewer.ownerAllowed,
  };
}

/** All certificates stay together; a restricted item is never an active anchor. */
export default function CertificateNavigation({ sidebar = false }: { sidebar?: boolean }) {
  const [location] = useLocation();
  const { user } = useAuth();
  const { impersonating, isImpersonating } = useImpersonation();
  const { data: certificateAccess, isError } = trpc.kb.certificateAccess.useQuery(undefined, {
    enabled: !!user && !isImpersonating, staleTime: 0,
  });
  const permissions = certificatePermissions({
    authenticated: !!user, admin: user?.role === "admin", isImpersonating,
    effectiveHandlerId: isImpersonating ? impersonating?.id : user?.handlerProfileId,
    ownerAllowed: !isError && certificateAccess?.viewerId === user?.id && certificateAccess?.canUseOriginalMetroCarsCoi === true,
  });
  if (!user) return null;
  return (
    <nav aria-label="Certificates of insurance" data-coi-navigation={sidebar ? "sidebar" : "workspace"}
      className={sidebar ? "my-1 space-y-0.5 rounded-lg border border-white/10 p-1" : "grid gap-2 sm:grid-cols-3"}>
      {COI_WORKSPACES.map(item => {
        const allowed = permissions[item.access];
        // Exact comparison matters: the original route starts with the primary route.
        const active = location === item.href;
        const className = sidebar
          ? `flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs transition-colors ${!allowed ? "text-white/35 cursor-not-allowed" : active ? "bg-background/15 text-white font-medium" : "text-white/70 hover:bg-background/8 hover:text-white"}`
          : `flex min-h-12 w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm ${!allowed ? "border-border bg-muted/30 text-muted-foreground cursor-not-allowed" : active ? "border-foreground/40 bg-accent text-accent-foreground" : "border-border bg-card text-card-foreground hover:bg-accent hover:text-accent-foreground"}`;
        const content = <>
          {allowed ? <FileText className="h-4 w-4 shrink-0" aria-hidden="true" /> : <LockKeyhole className="h-4 w-4 shrink-0" aria-hidden="true" />}
          <span className="min-w-0"><span className="block leading-4">{item.label}</span><span className={`mt-0.5 block text-[10px] leading-4 ${sidebar ? "opacity-70" : "text-muted-foreground"}`}>{item.audience}</span></span>
        </>;
        return allowed
          ? <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={className}>{content}</Link>
          : <button key={item.href} type="button" disabled aria-disabled="true" title={`Available to ${item.audience}`} className={className}>{content}</button>;
      })}
    </nav>
  );
}

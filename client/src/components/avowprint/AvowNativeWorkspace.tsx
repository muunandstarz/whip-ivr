import React from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { AvowNativeList } from "./AvowNativeList";
import { AvowThemeToggle } from "./AvowThemeToggle";
import { AvowWalkthrough } from "./AvowWalkthrough";

type Kind = "total_loss" | "standalone";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Same native identity/Handler View fences for standalone and embedded Total Loss.
export function AvowNativeWorkspace({ kind, id, onOpen, onBack, Editor }: { kind: Kind; id?: string | null; onOpen: (id: string) => void; onBack: (kind?: Kind) => void; Editor: React.ComponentType<{ id: string; onBack: (kind?: Kind) => void; nativeAdmin: boolean }> }) {
  const { user, loading } = useAuth(); const { isImpersonating } = useImpersonation();
  const blocked = isImpersonating || (user?.role === "admin" && user.handlerProfileId != null);
  if (loading) return <p role="status" className="p-6">Loading your account…</p>;
  if (!user) return <p className="p-6">Sign in to use AvowPrint.</p>;
  const identity = `${user.id}:${user.role}:${user.handlerProfileId ?? "native"}`;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-end gap-2"><AvowThemeToggle /><AvowWalkthrough key={`${identity}:${kind}:${blocked}`} kind={kind} /></div>
    {blocked ? <div className="rounded-xl border border-border bg-card p-6 text-card-foreground"><h2 className="font-semibold">Exit Handler View to use AvowPrint</h2><p className="mt-2 text-sm text-muted-foreground">Signing files belong to your native account. Return to your own account before opening or sending them.</p></div> : id && uuid.test(id) ? <Editor key={`${identity}:${id}`} id={id} onBack={onBack} nativeAdmin={user.role === "admin"} /> : <AvowNativeList key={`${identity}:${kind}`} kind={kind} onOpen={onOpen} />}
  </div>;
}

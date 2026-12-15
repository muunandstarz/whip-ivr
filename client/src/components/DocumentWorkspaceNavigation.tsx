import { Link } from "wouter";
import { FileText } from "lucide-react";
import CertificateNavigation from "@/components/CertificateNavigation";

/** Discovery only. Approved policy and certificate workspaces keep their own routes. */
export default function DocumentWorkspaceNavigation({ sidebar = false, onNavigate }: { sidebar?: boolean; onNavigate?: () => void }) {
  return (
    <section aria-label="Policy documents and certificates" className={sidebar ? "ml-4 space-y-2 border-l border-white/20 pl-2" : "space-y-3"}>
      <Link href="/kb/klutch-policy-documents" onClick={onNavigate}
        className={sidebar ? "flex min-h-9 items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-200 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" : "flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm text-card-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"}>
        <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />Klutch Policy Documents
      </Link>
      <Link href="/doc-generator?tab=estimate-header-swap" onClick={onNavigate}
        className={sidebar ? "flex min-h-11 items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-200 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" : "flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm text-card-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"}>
        <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />Estimate Header Swap
      </Link>
      <div>
        <h3 className={sidebar ? "px-2 text-[10px] font-medium text-slate-300" : "text-xs font-medium text-muted-foreground"}>Certificates of insurance</h3>
        <CertificateNavigation sidebar={sidebar} stacked onNavigate={onNavigate} />
      </div>
    </section>
  );
}

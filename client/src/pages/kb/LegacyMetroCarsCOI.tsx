import WhipLayout from "@/components/WhipLayout";
import { UnifiedCOITab } from "@/pages/DocGenerator";
import CertificateNavigation from "@/components/CertificateNavigation";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { trpc } from "@/lib/trpc";
import { Link } from "wouter";
import { AlertTriangle, FileText, ShieldCheck } from "lucide-react";


export default function LegacyMetroCarsCOI() {
  const { user, loading } = useAuth();
  const { isImpersonating } = useImpersonation();
  const { data: access, isLoading: accessLoading, isError } = trpc.kb.originalMetroCarsCoiAccess.useQuery(undefined, {
    enabled: !!user && !isImpersonating, retry: false, staleTime: 0,
  });
  const hasOwnerAccess = !!user && !isImpersonating && !isError && access?.allowed === true && access.viewerId === user.id;

  if (loading || (!!user && !isImpersonating && accessLoading)) {
    return (
      <WhipLayout>
        <div className="flex min-h-[50vh] items-center justify-center bg-slate-50 text-sm text-slate-500">Loading certificate workspace…</div>
      </WhipLayout>
    );
  }

  if (!hasOwnerAccess) {
    return (
      <WhipLayout>
        <main className="min-h-full bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
          <section className="mx-auto max-w-2xl rounded-xl border border-amber-200 bg-white p-6 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-amber-50 p-2 text-amber-700"><AlertTriangle className="h-5 w-5" aria-hidden="true" /></div>
              <div>
                <h1 className="text-lg font-semibold text-slate-950">Original MetroCars COI is owner-only</h1>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  The custom certificate is retained for owner review and is no longer the staff-facing MetroCars form.
                </p>
                <Link href="/kb/metrocars-coi" className="mt-3 inline-block text-sm font-medium underline">Open MetroCars ACORD COI</Link>
              </div>
            </div>
          </section>
        </main>
      </WhipLayout>
    );
  }

  return (
    <WhipLayout>
      <div className="min-h-full bg-slate-50">
        <header className="border-b border-slate-200 bg-white px-4 py-4 sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-7xl items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-950 text-white">
              <FileText className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-semibold text-slate-950">Original MetroCars Certificate of Insurance</h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Owner Review Only
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                Your original custom form is preserved here. Staff use the MetroCars minimum-limit ACORD certificate instead.
              </p>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
          <CertificateNavigation />
          <UnifiedCOITab carrierMode="metrocars" />
        </main>
      </div>
    </WhipLayout>
  );
}

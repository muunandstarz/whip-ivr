import WhipLayout from "@/components/WhipLayout";
import CertificateNavigation from "@/components/CertificateNavigation";
import AcordCertificateBuilder from "@/components/AcordCertificateBuilder";

export const KLUTCH_COI_PRESETS = ["klutch-fl-uber-black", "klutch-minimum"] as const;

export default function AcordCOI() {
  return (
    <WhipLayout>
      <main className="min-h-full bg-background text-foreground px-4 py-6 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl space-y-5">
          <header>
            <h1 className="text-lg font-semibold">Klutch COIs</h1>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">Management/Admin Only — advisory audience; this workspace remains accessible to all authenticated staff. Select Klutch Florida Uber Black or Klutch Minimum Limits. The separate MetroCars ACORD workspace remains locked to MetroCars minimum limits.</p>
          </header>
          <CertificateNavigation />
          <AcordCertificateBuilder allowedPresets={KLUTCH_COI_PRESETS} />
        </div>
      </main>
    </WhipLayout>
  );
}

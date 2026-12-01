import WhipLayout from "@/components/WhipLayout";
import CertificateNavigation from "@/components/CertificateNavigation";
import AcordCertificateBuilder from "@/components/AcordCertificateBuilder";

export default function AcordCOI() {
  return (
    <WhipLayout>
      <main className="min-h-full bg-background text-foreground px-4 py-6 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl space-y-5">
          <header>
            <h1 className="text-lg font-semibold">ACORD Certificates of Insurance</h1>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">Select MetroCars minimum limits, Klutch minimum limits, or Klutch Florida Uber Black. Your preset selection stays in this workspace; the separate MetroCars team form is locked to MetroCars.</p>
          </header>
          <CertificateNavigation />
          <AcordCertificateBuilder />
        </div>
      </main>
    </WhipLayout>
  );
}

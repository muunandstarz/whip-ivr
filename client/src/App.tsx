import React, { lazy, Suspense, useEffect } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { ImpersonationProvider } from "./contexts/ImpersonationContext";
import { SoftphoneProvider } from "./contexts/SoftphoneContext";
import FloatingSoftphone from "./components/FloatingSoftphone";
import { PolicyLookupTooltip } from "./components/PolicyLookupTooltip";
import { useErrorReporter } from "./hooks/useErrorReporter";
import MailFeaturePaused from "./components/MailFeaturePaused";
import { trpc } from "@/lib/trpc";
import RentalHandoffPwa from "./components/RentalHandoffPwa";
import { CompanyApplicationAccess } from "./components/avowprint/CompanyApplicationAccess";
import { isAvowPrintCompanySurface } from "./lib/avowCompanyHost";
import { preloadClaimsDeskRoute } from "./lib/claimsDeskRoutePreload";
import { companyAvowManifestForSurface } from "@shared/avowCompanyPwa";
import { applyCompanyAvowPwaHead } from "./lib/avowCompanyPwa";
import { isPublicAvowSigningPathname } from "@shared/avowPublicSigningPath";
import { isClaimsDeskInstallSurface } from "@shared/claimsDeskPwa";
import { syncClaimsDeskPwaHead } from "./lib/claimsDeskPwa";
import { claimsDeskInstallController } from "./lib/claimsDeskInstall";

// Stable module-scope components defer unvisited pages without resetting state.
const IntakeDetail = lazy(() => import("./pages/IntakeDetail"));
const Analytics = lazy(() => import("./pages/Analytics"));
const NewIntake = lazy(() => import("./pages/NewIntake"));
const IVRSetup = lazy(() => import("./pages/IVRSetup"));

const CallTracking = lazy(() => import("./pages/CallTracking"));
const WeeklyQA = lazy(() => import("./pages/WeeklyQA"));
const HandlerProfile = lazy(() => import("./pages/HandlerProfile"));
const Softphone = lazy(() => import("./pages/Softphone"));

const UserManagement = lazy(() => import("./pages/UserManagement"));
const Settings = lazy(() => import("./pages/Settings"));

const Reports = lazy(() => import("./pages/Reports"));
const LossIntake = lazy(() => import("./pages/LossIntake"));
const DocGenerator = lazy(() => import("./pages/DocGenerator"));
const MailBot = lazy(() => import("./pages/MailBot"));
const Mailroom = lazy(() => import("./pages/Mailroom"));
const MyMailroom = lazy(() => import("./pages/MyMailroom"));
const MailroomItem = lazy(() => import("./pages/MailroomItem"));
const ProRataCalc = lazy(() => import("./pages/ProRataCalc"));
const LiabilityGuide = lazy(() => import("./pages/kb/LiabilityGuide"));
const DeniedClaimEscalation = lazy(() => import("./pages/kb/DeniedClaimEscalation"));
const MarketsAndPolicy = lazy(() => import("./pages/kb/MarketsAndPolicy"));
const ReferenceHub = lazy(() => import("./pages/kb/ReferenceHub"));
const Glossary = lazy(() => import("./pages/kb/Glossary"));
const ResourcesLinks = lazy(() => import("./pages/kb/ResourcesLinks"));
const VehicleAnatomy = lazy(() => import("./pages/kb/VehicleAnatomy"));
const KlutchPolicyDocuments = lazy(() => import("./pages/kb/KlutchPolicyDocuments"));
const AcordCOI = lazy(() => import("./pages/kb/AcordCOI"));
const MetroCarsCOI = lazy(() => import("./pages/kb/MetroCarsCOI"));
const LegacyMetroCarsCOI = lazy(() => import("./pages/kb/LegacyMetroCarsCOI"));
const ClaimsWorkspace = lazy(() => import("./pages/ClaimsWorkspace"));
const Tickets = lazy(() => import("./pages/Tickets"));
const RentalHandoff = lazy(() => import("./pages/RentalHandoff"));
const IntakeWorkspace = lazy(() => import("./pages/IntakeWorkspace"));
const HandlerQueueWorkspaceRoute = lazy(() => import("./pages/IntakeWorkspace").then(module => ({ default: module.HandlerQueueWorkspaceRoute })));
const CallbackHistoryWorkspaceRoute = lazy(() => import("./pages/IntakeWorkspace").then(module => ({ default: module.CallbackHistoryWorkspaceRoute })));
const Training = lazy(() => import("./pages/Training"));
const TrainingPresenter = lazy(() => import("./pages/TrainingPresenter"));
const ResourceIndex = lazy(() => import("./pages/ReferenceHub"));
const ClaimsDeskHome = lazy(() => import("./pages/ClaimsDeskHome"));
const AvowPrint = lazy(() => import("./pages/AvowStandalone"));
const AvowSign = lazy(() => import("./pages/AvowSign"));
const AvowCompanyWorkspace = lazy(() => import("./pages/AvowWorkspace"));
const AvowWorkspaceJoin = lazy(() => import("./pages/AvowWorkspace").then(module => ({ default: module.AvowWorkspaceJoin })));

// Keep these lazy components at module scope: loading another page must not
// recreate route identities or reset the current document/softphone state.
function RouteLoading() {
  return <main role="status" aria-live="polite" aria-label="Opening page" className="min-h-[40vh] flex items-center justify-center bg-background text-muted-foreground p-8">Opening page…</main>;
}

function MailFeatureGate({
  feature,
  component: Component,
}: {
  feature: "mailroom" | "mailBot";
  component: React.ComponentType;
}) {
  const { data: controls } = trpc.settings.getMailFeatureControls.useQuery();
  const enabled = feature === "mailroom" ? controls?.mailroomEnabled : controls?.mailBotEnabled;
  if (enabled !== true) return <MailFeaturePaused feature={feature === "mailroom" ? "Mailroom" : "Mail / Fax Bot"} />;
  return <Component />;
}

// These route components must be declared once at module scope. Inline component
// functions are recreated whenever an app-level provider updates, which makes
// Wouter remount the matching page. That was resetting Document Generator forms
// mid-keystroke while background softphone state updated.
function DocumentGeneratorRoute() {
  return <DocGenerator />;
}

function SettingsRoute() {
  return <Settings />;
}

function RentalHandoffRoute() {
  return <RentalHandoffPwa><RentalHandoff /></RentalHandoffPwa>;
}

function PublicSigningRoute() {
  // Wouter accepts case variants and decodes pathnames. Those are not part of
  // the public signer policy, even after Claims admission has succeeded.
  return isPublicAvowSigningPathname(window.location.pathname) ? <AvowSign /> : <NotFound />;
}

function MedicalBillReviewRoute() {
  return <DocGenerator initialTab="pip-bill-review" />;
}

function MailBotRoute() {
  return <MailFeatureGate feature="mailBot" component={MailBot} />;
}

function MailroomRoute() {
  return <MailFeatureGate feature="mailroom" component={Mailroom} />;
}

function MyMailroomRoute() {
  return <MailFeatureGate feature="mailroom" component={MyMailroom} />;
}

function MailroomItemRoute() {
  return <MailFeatureGate feature="mailroom" component={MailroomItem} />;
}

function LouCalculatorRedirect() {
  window.location.replace("/doc-generator?tab=lou-calculator");
  return null;
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={ClaimsDeskHome} />
      <Route path="/intake" component={IntakeWorkspace} />
      <Route path="/intake/new" component={NewIntake} />
      <Route path="/intake/:id" component={IntakeDetail} />
      <Route path="/analytics" component={Analytics} />
      <Route path="/handler-queue" component={HandlerQueueWorkspaceRoute} />
      <Route path="/call-tracking" component={CallTracking} />
      <Route path="/claims-qa/audit/:id" component={WeeklyQA} />
      <Route path="/claims-qa" component={WeeklyQA} />
      <Route path="/qa/audit/:id" component={WeeklyQA} />
      <Route path="/qa" component={WeeklyQA} />
      <Route path="/handlers/:id" component={HandlerProfile} />
      <Route path="/softphone" component={Softphone} />
      <Route path="/ivr-setup" component={IVRSetup} />
      <Route path="/my-dashboard" component={ClaimsDeskHome} />
      <Route path="/claims-workspace" component={ClaimsWorkspace} />
      <Route path="/tickets" component={Tickets} />
      <Route path="/users" component={UserManagement} />
      <Route path="/settings" component={SettingsRoute} />
      <Route path="/callback-log" component={CallbackHistoryWorkspaceRoute} />
      <Route path="/training/presenter" component={TrainingPresenter} />
      <Route path="/training" component={Training} />
      <Route path="/reference-hub" component={ResourceIndex} />
      <Route path="/reports" component={Reports} />
      <Route path="/loss-intake" component={LossIntake} />
      <Route path="/rental-handoff/:id" component={RentalHandoffRoute} />
      <Route path="/rental-handoff" component={RentalHandoffRoute} />
      <Route path="/doc-generator" component={DocumentGeneratorRoute} />
      <Route path="/avowprint/sign" component={PublicSigningRoute} />
      <Route path="/avowprint/join" component={AvowWorkspaceJoin} />
      <Route path="/avowprint/workspace/:id" component={AvowCompanyWorkspace} />
      <Route path="/avowprint/workspace" component={AvowCompanyWorkspace} />
      <Route path="/avowprint/:id" component={AvowPrint} />
      <Route path="/avowprint" component={AvowPrint} />
      <Route path="/medical-bill-review" component={MedicalBillReviewRoute} />
      <Route path="/pip-bill-review" component={MedicalBillReviewRoute} />
      <Route path="/mail-bot" component={MailBotRoute} />
      <Route path="/mailroom/:id" component={MailroomItemRoute} />
      <Route path="/mailroom" component={MailroomRoute} />
      <Route path="/my-mailroom" component={MyMailroomRoute} />
      <Route path="/pro-rata" component={ProRataCalc} />
      <Route path="/kb/liability-guide" component={LiabilityGuide} />
      <Route path="/kb/denied-escalation" component={DeniedClaimEscalation} />
      <Route path="/kb/markets" component={MarketsAndPolicy} />
      <Route path="/kb/total-recon" component={MarketsAndPolicy} />
      <Route path="/kb/reference-hub" component={ReferenceHub} />
      <Route path="/kb/glossary" component={Glossary} />
      <Route path="/kb/resources" component={ResourcesLinks} />
      <Route path="/kb/vehicle-anatomy" component={VehicleAnatomy} />
      <Route path="/kb/klutch-policy-documents" component={KlutchPolicyDocuments} />
      <Route path="/kb/acord-coi" component={AcordCOI} />
      <Route path="/kb/metrocars-coi" component={MetroCarsCOI} />
      <Route path="/kb/metrocars-coi-original" component={LegacyMetroCarsCOI} />
      <Route path="/lou-calculator" component={LouCalculatorRedirect} />
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

/** Inner component so hooks run inside tRPC + auth providers */
function AppInner() {
  useErrorReporter();
  const [location] = useLocation();
  const rentalWorkspace = location === "/rental-handoff" || location.startsWith("/rental-handoff/");
  const publicSigning = isPublicAvowSigningPathname(window.location.pathname);
  return (
    <>
      <Suspense fallback={<RouteLoading />}><Router /></Suspense>
      {/* Persistent floating softphone — lives outside the router so it
          survives all page navigations. The Aircall SDK iframe is mounted
          once here and never destroyed. */}
      <div style={{ display: rentalWorkspace || publicSigning ? "none" : "contents" }} aria-hidden={rentalWorkspace || publicSigning || undefined}>
        <FloatingSoftphone />
      </div>
    </>
  );
}

function App() {
  const [location] = useLocation();
  const companyHost = isAvowPrintCompanySurface();
  // Use the raw browser pathname: Wouter's location can already be decoded.
  // Do not redirect or touch the fragment; AvowSign captures and removes it.
  const publicSigning = isPublicAvowSigningPathname(window.location.pathname);
  const companyManifest = companyAvowManifestForSurface(companyHost, location);
  useEffect(() => {
    if (!companyManifest) return;
    return applyCompanyAvowPwaHead(document, companyManifest);
  }, [companyManifest]);
  useEffect(() => {
    syncClaimsDeskPwaHead(document, isClaimsDeskInstallSurface(companyHost, window.location.pathname));
    claimsDeskInstallController.refresh();
  }, [companyHost, location]);
  useEffect(() => {
    if (companyHost || publicSigning || location === "/avowprint/join" || location === "/avowprint/workspace" || location.startsWith("/avowprint/workspace/")) return;
    // Download only this route's code while fresh auth/admission checks run.
    // Do not mount the route or prefetch any application data before admission.
    // A failed speculative download is handled by the normal lazy boundary.
    void preloadClaimsDeskRoute(location)?.catch(() => {});
  }, [companyHost, location, publicSigning]);
  // External recipients must not initialize the Aircall SDK, microphone,
  // internal directory, or handler-preview providers.
  if (publicSigning) return (
    <ErrorBoundary><ThemeProvider><TooltipProvider><Toaster /><Suspense fallback={<RouteLoading />}><AvowSign /></Suspense></TooltipProvider></ThemeProvider></ErrorBoundary>
  );
  // Company employees retain their neutral SSO session, without mounting Claims
  // handler, impersonation, softphone, callbacks or onboarding providers.
  if (companyHost || location === "/avowprint/join" || location === "/avowprint/workspace" || location.startsWith("/avowprint/workspace/")) return (
    <ErrorBoundary><ThemeProvider><TooltipProvider><Toaster /><Suspense fallback={<RouteLoading />}><Switch>
      <Route path="/" component={AvowCompanyWorkspace} />
      <Route path="/avowprint/join" component={AvowWorkspaceJoin} />
      <Route path="/avowprint/workspace/:id" component={AvowCompanyWorkspace} />
      <Route path="/avowprint/workspace" component={AvowCompanyWorkspace} />
      <Route component={NotFound} />
    </Switch></Suspense></TooltipProvider></ThemeProvider></ErrorBoundary>
  );
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <TooltipProvider>
          <Toaster />
          <CompanyApplicationAccess>
            <ImpersonationProvider>
              <SoftphoneProvider>
                <AppInner />
                <PolicyLookupTooltip />
              </SoftphoneProvider>
            </ImpersonationProvider>
          </CompanyApplicationAccess>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;

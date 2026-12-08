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
import Dashboard from "./pages/Dashboard";
import IntakeRecords from "./pages/IntakeRecords";
import IntakeDetail from "./pages/IntakeDetail";
import Analytics from "./pages/Analytics";
import NewIntake from "./pages/NewIntake";
import IVRSetup from "./pages/IVRSetup";
import HandlerQueue from "./pages/HandlerQueue";
import CallTracking from "./pages/CallTracking";
import WeeklyQA from "./pages/WeeklyQA";
import HandlerProfile from "./pages/HandlerProfile";
import Softphone from "./pages/Softphone";
import HandlerDashboard from "./pages/HandlerDashboard";
import UserManagement from "./pages/UserManagement";
import Settings from "./pages/Settings";
import CallbackLog from "./pages/CallbackLog";
import Reports from "./pages/Reports";
import LossIntake from "./pages/LossIntake";
import DocGenerator from "./pages/DocGenerator";
import MailBot from "./pages/MailBot";
import Mailroom from "./pages/Mailroom";
import MyMailroom from "./pages/MyMailroom";
import MailroomItem from "./pages/MailroomItem";
import ProRataCalc from "./pages/ProRataCalc";
import LiabilityGuide from "./pages/kb/LiabilityGuide";
import DeniedClaimEscalation from "./pages/kb/DeniedClaimEscalation";
import MarketsAndPolicy from "./pages/kb/MarketsAndPolicy";
import ReferenceHub from "./pages/kb/ReferenceHub";
import Glossary from "./pages/kb/Glossary";
import ResourcesLinks from "./pages/kb/ResourcesLinks";
import VehicleAnatomy from "./pages/kb/VehicleAnatomy";
import KlutchPolicyDocuments from "./pages/kb/KlutchPolicyDocuments";
import AcordCOI from "./pages/kb/AcordCOI";
import MetroCarsCOI from "./pages/kb/MetroCarsCOI";
import LegacyMetroCarsCOI from "./pages/kb/LegacyMetroCarsCOI";
import ClaimsWorkspace from "./pages/ClaimsWorkspace";
import Tickets from "./pages/Tickets";
import { useErrorReporter } from "./hooks/useErrorReporter";
import MailFeaturePaused from "./components/MailFeaturePaused";
import { trpc } from "@/lib/trpc";
import RentalHandoff from "./pages/RentalHandoff";
import RentalHandoffPwa from "./components/RentalHandoffPwa";
import IntakeWorkspace, { HandlerQueueWorkspaceRoute, CallbackHistoryWorkspaceRoute } from "./pages/IntakeWorkspace";
import Training from "./pages/Training";
import TrainingPresenter from "./pages/TrainingPresenter";
import ResourceIndex from "./pages/ReferenceHub";
import ClaimsDeskHome from "./pages/ClaimsDeskHome";
import AvowPrint from "./pages/AvowPrint";
import AvowSign from "./pages/AvowSign";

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
      <Route path="/avowprint/sign" component={AvowSign} />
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
  const publicSigning = location === "/avowprint/sign";
  return (
    <>
      <Router />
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
  // External recipients must not initialize the Aircall SDK, microphone,
  // internal directory, or handler-preview providers.
  if (location === "/avowprint/sign") return (
    <ErrorBoundary><ThemeProvider><TooltipProvider><Toaster /><AvowSign /></TooltipProvider></ThemeProvider></ErrorBoundary>
  );
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ImpersonationProvider>
          <SoftphoneProvider>
            <TooltipProvider>
              <Toaster />
              <AppInner />
              <PolicyLookupTooltip />
            </TooltipProvider>
          </SoftphoneProvider>
        </ImpersonationProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;

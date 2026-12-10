import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
const app = readFileSync(resolve(process.cwd(), "client/src/App.tsx"), "utf8");

describe("Claims Desk route download boundaries", () => {
  it("loads page modules only when visited, with stable module-scope component identities", () => {
    expect(app).not.toMatch(/^import .+ from "\.\/pages\//m);
    for (const page of ["ClaimsDeskHome", "IntakeWorkspace", "DocGenerator", "Training", "TrainingPresenter", "AvowPrint", "AvowSign", "RentalHandoff"]) {
      expect(app).toContain(`const ${page} = lazy(() => import("./pages/${page}"));`);
    }
    expect(app).toContain('module.HandlerQueueWorkspaceRoute');
    expect(app).toContain('module.CallbackHistoryWorkspaceRoute');
    expect(app.indexOf('const DocGenerator = lazy')).toBeLessThan(app.indexOf('function Router()'));
    expect(app).toContain('<Suspense fallback={<RouteLoading />}><Router /></Suspense>');
    expect(app).toContain('role="status" aria-live="polite"');
  });
  it("retains all existing public, handler, document, resources and legacy route URLs", () => {
    const routes = [
      '/', '/intake', '/intake/new', '/intake/:id', '/analytics', '/handler-queue',
      '/call-tracking', '/claims-qa/audit/:id', '/claims-qa', '/qa/audit/:id', '/qa',
      '/handlers/:id', '/softphone', '/ivr-setup', '/my-dashboard', '/claims-workspace',
      '/tickets', '/users', '/settings', '/callback-log', '/training/presenter', '/training',
      '/reference-hub', '/reports', '/loss-intake', '/rental-handoff/:id', '/rental-handoff',
      '/doc-generator', '/avowprint/sign', '/avowprint/:id', '/avowprint',
      '/medical-bill-review', '/pip-bill-review', '/mail-bot', '/mailroom/:id', '/mailroom',
      '/my-mailroom', '/pro-rata', '/kb/liability-guide', '/kb/denied-escalation',
      '/kb/markets', '/kb/total-recon', '/kb/reference-hub', '/kb/glossary', '/kb/resources',
      '/kb/vehicle-anatomy', '/kb/klutch-policy-documents', '/kb/acord-coi', '/kb/metrocars-coi',
      '/kb/metrocars-coi-original', '/lou-calculator', '/404',
    ];
    const companyRoutes = ['/avowprint/join', '/avowprint/workspace/:id', '/avowprint/workspace'];
    const insertAt = routes.indexOf('/avowprint/:id');
    const expected = [...routes.slice(0, insertAt), ...companyRoutes, ...routes.slice(insertAt), '/', ...companyRoutes];
    expect([...app.matchAll(/<Route path="([^"]+)"/g)].map(match => match[1])).toEqual(expected);
  });
  it("keeps the softphone outside route suspense, public signing outside internal providers, and Mailroom gated", () => {
    const inner = app.slice(app.indexOf('function AppInner()'), app.indexOf('function App()'));
    expect(inner.indexOf('</Suspense>')).toBeLessThan(inner.indexOf('<FloatingSoftphone />'));
    const publicBranch = app.slice(app.indexOf('if (location === "/avowprint/sign")'), app.indexOf('// Company employees'));
    expect(publicBranch).toContain('<AvowSign />');
    expect(publicBranch).not.toMatch(/<SoftphoneProvider|<ImpersonationProvider|<FloatingSoftphone/);
    expect(app).toContain('if (enabled !== true) return <MailFeaturePaused');
    expect(app).toContain('<MailFeatureGate feature="mailroom" component={Mailroom} />');
  });
});

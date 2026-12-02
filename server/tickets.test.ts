import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ticketDigestTestUtils } from './tickets';
import { claimsDeskGroups, referenceResources } from '../shared/claimsDeskNavigation';

const root = resolve(__dirname, '..');
const source = (relative: string) => readFileSync(resolve(root, relative), 'utf8');

describe('internal ticket workflow', () => {
  it('uses durable owner and triage fields rather than browser-provided identity', () => {
    const schema = source('drizzle/schema.ts');
    const router = source('server/routers/tickets.ts');
    const service = source('server/tickets.ts');
    expect(schema).toContain('export const internalTickets');
    expect(schema).toContain('reporterUserId: int("reporter_user_id").notNull()');
    expect(schema).toContain('export const ticketDigestAutomation');
    expect(router).toContain('submit: protectedProcedure');
    expect(router).toContain('list: adminProcedure');
    expect(router).toContain('triage: adminProcedure');
    expect(service).toContain('input.viewer.userId');
    expect(service).toContain('ticket.reporter_user_id !== viewer.userId');
  });

  it('keeps the weekday end-of-day digest East-coast aware and idempotent', () => {
    const service = source('server/tickets.ts');
    const scheduled = source('server/scheduled/ticketDigest.ts');
    expect(service).toContain("timeZone: 'America/New_York'");
    expect(service).toContain("local.hour !== 17 || local.minute !== 30");
    expect(service).toContain("automation.last_digest_for_date === dateKey");
    expect(scheduled).toContain("if (!user.isCron || !user.taskUid)");
    expect(scheduled).toContain('expectedTaskUid: user.taskUid');
  });

  it('creates stable Eastern calendar keys through daylight-saving dates', () => {
    // 22:30 UTC is 5:30 PM EDT in September; 22:30 UTC is 5:30 PM EST after fallback.
    expect(ticketDigestTestUtils.easternDateKey(new Date('2026-09-22T22:30:00Z'))).toBe('2026-09-22');
    expect(ticketDigestTestUtils.easternDateKey(new Date('2026-11-02T22:30:00Z'))).toBe('2026-11-02');
    expect(ticketDigestTestUtils.nextEasternDateKey('2026-12-31')).toBe('2027-01-01');
  });

  it('removes ticket shortcuts from Claims Desk navigation while preserving the workflow and paused mail safeguards', () => {
    const layout = source('client/src/components/WhipLayout.tsx');
    const dashboard = source('client/src/pages/Dashboard.tsx');
    const home = source('client/src/pages/ClaimsDeskHome.tsx');
    const sidebar = source('client/src/components/ClaimsDeskSidebar.tsx');
    const page = source('client/src/pages/Tickets.tsx');
    const app = source('client/src/App.tsx');
    for (const [admin, isImpersonating] of [[true, false], [true, true], [false, false]]) {
      const destinations = [
        ...claimsDeskGroups(admin, isImpersonating).flatMap(group => group.items),
        ...referenceResources({ authenticated: true, admin, isImpersonating }),
      ].map(item => item.href);
      for (const path of ['/tickets', '/mailroom', '/my-mailroom', '/mail-bot']) {
        expect(destinations).not.toContain(path);
      }
    }
    for (const content of [layout, sidebar, home]) {
      expect(content).not.toMatch(/href[:=]\s*["']\/tickets/);
      expect(content).not.toContain('Submit ticket');
    }
    // The unused original dashboard and ticket page remain intact, not deleted.
    expect(dashboard).toContain('href="/tickets?new=1"');
    expect(app).toContain('<Route path="/tickets" component={Tickets} />');
    expect(app).toContain('<Route path="/" component={ClaimsDeskHome} />');
    expect(app).toContain('<Route path="/my-dashboard" component={ClaimsDeskHome} />');
    expect(page).toContain('trpc.tickets.submit.useMutation');
    expect(page).toContain("new URLSearchParams(window.location.search).get('new') === '1'");
    expect(page).toContain("user?.role === 'admin' && !isImpersonating");
    expect(app).toContain('controls?.mailroomEnabled : controls?.mailBotEnabled');
    expect(app).toContain('if (enabled !== true) return <MailFeaturePaused');
    expect(app).toContain('<MailFeatureGate feature="mailroom" component={Mailroom} />');
    expect(app).toContain('<MailFeatureGate feature="mailBot" component={MailBot} />');
  });

  it('notifies leadership immediately and records a separate production-approval decision', () => {
    const schema = source('drizzle/schema.ts');
    const service = source('server/tickets.ts');
    const router = source('server/routers/tickets.ts');
    const page = source('client/src/pages/Tickets.tsx');
    expect(schema).toContain('ownerNotifiedAt: timestamp("owner_notified_at")');
    expect(schema).toContain('productionReadyAt: timestamp("production_ready_at")');
    expect(schema).toContain('productionApprovedAt: timestamp("production_approved_at")');
    expect(schema).toContain('"ready_for_approval"');
    expect(schema).toContain('"approved_for_production"');
    expect(service).toContain('recordOwnerNotice');
    expect(service).toContain("kind: 'new'");
    expect(service).toContain("kind: 'ready'");
    expect(service).toContain("kind: 'approved'");
    expect(service).toContain('approveInternalTicketForProduction');
    expect(service).toContain('Only tickets marked ready for approval can be approved for production.');
    expect(router).toContain('approveForProduction: adminProcedure');
    expect(page).toContain('Approve for production');
    expect(page).toContain('Request approval');
    expect(page).toContain('Leadership is notified immediately');
  });
});

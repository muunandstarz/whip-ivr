// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClaimsDeskScope, ClaimsDeskSnapshotInput } from '@shared/claimsDeskMetrics';
import { deriveClaimsDeskSnapshot, type ClaimsDeskEvidence, type MetricCall } from '../../../server/claimsDeskMetrics';

const mocks = vi.hoisted(() => ({
  user: { id: 41, role: 'admin', name: 'Admin', handlerProfileId: null } as any,
  preview: null as { id: number; name: string } | null,
  snapshot: vi.fn(), error: null as any, loading: false, omitPerformance: false, omitBreakdown: false,
}));
vi.mock('@/_core/hooks/useAuth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('@/contexts/ImpersonationContext', () => ({ useImpersonation: () => ({ impersonating: mocks.preview, isImpersonating: !!mocks.preview }) }));
vi.mock('@/contexts/SoftphoneContext', () => ({ useSoftphone: () => ({ sdkReady: false, sdkError: null, callState: 'idle' }) }));
vi.mock('@/components/WhipLayout', () => ({ default: ({ children }: any) => children }));
vi.mock('@/components/ClaimsDeskAnnouncements', () => ({ default: () => null }));
vi.mock('@/components/ClaimsDeskCallbackPriority', () => ({ default: () => null }));
vi.mock('@/lib/trpc', () => ({ trpc: {
  handlers: { list: { useQuery: () => ({ data: [], error: null }) } },
  claimsDesk: { snapshot: { useQuery: mocks.snapshot }, focus: { useQuery: () => ({ data: undefined, refetch: vi.fn() }) } },
  training: { academySummary: { useQuery: () => ({ data: undefined, refetch: vi.fn() }) } },
  announcements: { getDashboardMessage: { useQuery: () => ({ data: undefined, refetch: vi.fn() }) } },
} }));
vi.mock('recharts', () => ({
  ResponsiveContainer: () => null, BarChart: () => null, Bar: () => null,
  CartesianGrid: () => null, XAxis: () => null, YAxis: () => null,
  Tooltip: () => null, ReferenceLine: () => null,
}));
import ClaimsDeskHome from './ClaimsDeskHome';

const now = new Date('2026-12-08T21:00:00Z');
const all: ClaimsDeskScope = { kind: 'all', handlerId: null, handlerName: null, sourceHandlerIds: [] };
const own: ClaimsDeskScope = { kind: 'handler', handlerId: 7, handlerName: 'Fixture Handler', sourceHandlerIds: [7] };
function call(id: number, status: string, startedAt: string, extra: Partial<MetricCall> = {}): MetricCall {
  return { id, aircallCallId: `fixture-${id}`, direction: 'inbound', status, startedAt: new Date(startedAt), endedAt: new Date(startedAt), handlerId: 7, agentId: 70, agentName: 'Fixture Handler', intakeRecordId: null, hasVoicemail: status === 'voicemail', callerName: `Caller ${id}`, callerPhone: '5550000000', callerOrg: null, callerType: 'member', callSummary: 'Captured fixture', callSource: 'ring_group', ...extra };
}
function evidence(): ClaimsDeskEvidence {
  const calls = Array.from({ length: 45 }, (_, i) => call(i + 1, 'answered', '2026-12-08T16:00:00Z'));
  for (let i = 0; i < 6; i++) calls.push(call(46 + i, 'voicemail', '2026-12-08T13:59:00Z'));
  for (let i = 0; i < 4; i++) calls.push(call(52 + i, 'abandoned', '2026-12-08T14:00:00Z', { durationSeconds: 900, waitTimeSeconds: null }));
  for (let i = 0; i < 3; i++) calls.push(call(56 + i, 'missed', '2026-12-07T23:00:00Z'));
  for (let i = 0; i < 2; i++) calls.push(call(59 + i, 'unknown', '2026-12-06T22:00:00Z'));
  // Outbound, duplicate identities, old history, and intake-only voicemail must
  // never inflate the selected captured-inbound denominator.
  calls.push(call(61, 'answered', '2026-12-08T16:00:00Z', { direction: 'outbound' }));
  calls.push({ ...calls[0], id: 62 });
  calls.push(call(63, 'answered', '2026-12-01T16:00:00Z'));
  return { handlers: [{ id: 7, name: 'Fixture Handler', aircallUserId: 70, active: true }, { id: 8, name: 'Other Handler', aircallUserId: 80, active: true }], calls, intakes: [{ id: 90, aircallCallId: null, createdAt: new Date('2026-12-08T15:00:00Z'), handlerId: 7, handlerName: 'Fixture Handler', status: 'open', source: 'voicemail', routingMethod: null, labels: '[]', callbackAt: null, hasLocalNote: false, callerName: 'Intake-only fixture', callerPhone: null, callerOrg: null, callerType: null, message: 'Intake evidence only' }], callbacks: [] };
}
let fixture: ClaimsDeskEvidence;
let root: Root;
let container: HTMLDivElement;
const region = () => container.querySelector<HTMLElement>('[aria-label="Selected inbound summary"]')!;
const detail = () => container.querySelector<HTMLElement>('.cd-home-breakdown')!;
async function expandBreakdown() { const toggle = detail().querySelector<HTMLButtonElement>('[aria-label="View inbound breakdown"]')!; if (toggle.getAttribute('aria-expanded') !== 'true') await click(toggle); }
function expectSummary(answered: number, total: number, missed: number) {
  expect(region().querySelector('[data-metric="answered"] strong')?.textContent).toBe(String(answered));
  expect(region().querySelector('.cd-home-inbound-denominator')?.textContent).toContain(`/ ${total}total inbound`);
  expect(region().textContent).toContain(`${total} total inbound`);
  expect(region().textContent).toContain(`${missed} missed / not answered`);
}
const recordsInput = (): ClaimsDeskSnapshotInput => mocks.snapshot.mock.calls.filter(call => call[0].limit !== undefined).at(-1)![0];
const summaryInput = (): ClaimsDeskSnapshotInput => mocks.snapshot.mock.calls.filter(call => call[0].limit === undefined).at(-1)![0];
const exact = () => deriveClaimsDeskSnapshot(fixture, recordsInput(), now, recordsInput().handlerId ? own : all);
const button = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('.cd-home-inbound-card button, .cd-home-breakdown button')).find(item => item.textContent === text || item.getAttribute('aria-label') === text || (/^\d+ answered$/.test(text) && item.dataset.metric === 'answered'))!;
async function render() { await act(async () => root.render(React.createElement(ClaimsDeskHome))); }
async function click(element: HTMLElement) { await act(async () => element.click()); }
async function change(id: string, value: string) {
  const toggle = container.querySelector<HTMLButtonElement>('[aria-label="Filters"]')!;
  if (toggle.getAttribute('aria-expanded') !== 'true') await click(toggle);
  await act(async () => {
  const control = container.querySelector<HTMLSelectElement>(`#${id}`)!;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(control, value);
  control.dispatchEvent(new Event('change', { bubbles: true }));
}); }
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.user = { id: 41, role: 'admin', name: 'Admin', handlerProfileId: null }; mocks.preview = null;
  mocks.error = null; mocks.loading = mocks.omitPerformance = mocks.omitBreakdown = false;
  fixture = evidence();
  mocks.snapshot.mockImplementation((input: ClaimsDeskSnapshotInput) => {
    const data = deriveClaimsDeskSnapshot(fixture, input, now, input.handlerId ? own : all);
    if (mocks.omitPerformance) delete data.performance;
    if (mocks.omitBreakdown) delete data.missedBreakdown;
    return { data: mocks.loading ? undefined : data, error: mocks.error, isFetching: mocks.loading, refetch: vi.fn() };
  });
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe('Home selected inbound denominator and captured missed evidence', () => {
  it('makes 45 answered out of 60 inbound and 15 missed explicit, excluding outbound/duplicate/intake-only/old records', async () => {
    await render();
    expect(container.querySelector('[data-metric="answered"] strong')?.textContent).toBe('45');
    expectSummary(45, 60, 15);
    expect(container.querySelector('[aria-label="Selected inbound denominator and missed breakdown"]')).toBeNull();
    expect(detail().querySelector('[aria-expanded]')?.getAttribute('aria-expanded')).toBe('false');
    expect(detail().querySelector('.cd-home-breakdown-bars')).toBeNull();
    expect(container.querySelector('.cd-definition')).toBeNull();
    expect(container.querySelector('button button')).toBeNull();
    await expandBreakdown();
    expect(region().textContent).toContain('received past 48 hours');
    expect(region().textContent).toContain('includes voicemail');
    const today = container.querySelector('.cd-definition')!;
    expect(detail().textContent).toContain('Today only · separate from the selected cohort');
    expect(today.textContent).toContain('45 answered / 55 received today');
    expect(today.textContent).toContain('10 missed today');
  });

  it('all three denominator counts focus exact cohorts without replacing the selected-period summary', async () => {
    await render();
    for (const [label, selection, total] of [['45 answered', 'answered', 45], ['60 total inbound', 'inbound', 60], ['15 missed / not answered', 'inbound_missed', 15]] as const) {
      await click(button(label));
      expect(recordsInput()).toMatchObject({ period: 'all', receivedWithinHours: 48, selection, offset: 0, limit: 5 });
      expect(exact().records.total).toBe(total);
      const target = container.querySelector<HTMLElement>('[aria-label="Selected metric supporting records"]')!;
      expect(document.activeElement).toBe(target);
      expect(target.textContent).toContain(`${total} matching records.`);
      expect(summaryInput()).toEqual({ period: 'all', receivedWithinHours: 48 });
    }
  });

  it('renders before/business/after/weekend missed counts and drills every exact received window', async () => {
    await render(); await expandBreakdown();
    const windows = [['Before 9am: 6 missed', 'before_hours', 6], ['Business hours: 4 missed', 'business_hours', 4], ['After 6pm: 3 missed', 'after_hours', 3], ['Weekend: 2 missed', 'weekend', 2]] as const;
    for (const [label, timeWindow, total] of windows) {
      await click(button(label));
      expect(recordsInput()).toMatchObject({ selection: 'inbound_missed', timeWindow, receivedWithinHours: 48, offset: 0 });
      expect(exact().records.total).toBe(total);
      expect(container.querySelector('.cd-records h2')?.textContent).toContain(timeWindow.replace(/_/g, ' '));
      expectSummary(45, 60, 15);
    }
    await click(button('Before 9am: 6 missed'));
    await click(container.querySelector<HTMLButtonElement>('[aria-label="Next records"]')!);
    expect(recordsInput()).toMatchObject({ timeWindow: 'before_hours', offset: 5, receivedWithinHours: 48 });
    expect(container.querySelectorAll('tbody tr[data-record-key]')).toHaveLength(1);
  });

  it('shows known and unknown captured outcomes without relabeling them as causal reasons or inferred wait/away', async () => {
    await render(); await expandBreakdown();
    for (const [label, callStatus, total] of [['voicemail: 6 missed', 'voicemail', 6], ['abandoned: 4 missed', 'abandoned', 4], ['missed: 3 missed', 'missed', 3], ['unknown: 2 missed', 'unknown', 2]] as const) {
      await click(button(label));
      expect(recordsInput()).toMatchObject({ selection: 'inbound_missed', callStatus, offset: 0 });
      expect(recordsInput()).not.toHaveProperty('timeWindow');
      expect(exact().records.total).toBe(total);
      expect(container.querySelector('.cd-records h2')?.textContent).toContain(`captured outcome: ${callStatus}`);
    }
    expect(detail().textContent).toContain('Causal missed-reason fields are unavailable');
    expect(detail().textContent).toContain('not causal missed reasons');
    expect(detail().textContent).toContain('Do not infer wait duration, away/lunch status');
    expect(detail().textContent).not.toMatch(/900|median|lunch: [0-9]|away: [0-9]|offered: [0-9]/);
    await click(container.querySelector<HTMLButtonElement>('[data-metric="answered"]')!);
    expect(recordsInput()).not.toHaveProperty('callStatus');
    expect(recordsInput()).not.toHaveProperty('timeWindow');
    expect(exact().records.total).toBe(45);
  });

  it('reconciles the selected period rather than mixing a today numerator with all-history missed counts', async () => {
    await render(); await change('desk-period', 'today');
    expectSummary(45, 55, 10); await expandBreakdown();
    expect(button('After 6pm: 0 missed')).toBeDefined();
    await click(button('10 missed / not answered'));
    expect(recordsInput()).toMatchObject({ period: 'today', selection: 'inbound_missed' });
    expect(exact().records.total).toBe(10);
    await change('desk-received', 'all'); await change('desk-period', 'all');
    expectSummary(46, 61, 15);
    expect(region().textContent).toContain('includes older backlog');
  });

  it('retains native/preview handler attribution and refuses a personal offered-call answer rate', async () => {
    fixture.calls.push(call(100, 'answered', '2026-12-08T16:00:00Z', { handlerId: 8, agentId: 80, agentName: 'Other Handler' }));
    await render(); expectSummary(46, 61, 15);
    mocks.preview = { id: 7, name: 'Fixture Handler' }; await render(); await expandBreakdown();
    expectSummary(45, 60, 15);
    expect(detail().textContent).toContain('captured attribution only, not an offered-call denominator');
    expect(detail().textContent).toContain('Personal answer rate remains unavailable');
    expect(region().textContent).not.toContain('%');
    await click(button('Before 9am: 6 missed'));
    expect(recordsInput()).toMatchObject({ handlerId: 7, timeWindow: 'before_hours', receivedWithinHours: 48 });
    expect(summaryInput()).toMatchObject({ handlerId: 7, receivedWithinHours: 48 });
    mocks.preview = null; mocks.user = { id: 42, role: 'user', name: 'Fixture Handler', handlerProfileId: 7 }; await render();
    expect(container.querySelector('#desk-handler')).toBeNull();
    expectSummary(45, 60, 15);
  });

  it('preserves handler/age/order filters on new drills while keeping record ordering separate from summary counts', async () => {
    await render(); await change('desk-handler', '7'); await change('desk-age', '24_48h'); await change('desk-sort', 'newest');
    expectSummary(0, 2, 2); await expandBreakdown();
    await click(button('Weekend: 2 missed'));
    expect(recordsInput()).toEqual({ period: 'all', receivedWithinHours: 48, receivedAgeBucket: '24_48h', sort: 'newest', handlerId: 7, selection: 'inbound_missed', timeWindow: 'weekend', offset: 0, limit: 5 });
    expect(summaryInput()).toEqual({ period: 'all', receivedWithinHours: 48, receivedAgeBucket: '24_48h', handlerId: 7 });
    expect(exact().records.total).toBe(2);
  });

  it('uses captured answered plus missed as a compatible denominator when optional performance is absent', async () => {
    mocks.omitPerformance = true; await render();
    expectSummary(45, 60, 15);
    mocks.omitBreakdown = true; await render(); await expandBreakdown();
    expect(region().textContent).toContain('Total inbound unavailable');
    expect(region().textContent).toContain('Missed count unavailable');
    expect(detail().textContent).toContain('Received-time and captured-outcome breakdowns are unavailable');
  });

  it('labels a zero retained cohort honestly without claiming a personal rate or fabricated outcomes', async () => {
    fixture.calls = []; fixture.intakes = []; await render();
    expectSummary(0, 0, 0); await expandBreakdown();
    expect(detail().textContent).toContain('No captured unanswered outcomes in this cohort');
    expect(region().textContent).not.toContain('100%');
  });

  it('hides stale denominator and missed evidence on errors or unavailable authorized data', async () => {
    await render(); mocks.error = new Error('offline'); await render();
    expect(container.querySelector('.cd-home-inbound-actions')).toBeNull();
    expect(detail()).toBeNull();
    expect(container.querySelector('[data-metric="answered"] strong')?.textContent).toBe('Unavailable');
    mocks.error = null; mocks.loading = true; await render();
    expect(container.querySelector('.cd-home-inbound-actions')).toBeNull();
    expect(detail()).toBeNull();
    expect(container.querySelector('[data-metric="answered"] strong')?.textContent).toBe('Loading…');
  });
});

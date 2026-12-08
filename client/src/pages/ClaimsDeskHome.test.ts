// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClaimsDeskSnapshotInput, ClaimsDeskScope } from '@shared/claimsDeskMetrics';
import { deriveClaimsDeskSnapshot, type ClaimsDeskEvidence, type MetricCall, type MetricIntake } from '../../../server/claimsDeskMetrics';
const mocks = vi.hoisted(() => ({
  user: { id: 41, role: 'admin', name: 'Native Admin', handlerProfileId: null } as any,
  preview: null as { id: number; name: string } | null,
  snapshot: vi.fn(), recordRefetch: vi.fn(), summaryRefetch: vi.fn(), training: vi.fn(), announcement: vi.fn(), trainingRefetch: vi.fn(), announcementRefetch: vi.fn(),
  trainingError: null as any, summaryError: null as any, recordError: null as any, fetching: false,
}));
vi.mock('@/_core/hooks/useAuth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('@/contexts/ImpersonationContext', () => ({ useImpersonation: () => ({ impersonating: mocks.preview, isImpersonating: !!mocks.preview }) }));
vi.mock('@/contexts/SoftphoneContext', () => ({ useSoftphone: () => ({ sdkReady: true, sdkError: null, callState: 'idle' }) }));
vi.mock('@/components/WhipLayout', () => ({ default: ({ children }: any) => children }));
vi.mock('@/components/ClaimsDeskAnnouncements', () => ({ default: () => null }));
vi.mock('@/components/ClaimsDeskCallbackPriority', () => ({ default: ({ onSelect }: any) => React.createElement('section', { 'aria-label': 'Callback priority' }, ['focus_overdue', 'focus_due_soon', 'intake_to_return'].map(value => React.createElement('button', { key: value, 'data-priority-selection': value, onClick: () => onSelect(value) }, `Priority ${value}`))) }));
vi.mock('@/lib/trpc', () => ({ trpc: {
  handlers: { list: { useQuery: () => ({ data: [{ id: 7, name: 'Actual Fixture Handler', role: 'handler', active: true }] }) } },
  claimsDesk: { snapshot: { useQuery: mocks.snapshot }, focus: { useQuery: () => ({ data: { scope: mocks.preview || mocks.user?.role !== 'admin' ? { kind: 'handler', handlerId: mocks.preview?.id ?? mocks.user?.handlerProfileId, sourceHandlerIds: [mocks.preview?.id ?? mocks.user?.handlerProfileId], handlerName: mocks.preview?.name ?? mocks.user?.name } : { kind: 'all', handlerId: null, handlerName: null, sourceHandlerIds: [] }, overdue: 12, dueSoon: 0, outsideHoursMissed: 0 }, refetch: vi.fn() }) } },
  training: { academySummary: { useQuery: mocks.training } },
  announcements: { getDashboardMessage: { useQuery: mocks.announcement } },
} }));
vi.mock('recharts', async () => {
  const R = await import('react');
  const Data = R.createContext<any[]>([]);
  return {
    ResponsiveContainer: ({ children }: any) => children,
    BarChart: ({ data, children }: any) => R.createElement(Data.Provider, { value: data }, children),
    Bar: ({ dataKey, onClick }: any) => R.createElement('div', { 'data-chart-series': dataKey }, R.useContext(Data).map(payload => R.createElement('button', { key: payload.day ?? payload.week, 'aria-label': `Chart ${dataKey} ${payload.day ?? payload.week}`, onClick: () => onClick({ payload }) }, 'Open chart cohort'))),
    CartesianGrid: () => null, XAxis: () => null, YAxis: () => null, Tooltip: () => null, ReferenceLine: () => null,
  };
});
import ClaimsDeskHome, { CLAIMS_QUALITY_URL, CLAIMS_REPORTS_URL, deskScopeMatches } from './ClaimsDeskHome';
import { HomeChartBar, HomeChartTooltip } from '@/components/ClaimsDeskHomeCharts';
const now = new Date('2026-12-08T18:00:00Z');
const all: ClaimsDeskScope = { kind: 'all', handlerId: null, handlerName: null, sourceHandlerIds: [] };
const handler: ClaimsDeskScope = { kind: 'handler', handlerId: 7, handlerName: 'Actual Fixture Handler', sourceHandlerIds: [7] };
function evidence(): ClaimsDeskEvidence {
  const calls: MetricCall[] = [];
  const intakes: MetricIntake[] = [];
  // Twelve distinct, linked overdue voicemails; six yesterday, six last week.
  for (let id = 1; id <= 12; id++) {
    const startedAt = new Date(`${id <= 6 ? '2026-12-07' : '2026-12-01'}T15:${String(id).padStart(2, '0')}:00Z`);
    calls.push({ id, aircallCallId: String(id), direction: 'inbound', status: 'voicemail', startedAt, endedAt: startedAt, handlerId: 7, agentId: 70, agentName: handler.handlerName, intakeRecordId: id, hasVoicemail: true, callerName: `Fixture caller ${id}`, callerPhone: '5550000000', callerOrg: null, callerType: 'member', callSummary: 'Real fixture call evidence', callSource: 'ring_group' });
    intakes.push({ id, aircallCallId: String(id), createdAt: startedAt, handlerId: 7, handlerName: handler.handlerName, status: 'open', source: 'voicemail', routingMethod: 'ivr', labels: '[]', callbackAt: null, hasLocalNote: false, callerName: `Fixture caller ${id}`, callerPhone: '5550000000', callerOrg: null, callerType: 'member', message: `Fixture summary ${id}` });
  }
  // Six today and two prior-weekday answered calls with stable call identity.
  for (let id = 13; id <= 20; id++) calls.push({ ...calls[0], id, aircallCallId: String(id), intakeRecordId: null, hasVoicemail: false, status: 'answered', startedAt: new Date(`${id <= 18 ? '2026-12-08' : '2026-12-01'}T16:00:00Z`) });
  // A returned-on-time intake, for a real callback numerator and denominator.
  intakes.push({ ...intakes[0], id: 21, aircallCallId: null, createdAt: new Date('2026-12-07T15:00:00Z'), callbackAt: new Date('2026-12-07T16:00:00Z'), status: 'closed' });
  return { handlers: [{ id: 7, name: handler.handlerName!, aircallUserId: 70, active: true }], calls, intakes, callbacks: [] };
}
let fixture: ClaimsDeskEvidence;
let root: Root;
let container: HTMLDivElement;
async function render(allHistory = true) { await act(async () => root.render(React.createElement(ClaimsDeskHome))); if (allHistory && summaryInput().receivedWithinHours === 48) await changeSelect('#desk-received', 'all'); }
async function click(element: HTMLElement) { await act(async () => element.click()); }
function button(text: string) { return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent?.includes(text))!; }
function aria(label: string) { return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(b => b.getAttribute('aria-label') === label)!; }
function recordsInput(): ClaimsDeskSnapshotInput { return mocks.snapshot.mock.calls.filter(c => c[0].limit !== undefined).at(-1)![0]; }
function summaryInput(): ClaimsDeskSnapshotInput { return mocks.snapshot.mock.calls.filter(c => c[0].limit === undefined).at(-1)![0]; }
async function expand(label: string) { const toggle = container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!; if (toggle.getAttribute('aria-expanded') !== 'true') await click(toggle); }
async function changeSelect(selector: string, value: string) { await expand('Filters'); await act(async () => { const select = container.querySelector<HTMLSelectElement>(selector)!; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value); select.dispatchEvent(new Event('change', { bubbles: true })); }); }
async function changePeriod(period: string) { await changeSelect('#desk-period', period); }
const rows = () => Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr[data-record-key]'));
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.history.replaceState(null, '', '/');
  mocks.user = { id: 41, role: 'admin', name: 'Native Admin', handlerProfileId: null }; mocks.preview = null;
  mocks.trainingError = mocks.summaryError = mocks.recordError = null; mocks.fetching = false;
  fixture = evidence();
  mocks.snapshot.mockImplementation((input: ClaimsDeskSnapshotInput) => {
    const isRecords = input.limit !== undefined;
    return { data: deriveClaimsDeskSnapshot(fixture, input, now, input.handlerId ? handler : all), error: isRecords ? mocks.recordError : mocks.summaryError, isFetching: mocks.fetching, refetch: isRecords ? mocks.recordRefetch : mocks.summaryRefetch };
  });
  mocks.training.mockImplementation(() => ({ data: { completed: 2, total: 36, viewer: { accountLinked: true } }, error: mocks.trainingError, refetch: mocks.trainingRefetch }));
  mocks.announcement.mockReturnValue({ data: { viewer: { name: 'Native Admin' } }, refetch: mocks.announcementRefetch });
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
describe('Claims Desk home actual rendered integration', () => {
  it('defaults to received past 48 hours and opens real matching records with visible focus, title and count', async () => {
    const scroll = vi.fn();
    const previousScroll = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    try {
      await render(false);
      expect(recordsInput()).toMatchObject({ receivedWithinHours: 48, sort: 'oldest', selection: 'overdue' });
      expect(summaryInput()).toMatchObject({ receivedWithinHours: 48 });
      expect(container.querySelector('[data-metric="overdue"] strong')?.textContent).toBe('6');
      expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 5 of 6');
      expect(rows().map(row => row.dataset.recordKey)).toEqual(['intake:1', 'intake:2', 'intake:3', 'intake:4', 'intake:5']);
      expect(rows()[0].textContent).toContain('ago · elapsed');
      expect(rows()[0].textContent).toContain('business wait');
      await click(container.querySelector<HTMLButtonElement>('[data-metric="overdue"]')!);
      const target = container.querySelector<HTMLElement>('[aria-label="Selected metric supporting records"]')!;
      expect(document.activeElement).toBe(target);
      expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
      expect(target.textContent).toContain('Supporting records opened:');
      expect(target.textContent).toContain('received past 48 hours');
      expect(target.textContent).toContain('6 matching records');
      expect(rows()[0].querySelector('a')?.getAttribute('href')).toBe('/intake/1');
      await changeSelect('#desk-received', '24');
      expect(summaryInput().receivedWithinHours).toBe(24);
      expect(recordsInput().receivedWithinHours).toBe(24);
      await changeSelect('#desk-received', '168');
      expect(recordsInput().receivedWithinHours).toBe(168);
      await changeSelect('#desk-received', 'all');
      expect(recordsInput()).not.toHaveProperty('receivedWithinHours');
      expect(container.querySelector('[data-metric="overdue"] strong')?.textContent).toBe('12');
    } finally { HTMLElement.prototype.scrollIntoView = previousScroll; }
  });
  it('every card, accessible chart cohort and header drill focuses the exact record table', async () => {
    await render(false);
    await expand('View inbound chart data');
    const selectors = ['[data-metric="answered"]', '[data-metric="voicemails"]', '[data-metric="overdue"]', '[data-metric="no_note"]', '[aria-label="2026-12-08: 6 answered calls"]'];
    for (const selector of selectors) {
      await click(container.querySelector<HTMLButtonElement>(selector)!);
      const target = container.querySelector<HTMLElement>('[aria-label="Selected metric supporting records"]')!;
      expect(document.activeElement).toBe(target);
      const exact = deriveClaimsDeskSnapshot(fixture, recordsInput(), now, all);
      expect(target.textContent).toContain(`${exact.records.total} matching records.`);
      expect(recordsInput().receivedWithinHours).toBe(48);
    }
    await click(button('callbacks are past'));
    expect(recordsInput()).toMatchObject({ receivedWithinHours: 48, selection: 'overdue' });
  });
  it('retains handler/received-age/sort cohorts on pagination and never exposes the admin selector to handlers', async () => {
    await render(false);
    await changeSelect('#desk-handler', '7');
    await changeSelect('#desk-age', '24_48h');
    await changeSelect('#desk-sort', 'newest');
    expect(recordsInput()).toMatchObject({ handlerId: 7, receivedWithinHours: 48, receivedAgeBucket: '24_48h', sort: 'newest', offset: 0 });
    expect(summaryInput()).toMatchObject({ handlerId: 7, receivedWithinHours: 48, receivedAgeBucket: '24_48h' });
    await click(aria('Next records'));
    expect(recordsInput()).toMatchObject({ handlerId: 7, receivedAgeBucket: '24_48h', offset: 5 });
    mocks.user = { id: 42, role: 'user', name: 'Handler', handlerProfileId: 7 }; await render(false);
    expect(container.querySelector('#desk-handler')).toBeNull();
    expect(recordsInput().handlerId).toBe(7);
  });
  it('does not display a previous all-team or other-handler response while own/preview scope is pending', async () => {
    mocks.preview = { id: 7, name: handler.handlerName! };
    mocks.snapshot.mockImplementation(() => ({ data: deriveClaimsDeskSnapshot(fixture, {}, now, all), isFetching: true, refetch: mocks.recordRefetch }));
    await render(false);
    expect(container.querySelector('[data-metric="overdue"] strong')?.textContent).toBe('Loading…');
    expect(rows()).toHaveLength(0);
    expect(deskScopeMatches(all, 7, true)).toBe(false);
    expect(deskScopeMatches(handler, 8, true)).toBe(false);
    expect(deskScopeMatches(handler, 7, false)).toBe(false);
  });
  it('uses only the server own-viewer birthday flag and retains normal greeting otherwise', async () => {
    mocks.announcement.mockReturnValue({ data: { viewer: { name: 'Birthday Handler', isBirthday: true } }, refetch: mocks.announcementRefetch });
    await render(false);
    expect(container.querySelector('h1')?.textContent).toBe('Happy birthday, Birthday');
    mocks.preview = { id: 7, name: 'Preview Handler' };
    mocks.announcement.mockReturnValue({ data: { viewer: { name: 'Preview Handler', isBirthday: false } }, refetch: mocks.announcementRefetch });
    await render(false);
    expect(container.querySelector('h1')?.textContent).toBe('Good afternoon, Preview');
  });
  it('refreshes mutable callback evidence without fabricated rows, dropped dispositions or stale counts', async () => {
    await render(false);
    expect(container.querySelector('[data-metric="overdue"] strong')?.textContent).toBe('6');
    const returned = fixture.intakes.find(record => record.id === 1)!;
    // A real telephone attempt changes current return state; keep the exact
    // source disposition rather than treating an email or status as a call.
    fixture.callbacks.push({ id: 100, intakeId: returned.id, calledAt: new Date('2026-12-08T17:00:00Z'), disposition: 'no_answer', handlerName: handler.handlerName });
    mocks.recordRefetch.mockImplementation(async () => undefined);
    await click(aria('Refresh metrics'));
    await render(false);
    expect(mocks.recordRefetch).toHaveBeenCalled();
    expect(mocks.summaryRefetch).toHaveBeenCalled();
    expect(container.querySelector('[data-metric="overdue"] strong')?.textContent).toBe('5');
    expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 5 of 5');
    expect(rows().some(row => row.dataset.recordKey === 'intake:1')).toBe(false);
    expect(fixture.callbacks[0].disposition).toBe('no_answer');
    await click(aria('Chart rate 2026-12-07'));
    expect(rows().some(row => row.dataset.recordKey === 'intake:1')).toBe(true);
    expect(rows().find(row => row.dataset.recordKey === 'intake:1')?.textContent).toContain('Returned');
  });
  it('opens the exact retained call record, not a broad caller search, and hides it on a scope change', async () => {
    await render(false);
    await click(container.querySelector<HTMLButtonElement>('[data-metric="answered"]')!);
    const open = container.querySelector<HTMLButtonElement>('[aria-label="Open call 13"]')!;
    expect(open).not.toBeNull();
    await click(open);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Retained call 13');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Exact captured record');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Real fixture call evidence');
    mocks.preview = { id: 7, name: handler.handlerName! };
    mocks.snapshot.mockImplementation(() => ({ data: undefined, isFetching: true, refetch: mocks.recordRefetch }));
    await render(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  it('keeps the two snapshot query meanings and defaults exact overdue records oldest first', async () => {
    await render();
    expect(recordsInput()).toEqual({ period: 'all', selection: 'overdue', offset: 0, limit: 5, sort: 'oldest' });
    expect(summaryInput()).toEqual({ period: 'all' });
    expect(mocks.snapshot.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('[data-metric="overdue"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 5 of 12');
    expect(rows().map(row => row.dataset.recordKey)).toEqual(['intake:7', 'intake:8', 'intake:9', 'intake:10', 'intake:11']);
    expect(rows()[0].textContent).toContain('Fixture summary 7');
    expect(rows()[0].querySelector('.cd-danger')).not.toBeNull();
    expect(container.querySelectorAll('thead th')).toHaveLength(6);
  });
  it('all four card counts open the exact same selection and reset pagination', async () => {
    await render();
    for (const key of ['answered', 'voicemails', 'overdue', 'no_note']) {
      await click(container.querySelector<HTMLButtonElement>(`[data-metric="${key}"]`)!);
      const snapshot = deriveClaimsDeskSnapshot(fixture, recordsInput(), now, all);
      expect(snapshot.records.total).toBe(snapshot.cards[key as keyof typeof snapshot.cards].count);
      expect(recordsInput()).toMatchObject({ selection: key, offset: 0, limit: 5 });
      expect(container.querySelector('.cd-showing')?.textContent).toBe(`Showing ${snapshot.records.rows.length} of ${snapshot.records.total}`);
    }
  });
  it('pages forward and backward within the exact card cohort while retaining the period', async () => {
    await render(); await changePeriod('30d'); await click(container.querySelector<HTMLButtonElement>('[data-metric="voicemails"]')!);
    await click(aria('Next records'));
    expect(recordsInput()).toEqual({ period: '30d', selection: 'voicemails', offset: 5, limit: 5, sort: 'oldest' });
    expect(rows().map(row => row.dataset.recordKey)).toEqual(['intake:12', 'intake:1', 'intake:2', 'intake:3', 'intake:4']);
    await click(aria('Next records'));
    expect(rows()).toHaveLength(2); expect(aria('Next records').disabled).toBe(true);
    await click(aria('Previous records')); expect(recordsInput().offset).toBe(5);
    await click(container.querySelector<HTMLButtonElement>('[data-metric="overdue"]')!); expect(recordsInput().offset).toBe(0);
  });
  it('today header counts use today without replacing selected-period summary and preserve it on paging', async () => {
    await render(); await changePeriod('all');
    await click(button('% of inbound calls were answered today'));
    expect(recordsInput()).toEqual({ period: 'today', selection: 'inbound', offset: 0, limit: 5, sort: 'oldest' });
    expect(summaryInput()).toEqual({ period: 'all' }); expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 5 of 6');
    await click(aria('Next records')); expect(recordsInput()).toMatchObject({ period: 'today', selection: 'inbound', offset: 5 });
    await expand('View inbound breakdown'); await click(container.querySelector<HTMLButtonElement>('.cd-definition button')!); expect(recordsInput()).toMatchObject({ period: 'today', selection: 'answered', offset: 0 });
    await click(button('6 received today')); expect(recordsInput()).toMatchObject({ period: 'today', selection: 'inbound' });
  });
  it('chart segments and collapsed accessible chart data retain exact day/week on pagination without permanent linklists', async () => {
    await render();
    expect(container.querySelector('.cd-chart-record-links')).toBeNull();
    expect(container.querySelector('.cd-callback-links')).toBeNull();
    expect(container.querySelector('.cd-home-chart-table')).toBeNull();
    expect(container.querySelector('[aria-label="View inbound chart data"]')?.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('[aria-label="View callback chart data"]')?.getAttribute('aria-expanded')).toBe('false'); await changePeriod('today');
    await click(aria('Chart missed 2026-12-07'));
    expect(recordsInput()).toEqual({ period: 'today', selection: 'inbound_missed', day: '2026-12-07', offset: 0, limit: 5, sort: 'oldest' });
    expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 5 of 6');
    await click(aria('Next records')); expect(recordsInput()).toMatchObject({ day: '2026-12-07', offset: 5 });
    await expand('View inbound chart data'); await click(aria('2026-12-08: 6 answered calls')); expect(recordsInput()).toMatchObject({ day: '2026-12-08', selection: 'answered', offset: 0 });
    await click(aria('Chart rate 2026-12-07'));
    expect(recordsInput()).toEqual({ period: 'today', selection: 'callbacks', week: '2026-12-07', offset: 0, limit: 5, sort: 'oldest' });
    expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 5 of 7');
    await click(aria('Next records')); expect(recordsInput()).toMatchObject({ week: '2026-12-07', offset: 5 });
    await expand('View callback chart data');
    await click(aria('Week of 2026-12-07: 1 on time callbacks'));
    expect(recordsInput()).toMatchObject({ week: '2026-12-07', selection: 'callbacks_on_time', offset: 0 });
    expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 1 of 1');
  });
  it('opens only the real oldest overdue row, labels it clearly, and can return to the entire backlog', async () => {
    await render(); await click(aria('Next records')); await click(button('the oldest has waited'));
    expect(recordsInput()).toEqual({ period: 'all', selection: 'overdue', offset: 0, limit: 1, sort: 'oldest' });
    expect(container.querySelector('.cd-records h2')?.textContent).toBe('Oldest overdue callback · earliest received · all received history · includes older backlog');
    expect(rows().map(r => r.dataset.recordKey)).toEqual(['intake:7']);
    expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 1 of 1'); expect(aria('Next records').disabled).toBe(true);
    await click(button('View all overdue callbacks')); expect(recordsInput()).toMatchObject({ limit: 5, offset: 0 });
    expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 5 of 12');
  });
  it('opens exact all-time intake backlog and available reconciliation collections, never plain linked/unmatched counts', async () => {
    await render(); await changePeriod('today'); await click(button('12 to return'));
    expect(recordsInput()).toMatchObject({ selection: 'intake_to_return', period: 'today' });
    expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 5 of 12');
    await changePeriod('all');
    const notes = container.querySelector('.cd-metric-notes')!;
    const buttons = notes.querySelectorAll<HTMLButtonElement>('button');
    await click(buttons[0]); expect(recordsInput().selection).toBe('voicemail_received');
    expect(deriveClaimsDeskSnapshot(fixture, recordsInput(), now, all).records.total).toBe(Number(buttons[0].textContent));
    await click(buttons[1]); expect(recordsInput().selection).toBe('intake_received');
    expect(deriveClaimsDeskSnapshot(fixture, recordsInput(), now, all).records.total).toBe(Number(buttons[1].textContent));
    expect(notes.textContent).not.toContain('Linked voicemail intakes:'); expect(notes.textContent).not.toContain('unmatched call history:');
  });
  it('training progress links to Training and all Claims Desk header links open the approved destination', async () => {
    await render();
    const training = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).find(a => a.textContent === '2 of 36 passed')!;
    expect(training.getAttribute('href')).toBe('/training');
    const approvedUrl = 'https://claude.ai/artifact/D4cSrZQwaMKCtiooyq8EQg';
    expect(CLAIMS_QUALITY_URL).toBe(approvedUrl); expect(CLAIMS_REPORTS_URL).toBe(approvedUrl);
    const headerLinks = Array.from(container.querySelectorAll<HTMLAnchorElement>('.cd-pulse-actions a'));
    expect(headerLinks.map(a => a.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['Claims Pulse', 'Claims Quality']);
    for (const link of headerLinks) {
      expect(link.href).toBe(approvedUrl);
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
    }
    mocks.trainingError = new Error('offline'); await render(); expect(container.textContent).toContain('Progress unavailable'); expect(container.textContent).not.toContain('2 of 36 passed');
  });
  it('renders handler rate explicitly unavailable, not "No inbound calls" or attribution-derived 100%', async () => {
    mocks.preview = { id: 7, name: handler.handlerName! }; await render();
    expect(recordsInput().handlerId).toBe(7); expect(summaryInput().handlerId).toBe(7);
    expect(container.querySelector('.cd-greeting p')?.textContent).toContain('Your answer rate is unavailable');
    expect(container.querySelector('.cd-greeting p')?.textContent).not.toContain('No inbound');
    await expand('View inbound breakdown');
    expect(container.querySelector('.cd-definition')?.textContent).toContain('Attributed inbound volume (not a handler answer rate)');
    expect(container.querySelector('.cd-definition')?.textContent).not.toContain('%');
    expect(container.querySelector('[data-metric="answered"] .cd-status')?.textContent).toBe('Unavailable');
    expect(mocks.training).toHaveBeenLastCalledWith({ previewHandlerId: 7 }, expect.anything());
  });
  it('native/preview scope changes immediately reset page, retain selected day, and refresh scope-specific queries', async () => {
    await render(); await click(aria('Chart missed 2026-12-07')); await click(aria('Next records'));
    expect(recordsInput().offset).toBe(5);
    mocks.preview = { id: 7, name: handler.handlerName! }; await render();
    expect(recordsInput()).toMatchObject({ handlerId: 7, day: '2026-12-07', offset: 0 });
    expect(mocks.recordRefetch).toHaveBeenCalledTimes(1); expect(mocks.summaryRefetch).toHaveBeenCalledTimes(1);
    await click(aria('Next records')); expect(recordsInput().offset).toBe(5);
    mocks.preview = null; await render();
    expect(recordsInput()).toEqual({ period: 'all', selection: 'inbound_missed', day: '2026-12-07', offset: 0, limit: 5, sort: 'oldest' });
    expect(summaryInput()).toEqual({ period: 'all' });
    expect(mocks.recordRefetch).toHaveBeenCalledTimes(2); expect(mocks.summaryRefetch).toHaveBeenCalledTimes(2);
    expect(mocks.trainingRefetch).toHaveBeenCalledTimes(2); expect(mocks.announcementRefetch).toHaveBeenCalledTimes(2);
  });
  it('own handler identity participates in both snapshot keys and survives paginated selection', async () => {
    mocks.user = { id: 42, role: 'user', name: 'Handler', handlerProfileId: 7 }; await render();
    expect(summaryInput()).toEqual({ period: 'all', handlerId: 7 });
    await click(aria('Next records')); expect(recordsInput()).toMatchObject({ handlerId: 7, offset: 5, selection: 'overdue' });
    expect(mocks.training).toHaveBeenLastCalledWith({ previewHandlerId: null }, expect.anything());
  });
  it('makes current backlog and note history limitations visible rather than inventing daily changes', async () => {
    await render();
    for (const key of ['overdue', 'voicemails', 'no_note']) {
      const card = container.querySelector(`[data-metric="${key}"]`)!;
      expect(card.textContent).toContain('Historical backlog/note state is not retained; comparison unavailable');
      expect(card.textContent).toContain('historical trend unavailable');
    }
    const answered = container.querySelector('[data-metric="answered"]')!;
    expect(answered.textContent).toContain('Higher today'); expect(answered.textContent).not.toContain('+4');
    expect(answered.textContent).toContain('equal elapsed time');
    await expand('View callback chart data');
    expect(container.textContent).toContain('not a historical weekly snapshot');
  });
  it('fails visibly on summary or record errors, does not expose stale counts, and retains refresh behavior', async () => {
    await render(); mocks.summaryError = new Error('offline'); await render();
    expect(container.querySelector('.cd-greeting p')?.textContent).toContain('Live metrics are unavailable');
    expect(container.querySelector('[data-metric="overdue"] strong')?.textContent).toBe('Unavailable');
    mocks.recordError = new Error('offline'); await render(); expect(container.textContent).toContain('Records could not load'); expect(rows()).toHaveLength(0);
    await click(aria('Refresh metrics')); expect(mocks.recordRefetch).toHaveBeenCalled(); expect(mocks.summaryRefetch).toHaveBeenCalled();
  });
  it('collapsed chart data exposes exact inbound/day and callback numerator/denominator records, not a linklist', async () => {
    await render(false);
    expect(container.querySelectorAll('.cd-home-chart-table')).toHaveLength(0);
    await expand('View inbound chart data');
    await click(aria('2026-12-08: 6 inbound calls'));
    expect(recordsInput()).toMatchObject({ selection: 'inbound', day: '2026-12-08', receivedWithinHours: 48, offset: 0 });
    expect(summaryInput()).toEqual({ period: 'all', receivedWithinHours: 48 });
    await expand('View callback chart data');
    const week = deriveClaimsDeskSnapshot(fixture, {}, now, all).callbackWeeks.find(row => row.week === '2026-12-07')!;
    await click(aria(`Week of ${week.week}: ${week.total} eligible callbacks`));
    expect(recordsInput()).toMatchObject({ selection: 'callbacks', week: week.week, receivedWithinHours: 48, offset: 0 });
    await click(aria(`Week of ${week.week}: ${week.onTime} on time callbacks`));
    expect(recordsInput()).toMatchObject({ selection: 'callbacks_on_time', week: week.week, receivedWithinHours: 48, offset: 0 });
    await click(aria('View callback chart data'));
    expect(container.querySelector('[aria-label="Callbacks returned within four business hours"] table')).toBeNull();
    expect(container.querySelector('.cd-chart-record-links')).toBeNull();
    mocks.summaryError = new Error('offline'); await render(false);
    expect(container.querySelectorAll('.cd-home-chart-table')).toHaveLength(0);
    expect(container.querySelector('[aria-label="View inbound chart data"]')).toBeNull();
  });
  it('retains protected-query enablement and bounded retry without retrying authentication/scope failures', async () => {
    await render(false);
    for (const [, options] of mocks.snapshot.mock.calls) {
      expect(options).toMatchObject({ enabled: true, staleTime: 15000, refetchInterval: 60000, refetchOnMount: 'always', refetchOnWindowFocus: true });
      for (const code of ['UNAUTHORIZED', 'FORBIDDEN', 'BAD_REQUEST']) expect(options.retry(0, { data: { code } })).toBe(false);
      expect(options.retry(1, { data: { code: 'INTERNAL_SERVER_ERROR' } })).toBe(true);
      expect(options.retry(2, { data: { code: 'INTERNAL_SERVER_ERROR' } })).toBe(false);
    }
    mocks.user = null; await render(false);
    expect(mocks.snapshot.mock.calls.at(-1)![1].enabled).toBe(false);
    expect(container.querySelectorAll('.cd-home-chart-table')).toHaveLength(0);
    expect(container.querySelector('.cd-home-inbound-actions')).toBeNull();
  });
  it('custom SVG bars provide Enter, Space and touch/click access without duplicate parent activation', async () => {
    const row = deriveClaimsDeskSnapshot(fixture, {}, now, all).inboundWeek.find(day => day.day === '2026-12-08')!;
    const onSelect = vi.fn(); const parentClick = vi.fn();
    await act(async () => root.render(React.createElement('svg', { onClick: parentClick }, React.createElement(HomeChartBar, { x: 3, y: 4, width: 20, height: 40, fill: '#5c56cd', payload: row, label: payload => `${payload.day}: ${payload.answered} answered / ${payload.received} inbound`, onSelect: payload => onSelect(payload.answeredSelection) }))));
    const bar = container.querySelector<SVGRectElement>('rect')!;
    expect(bar.getAttribute('role')).toBe('button'); expect(bar.getAttribute('tabindex')).toBe('0');
    expect(bar.getAttribute('aria-controls')).toBe('metric-records'); expect(bar.getAttribute('aria-label')).toBe('2026-12-08: 6 answered / 6 inbound');
    for (const key of ['Enter', ' ']) await act(async () => { bar.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
    await act(async () => { bar.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(onSelect).toHaveBeenCalledTimes(3); expect(parentClick).not.toHaveBeenCalled();
    for (const [selection] of onSelect.mock.calls) expect(selection).toEqual(row.answeredSelection);
    await act(async () => root.render(React.createElement('svg', null, React.createElement(HomeChartBar, { width: 20, height: 0, payload: row, label: () => 'Zero cohort', onSelect }))));
    expect(container.querySelector('[role="button"]')).toBeNull();
  });
  it('rich chart tooltips retain exact captured inbound and callback counts, including excluded evidence', async () => {
    const snapshot = deriveClaimsDeskSnapshot(fixture, {}, now, all);
    const inbound = snapshot.inboundWeek.find(day => day.day === '2026-12-07')!;
    await act(async () => root.render(React.createElement(HomeChartTooltip, { active: true, payload: [{ payload: inbound }] })));
    expect(container.textContent).toContain('0 answered / 6 total inbound');
    expect(container.textContent).toContain('6 not answered (including voicemail)');
    const week = snapshot.callbackWeeks.find(row => row.week === '2026-12-07')!;
    await act(async () => root.render(React.createElement(HomeChartTooltip, { active: true, callback: true, payload: [{ payload: week }] })));
    expect(container.textContent).toContain(`${week.onTime} on time / ${week.total} eligible`);
    expect(container.textContent).toContain(`${week.late} late · ${week.overdue} currently overdue`);
    expect(container.textContent).toContain(`${week.pending} pending · ${week.excludedClosedWithoutCallback} closed without contact attempt (excluded)`);
    await act(async () => root.render(React.createElement(HomeChartTooltip, { active: true, callback: true, payload: [{ payload: { ...week, rate: null, total: 0, onTime: 0 } }] })));
    expect(container.textContent).toContain('No eligible callbacks'); expect(container.textContent).not.toContain('100%');
  });
  it('shows a trophy/crown badge only to the exact current winner and follows Handler View without reload', async () => {
    const awards = [{ id: 22, category: 'mvp', message: 'First Party: Fictional Winner.\nLiability: Fictional Liability.', isActive: true, startsAt: new Date(Date.now() - 1000), createdAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86400000) }];
    const badge = () => container.querySelector('[aria-label="Your weekly MVP recognition"]');
    mocks.user = { id: 42, role: 'user', name: 'Fictional Winner', handlerProfileId: 7 };
    mocks.announcement.mockReturnValue({ data: { viewer: { name: mocks.user.name, isHandlerPreview: false }, activeAnnouncements: awards }, refetch: mocks.announcementRefetch });
    await render(false);
    expect(badge()?.textContent).toContain('Weekly MVP');
    expect(badge()?.textContent).toContain('First Party team');
    expect(badge()?.querySelector('svg.lucide-trophy')).not.toBeNull();
    expect(badge()?.textContent).toContain('👑');
    mocks.user = { id: 41, role: 'admin', name: 'Native Admin', handlerProfileId: null };
    mocks.preview = { id: 7, name: 'Fictional Liability' };
    // A stale native-viewer feed must not paint the previous winner's badge.
    await render(false); expect(badge()).toBeNull();
    mocks.announcement.mockReturnValue({ data: { viewer: { name: 'Fictional Liability', isHandlerPreview: true }, activeAnnouncements: awards }, refetch: mocks.announcementRefetch });
    await render(false); expect(badge()?.textContent).toContain('Liability team');
    mocks.preview = { id: 7, name: 'Fictional Nonwinner' }; await render(false); expect(badge()).toBeNull();
    mocks.preview = null;
    mocks.announcement.mockReturnValue({ data: { viewer: { name: 'Native Admin', isHandlerPreview: false }, activeAnnouncements: awards }, refetch: mocks.announcementRefetch });
    await render(false); expect(badge()).toBeNull();
    await changeSelect('#desk-handler', '7'); expect(badge()).toBeNull();
  });
  it('removes a winner badge on feed errors, archive, expiry and sign-out without replacing the normal birthday greeting', async () => {
    mocks.user = { id: 42, role: 'user', name: 'Fictional Winner', handlerProfileId: 7 };
    const award = { id: 22, category: 'mvp', message: 'First Party: Fictional Winner.', isActive: true, startsAt: new Date(Date.now() - 1000), createdAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86400000) };
    const response = { viewer: { name: mocks.user.name, isHandlerPreview: false, isBirthday: true }, activeAnnouncements: [award] };
    const badge = () => container.querySelector('[aria-label="Your weekly MVP recognition"]');
    mocks.announcement.mockReturnValue({ data: response, refetch: mocks.announcementRefetch });
    await render(false); expect(badge()).not.toBeNull(); expect(container.querySelector('h1')?.textContent).toBe('Happy birthday, Fictional');
    mocks.announcement.mockReturnValue({ data: response, error: new Error('Feed failed'), refetch: mocks.announcementRefetch });
    await render(false); expect(badge()).toBeNull();
    mocks.announcement.mockReturnValue({ data: response, refetch: mocks.announcementRefetch });
    award.isActive = false; await render(false); expect(badge()).toBeNull();
    award.isActive = true; award.endsAt = new Date(Date.now() - 1); await render(false); expect(badge()).toBeNull();
    award.endsAt = new Date(Date.now() + 86400000); mocks.user = null; await render(false); expect(badge()).toBeNull();
  });
  it('places Today’s focus directly after Your tools and before Calls at a glance', async () => {
    await render(false);
    const tools = container.querySelector('[aria-label="Your tools"]')!;
    expect(tools.previousElementSibling?.getAttribute('aria-label')).toBe('Callback priority');
    expect(tools.nextElementSibling?.getAttribute('aria-labelledby')).toBe('desk-focus-title');
    expect(tools.nextElementSibling?.nextElementSibling?.getAttribute('aria-label')).toBe('Calls at a glance');
    expect(container.querySelectorAll('#desk-focus-title')).toHaveLength(1);
  });
  it('opens all current team backlog from Focus while retaining the independent selected handler/report filters', async () => {
    await render(false); await changeSelect('#desk-handler', '7'); await changeSelect('#desk-age', '24_48h'); await changeSelect('#desk-sort', 'newest'); await changePeriod('today');
    const previousSummary = summaryInput();
    await click(container.querySelector<HTMLButtonElement>('[data-focus-selection="focus_overdue"]')!);
    expect(recordsInput()).toEqual({ period: 'all', sort: 'oldest', selection: 'focus_overdue', offset: 0, limit: 5 });
    expect(summaryInput()).toEqual(previousSummary);
    const region = container.querySelector<HTMLElement>('[aria-label="Selected metric supporting records"]')!;
    expect(document.activeElement).toBe(region); expect(region.textContent).toContain('12 matching records.'); expect(region.textContent).toContain('all retained history · Claims team · oldest first');
    expect(region.textContent).not.toContain('received past 48 hours');
    await click(aria('Next records')); expect(recordsInput()).toMatchObject({ offset: 5, selection: 'focus_overdue' }); expect(rows()).toHaveLength(5);
    await changeSelect('#desk-sort', 'newest'); expect(recordsInput()).toMatchObject({ selection: 'overdue', handlerId: 7, receivedWithinHours: 48, receivedAgeBucket: '24_48h', period: 'today', sort: 'newest' });
  });
  it('never widens personal Focus drills in a handler preview or native handler view', async () => {
    mocks.preview = { id: 7, name: handler.handlerName! }; await render(false);
    await click(container.querySelector<HTMLButtonElement>('[data-focus-selection="focus_overdue"]')!);
    expect(recordsInput()).toEqual({ period: 'all', sort: 'oldest', selection: 'focus_overdue', handlerId: 7, offset: 0, limit: 5 });
    expect(summaryInput()).toEqual({ period: 'all', receivedWithinHours: 48, handlerId: 7 });
    mocks.preview = null; mocks.user = { id: 42, role: 'user', name: handler.handlerName, handlerProfileId: 7 }; await render(false);
    await click(container.querySelector<HTMLButtonElement>('[data-focus-selection="focus_overdue"]')!);
    expect(recordsInput().handlerId).toBe(7); expect(recordsInput()).not.toHaveProperty('receivedWithinHours'); expect(container.querySelector('#desk-handler')).toBeNull();
  });
});


describe('native current MVP cutoff in the mounted Home header', () => {
  it('removes the badge exactly at Tuesday 3pm Eastern without refetch, reload or birthday changes', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-08T19:59:59.999Z'));
    try {
      mocks.user = { id: 42, role: 'user', name: 'Fictional Winner', handlerProfileId: 7 };
      const award = { id: 8700005, category: 'mvp', message: 'First Party: Fictional Winner.', isActive: true, startsAt: new Date('2026-12-02T22:37:21Z'), createdAt: new Date('2026-12-02T22:37:21Z'), endsAt: new Date('2026-12-09T22:37:21Z') };
      mocks.announcement.mockReturnValue({ data: { viewer: { name: 'Fictional Winner', isHandlerPreview: false, isBirthday: true }, activeAnnouncements: [award] }, refetch: mocks.announcementRefetch });
      await render(false);
      expect(container.querySelector('[aria-label="Your weekly MVP recognition"]')).not.toBeNull();
      await act(async () => { vi.advanceTimersByTime(1); });
      expect(container.querySelector('[aria-label="Your weekly MVP recognition"]')).toBeNull();
      expect(container.querySelector('h1')?.textContent).toBe('Happy birthday, Fictional');
      expect(mocks.announcementRefetch).not.toHaveBeenCalled(); expect(award.isActive).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});

describe('approved callback priority Home integration', () => {
  it('opens the exact complete callback queue independently of summary filters and preserves pagination', async () => {
    await render(false); await changeSelect('#desk-handler', '7'); await changeSelect('#desk-age', '24_48h'); await changeSelect('#desk-sort', 'newest'); await changePeriod('today');
    const previousSummary = summaryInput();
    await click(container.querySelector<HTMLButtonElement>('[data-priority-selection="intake_to_return"]')!);
    expect(recordsInput()).toEqual({ period: 'all', sort: 'oldest', selection: 'focus_callbacks', offset: 0, limit: 5 });
    expect(summaryInput()).toEqual(previousSummary);
    const region = container.querySelector<HTMLElement>('[aria-label="Selected metric supporting records"]')!;
    expect(document.activeElement).toBe(region); expect(region.textContent).toContain('Open callback queue · all retained history · Claims team · overdue first, then oldest');
    expect(region.textContent).toContain('12 matching records.');
    expect(rows().map(row => row.dataset.recordKey)).toEqual(['intake:7', 'intake:8', 'intake:9', 'intake:10', 'intake:11']);
    await click(aria('Next records')); expect(recordsInput()).toMatchObject({ selection: 'focus_callbacks', offset: 5 });
    expect(summaryInput()).toEqual(previousSummary);
  });
  it('keeps priority overdue and due-soon drills on their exact canonical cohorts', async () => {
    await render(false);
    for (const selection of ['focus_overdue', 'focus_due_soon']) {
      await click(container.querySelector<HTMLButtonElement>(`[data-priority-selection="${selection}"]`)!);
      expect(recordsInput()).toEqual({ period: 'all', sort: 'oldest', selection, offset: 0, limit: 5 });
      expect(summaryInput()).toEqual({ period: 'all', receivedWithinHours: 48 });
    }
  });
  it('opens the badge deep link on the exact full queue without changing the reporting window', async () => {
    window.history.replaceState(null, '', '/?callbacks=1'); await render(false);
    expect(recordsInput()).toEqual({ period: 'all', sort: 'oldest', selection: 'focus_callbacks', offset: 0, limit: 5 });
    expect(summaryInput()).toEqual({ period: 'all', receivedWithinHours: 48 });
  });
  it('rejects ambiguous badge links and keeps full queue scope personal in handler preview', async () => {
    window.history.replaceState(null, '', '/?callbacks=1&callbacks=0'); await render(false);
    expect(recordsInput().selection).toBe('overdue');
    mocks.preview = { id: 7, name: handler.handlerName! }; await render(false);
    await click(container.querySelector<HTMLButtonElement>('[data-priority-selection="intake_to_return"]')!);
    expect(recordsInput()).toEqual({ period: 'all', sort: 'oldest', selection: 'focus_callbacks', handlerId: 7, offset: 0, limit: 5 });
    mocks.preview = null; mocks.user = { id: 42, role: 'user', name: handler.handlerName, handlerProfileId: 7 }; await render(false);
    expect(recordsInput().handlerId).toBe(7); expect(recordsInput()).not.toHaveProperty('receivedWithinHours');
  });
});

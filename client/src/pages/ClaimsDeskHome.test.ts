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
vi.mock('@/lib/trpc', () => ({ trpc: {
  claimsDesk: { snapshot: { useQuery: mocks.snapshot } },
  training: { getSummary: { useQuery: mocks.training } },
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
import ClaimsDeskHome, { CLAIMS_QUALITY_URL, CLAIMS_REPORTS_URL } from './ClaimsDeskHome';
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
async function render() { await act(async () => root.render(React.createElement(ClaimsDeskHome))); }
async function click(element: HTMLElement) { await act(async () => element.click()); }
function button(text: string) { return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent?.includes(text))!; }
function aria(label: string) { return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(b => b.getAttribute('aria-label') === label)!; }
function recordsInput(): ClaimsDeskSnapshotInput { return mocks.snapshot.mock.calls.filter(c => c[0].limit !== undefined).at(-1)![0]; }
function summaryInput(): ClaimsDeskSnapshotInput { return mocks.snapshot.mock.calls.filter(c => c[0].limit === undefined).at(-1)![0]; }
async function changePeriod(period: string) { await act(async () => { const select = container.querySelector<HTMLSelectElement>('#desk-period')!; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, period); select.dispatchEvent(new Event('change', { bubbles: true })); }); }
const rows = () => Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr[data-record-key]'));
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.user = { id: 41, role: 'admin', name: 'Native Admin', handlerProfileId: null }; mocks.preview = null;
  mocks.trainingError = mocks.summaryError = mocks.recordError = null; mocks.fetching = false;
  fixture = evidence();
  mocks.snapshot.mockImplementation((input: ClaimsDeskSnapshotInput) => {
    const isRecords = input.limit !== undefined;
    return { data: deriveClaimsDeskSnapshot(fixture, input, now, input.handlerId ? handler : all), error: isRecords ? mocks.recordError : mocks.summaryError, isFetching: mocks.fetching, refetch: isRecords ? mocks.recordRefetch : mocks.summaryRefetch };
  });
  mocks.training.mockImplementation(() => ({ data: { completed: 2, total: 3, viewer: { accountLinked: true } }, error: mocks.trainingError, refetch: mocks.trainingRefetch }));
  mocks.announcement.mockReturnValue({ data: { viewer: { name: 'Native Admin' } }, refetch: mocks.announcementRefetch });
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
describe('Claims Desk home actual rendered integration', () => {
  it('keeps the two snapshot query meanings and defaults exact overdue records oldest first', async () => {
    await render();
    expect(recordsInput()).toEqual({ period: 'month', selection: 'overdue', offset: 0, limit: 5 });
    expect(summaryInput()).toEqual({ period: 'month' });
    expect(mocks.snapshot.mock.calls).toHaveLength(2);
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
    expect(recordsInput()).toEqual({ period: '30d', selection: 'voicemails', offset: 5, limit: 5 });
    expect(rows().map(row => row.dataset.recordKey)).toEqual(['intake:12', 'intake:1', 'intake:2', 'intake:3', 'intake:4']);
    await click(aria('Next records'));
    expect(rows()).toHaveLength(2); expect(aria('Next records').disabled).toBe(true);
    await click(aria('Previous records')); expect(recordsInput().offset).toBe(5);
    await click(container.querySelector<HTMLButtonElement>('[data-metric="overdue"]')!); expect(recordsInput().offset).toBe(0);
  });
  it('today header counts use today without replacing selected-period summary and preserve it on paging', async () => {
    await render(); await changePeriod('all');
    await click(button('% of inbound calls were answered today'));
    expect(recordsInput()).toEqual({ period: 'today', selection: 'inbound', offset: 0, limit: 5 });
    expect(summaryInput()).toEqual({ period: 'all' }); expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 5 of 6');
    await click(aria('Next records')); expect(recordsInput()).toMatchObject({ period: 'today', selection: 'inbound', offset: 5 });
    await click(button('6 answered')); expect(recordsInput()).toMatchObject({ period: 'today', selection: 'answered', offset: 0 });
    await click(button('6 received today')); expect(recordsInput()).toMatchObject({ period: 'today', selection: 'inbound' });
  });
  it('chart segments and accessible chart numbers retain exact day/week on pagination', async () => {
    await render(); await changePeriod('today');
    await click(aria('Chart missed 2026-12-07'));
    expect(recordsInput()).toEqual({ period: 'today', selection: 'inbound_missed', day: '2026-12-07', offset: 0, limit: 5 });
    expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 5 of 6');
    await click(aria('Next records')); expect(recordsInput()).toMatchObject({ day: '2026-12-07', offset: 5 });
    await click(aria('2026-12-08: 6 answered calls')); expect(recordsInput()).toMatchObject({ day: '2026-12-08', selection: 'answered', offset: 0 });
    await click(aria('Chart rate 2026-12-07'));
    expect(recordsInput()).toEqual({ period: 'today', selection: 'callbacks', week: '2026-12-07', offset: 0, limit: 5 });
    expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 5 of 7');
    await click(aria('Next records')); expect(recordsInput()).toMatchObject({ week: '2026-12-07', offset: 5 });
    const callbackLinks = container.querySelector('.cd-callback-links')!;
    await click(Array.from(callbackLinks.querySelectorAll('button')).find(b => b.textContent === '1 on time')!);
    expect(recordsInput()).toMatchObject({ week: '2026-12-07', selection: 'callbacks_on_time', offset: 0 });
    expect(container.querySelector('.cd-showing')?.textContent).toBe('Showing 1 of 1');
  });
  it('opens only the real oldest overdue row, labels it clearly, and can return to the entire backlog', async () => {
    await render(); await click(aria('Next records')); await click(button('the oldest has waited'));
    expect(recordsInput()).toEqual({ period: 'month', selection: 'overdue', offset: 0, limit: 1 });
    expect(container.querySelector('.cd-records h2')?.textContent).toBe('Oldest overdue callback · earliest received');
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
    const training = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).find(a => a.textContent === '2 of 3 complete')!;
    expect(training.getAttribute('href')).toBe('/training');
    const approvedUrl = 'https://claude.ai/artifact/D4cSrZQwaMKCtiooyq8EQg';
    expect(CLAIMS_QUALITY_URL).toBe(approvedUrl); expect(CLAIMS_REPORTS_URL).toBe(approvedUrl);
    const headerLinks = Array.from(container.querySelectorAll<HTMLAnchorElement>('.cd-pulse-actions a'));
    expect(headerLinks.map(a => a.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['Claims Pulse', 'Claims Quality', 'Reports']);
    for (const link of headerLinks) {
      expect(link.href).toBe(approvedUrl);
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
    }
    mocks.trainingError = new Error('offline'); await render(); expect(container.textContent).toContain('Progress unavailable'); expect(container.textContent).not.toContain('2 of 3 complete');
  });
  it('renders handler rate explicitly unavailable, not "No inbound calls" or attribution-derived 100%', async () => {
    mocks.preview = { id: 7, name: handler.handlerName! }; await render();
    expect(recordsInput().handlerId).toBe(7); expect(summaryInput().handlerId).toBe(7);
    expect(container.querySelector('.cd-greeting p')?.textContent).toContain('Your answer rate is unavailable');
    expect(container.querySelector('.cd-greeting p')?.textContent).not.toContain('No inbound');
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
    expect(recordsInput()).toEqual({ period: 'month', selection: 'inbound_missed', day: '2026-12-07', offset: 0, limit: 5 });
    expect(summaryInput()).toEqual({ period: 'month' });
    expect(mocks.recordRefetch).toHaveBeenCalledTimes(2); expect(mocks.summaryRefetch).toHaveBeenCalledTimes(2);
    expect(mocks.trainingRefetch).toHaveBeenCalledTimes(2); expect(mocks.announcementRefetch).toHaveBeenCalledTimes(2);
  });
  it('own handler identity participates in both snapshot keys and survives paginated selection', async () => {
    mocks.user = { id: 42, role: 'user', name: 'Handler', handlerProfileId: 7 }; await render();
    expect(summaryInput()).toEqual({ period: 'month', handlerId: 7 });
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
    expect(container.textContent).toContain('not a historical weekly snapshot');
  });
  it('fails visibly on summary or record errors, does not expose stale counts, and retains refresh behavior', async () => {
    await render(); mocks.summaryError = new Error('offline'); await render();
    expect(container.querySelector('.cd-greeting p')?.textContent).toContain('Live metrics are unavailable');
    expect(container.querySelector('[data-metric="overdue"] strong')?.textContent).toBe('—');
    mocks.recordError = new Error('offline'); await render(); expect(container.textContent).toContain('Records could not load'); expect(rows()).toHaveLength(0);
    await click(aria('Refresh metrics')); expect(mocks.recordRefetch).toHaveBeenCalled(); expect(mocks.summaryRefetch).toHaveBeenCalled();
  });
});

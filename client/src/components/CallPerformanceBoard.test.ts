// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ query: vi.fn(), refetch: vi.fn() }));
vi.mock('@/lib/trpc', () => ({ trpc: { calls: { performanceDashboard: { useQuery: mocks.query } } } }));
vi.mock('@/components/ui/select', async () => {
  const R = await import('react');
  const Context = R.createContext({ value: '', onValueChange: (_value: string) => {} });
  return {
    Select: ({ value, onValueChange, children }: any) => R.createElement(Context.Provider, { value: { value, onValueChange } }, children),
    SelectTrigger: ({ children }: any) => R.createElement('span', null, children),
    SelectValue: () => null,
    SelectContent: ({ children }: any) => {
      const context = R.useContext(Context);
      return R.createElement('select', { value: context.value, onChange: (event: any) => context.onValueChange(event.target.value) }, children);
    },
    SelectItem: ({ value, children }: any) => R.createElement('option', { value }, children),
  };
});
import CallPerformanceBoard from './CallPerformanceBoard';
import { deriveCallPerformanceDashboard } from '../../../server/callPerformance';
import type { MetricCall } from '../../../server/claimsDeskMetrics';

const now = new Date('2026-12-08T18:00:00Z');
function fixture() {
  const calls: MetricCall[] = Array.from({ length: 5 }, (_, index) => ({
    id: index + 1, aircallCallId: String(index + 1), direction: index === 4 ? 'outbound' : 'inbound',
    status: index === 1 ? 'missed' : index === 2 ? 'voicemail' : 'answered',
    startedAt: index === 3 ? new Date('2026-12-08T03:00:00Z') : new Date('2026-12-08T15:00:00Z'),
    endedAt: new Date('2026-12-08T15:01:00Z'),
    agentName: index === 0 || index === 4 ? 'Daryl Ochate' : index === 3 ? 'Other Agent' : null,
    agentId: null, handlerId: null, durationSeconds: 60, intakeRecordId: null,
    hasVoicemail: false, callerName: null, callerPhone: null, callerOrg: null,
    callerType: null, callSummary: null, callSource: null,
  }));
  return deriveCallPerformanceDashboard({ handlers: [], calls, intakes: [], callbacks: [] }, 'month', '2026-12', now);
}
let data: ReturnType<typeof fixture>;
let root: Root;
let container: HTMLDivElement;
async function mount() { await act(async () => { root.render(React.createElement(CallPerformanceBoard)); }); }
function select(option: string) {
  return Array.from(container.querySelectorAll<HTMLSelectElement>('select')).find(element => Array.from(element.options).some(item => item.text === option))!;
}
async function change(element: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
function cards() { return Array.from(container.querySelectorAll<HTMLElement>('[data-slot="card"]')); }
function cardWith(text: string) {
  return cards().find(element => element.textContent?.includes(text))!;
}
beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.resetAllMocks();
  data = fixture();
  mocks.query.mockImplementation(() => ({ data, isLoading: false, isFetching: false, error: null, refetch: mocks.refetch }));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Retained Call Performance board', () => {
  it('renders overall inbound and separate business-hour rates including unassigned calls', async () => {
    await mount();
    const card = cardWith('Inbound answer rate');
    expect(card.textContent).toContain('50%');
    expect(card.textContent).toContain('2 inbound answered / 4 received');
    expect(card.textContent).toContain('Business-hours rate: 33.3% (1 / 3)');
    expect(card.textContent).toContain('Mon–Fri 9am–6pm Eastern');
    expect(container.textContent).toContain('2 unassigned calls');
    expect(container.textContent).toContain('1 named roster + 2 unassigned + 1 other captured agents = 4 received');
    expect(container.textContent).toContain('1 + 0 + 1 = 2');
    expect(container.textContent).toContain('Priority focus');
    expect(cardWith('Average handle').textContent).toContain('1m 00s');
  });
  it('keeps named roster rows and attributed inbound volumes without displaying handler percentages', async () => {
    await mount();
    const rows = Array.from(container.querySelectorAll('tbody tr'));
    expect(rows).toHaveLength(13);
    expect(rows.some(row => row.textContent?.includes('Other Agent'))).toBe(false);
    const daryl = rows.find(row => row.textContent?.includes('Daryl Ochate'))!;
    const cells = Array.from(daryl.querySelectorAll('td')).map(cell => cell.textContent);
    expect(cells).toEqual(['Daryl Ochate', 'Processors', '2', '1 / 1', '1', 'Unavailable', '1m 00s', '+2 calls vs November 2026']);
    expect(rows.every(row => !row.textContent?.includes('%'))).toBe(true);
    expect(container.textContent).toContain('Attributed inbound answered');
    expect(container.textContent).toContain('offered/rang unavailable');
  });
  it('filters the same view by team card and handler while refusing to recompute scoped rates', async () => {
    await mount();
    const processors = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.includes('Priority focus'))!;
    await act(async () => processors.click());
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    let card = cardWith('Handler / team answer rate');
    expect(card.textContent).toContain('Unavailable');
    expect(card.textContent).toContain('1 inbound answered attributed; offered/rang denominator unavailable');
    expect(card.textContent).not.toContain('%');
    await change(select('All handlers'), 'Daryl Ochate');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.textContent).toContain('Daryl Ochate — performance');
    const trend = container.querySelector<HTMLElement>('[title^="December 2026:"]')!;
    expect(trend.title).toContain('2 calls');
    expect(trend.title).toContain('1 attributed inbound answered; offered-call rate unavailable');
    expect(trend.title).not.toContain('%');
    await change(select('All captured calls'), 'all');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(13);
    expect(cardWith('Inbound answer rate').textContent).toContain('50%');
  });
  it('preserves 30-day, 90-day, all-time, month and refresh query controls', async () => {
    await mount();
    expect(mocks.query.mock.calls.at(-1)?.[0]).toEqual({ period: 'month', month: '2026-12' });
    expect(mocks.query.mock.calls.at(-1)?.[1]).toMatchObject({ staleTime: 60_000, refetchInterval: 60_000 });
    for (const period of ['30d', '90d', 'all']) {
      await change(select('Calendar month'), period);
      expect(mocks.query.mock.calls.at(-1)?.[0]).toEqual({ period });
    }
    await change(select('Calendar month'), 'month');
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Refresh call performance"]')!.click());
    expect(mocks.refetch).toHaveBeenCalledOnce();
  });
  it('shows Not enough data yet rather than bogus changes for days one through three', async () => {
    data = deriveCallPerformanceDashboard({ handlers: [], calls: [], intakes: [], callbacks: [] }, 'month', '2026-12', new Date('2026-12-02T18:00:00Z'));
    await mount();
    expect(container.textContent).toContain('Not enough data yet');
    expect(container.querySelector('tbody')!.textContent).not.toContain('vs November');
    expect(cardWith('Recorded calls').textContent).toContain('Not enough data yet');
    expect(container.textContent).not.toContain('-94');
  });
  it('uses backend clamped comparison changes instead of subtracting full current volume', async () => {
    data.totals.total = 50;
    data.totals.previousTotal = 10;
    data.totals.comparisonCurrentTotal = 12;
    data.totals.volumeChange = 2;
    data.agents[0].total = 50;
    data.agents[0].previousTotal = 10;
    data.agents[0].comparisonCurrentTotal = 12;
    data.agents[0].totalChange = 2;
    await mount();
    expect(cardWith('Recorded calls').textContent).toContain('+2 calls');
    expect(cardWith('Recorded calls').textContent).not.toContain('+40');
    await change(select('All handlers'), data.agents[0].agent);
    expect(cardWith('Recorded calls').textContent).toContain('+2 calls');
    expect(cardWith('Recorded calls').textContent).not.toContain('+40');
  });
  it('initializes the selected month from Eastern time and retains an empty current month', async () => {
    vi.setSystemTime(new Date('2026-12-01T03:00:00Z')); // Still Nov 30 ET.
    data.availableMonths = ['2026-10'];
    await mount();
    expect(mocks.query.mock.calls.at(-1)?.[0]).toEqual({ period: 'month', month: '2026-11' });
    expect(select('November 2026').value).toBe('2026-11');
  });
  it('renders global rate unavailable for no inbound history and handles recoverable query errors', async () => {
    data = deriveCallPerformanceDashboard({ handlers: [], calls: [], intakes: [], callbacks: [] }, 'month', '2026-12', now);
    await mount();
    expect(cardWith('Inbound answer rate').textContent).toContain('Unavailable');
    mocks.query.mockReturnValue({ data: undefined, isLoading: false, isFetching: false, error: new Error('offline'), refetch: mocks.refetch });
    await mount();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Could not load call performance');
    await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
    expect(mocks.refetch).toHaveBeenCalledOnce();
  });
});

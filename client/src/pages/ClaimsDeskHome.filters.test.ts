// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClaimsDeskSnapshotInput } from '@shared/claimsDeskMetrics';

const mocks = vi.hoisted(() => ({
  user: { id: 41, role: 'admin', name: 'Admin', handlerProfileId: null } as any,
  preview: null as { id: number; name: string } | null,
  snapshot: vi.fn(),
}));
vi.mock('@/_core/hooks/useAuth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('@/contexts/ImpersonationContext', () => ({ useImpersonation: () => ({ impersonating: mocks.preview, isImpersonating: !!mocks.preview }) }));
vi.mock('@/contexts/SoftphoneContext', () => ({ useSoftphone: () => ({ sdkReady: false, sdkError: null, callState: 'idle' }) }));
vi.mock('@/components/WhipLayout', () => ({ default: ({ children }: any) => children }));
vi.mock('@/components/ClaimsDeskAnnouncements', () => ({ default: () => null }));
vi.mock('@/components/ClaimsDeskRecordsTable', () => ({ default: () => null, deskWait: () => 'Unavailable' }));
vi.mock('@/components/ClaimsDeskCallbackPriority', () => ({ default: () => null }));
vi.mock('@/lib/trpc', () => ({ trpc: {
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

let container: HTMLDivElement;
let root: Root;
const strip = () => container.querySelector<HTMLElement>('[aria-label="Live metric cohort"]')!;
const toggle = () => strip().querySelector<HTMLButtonElement>('[aria-label="Filters"]')!;
const select = (id: string) => container.querySelector<HTMLSelectElement>(`#${id}`)!;
const recordsInput = (): ClaimsDeskSnapshotInput => mocks.snapshot.mock.calls.filter(call => call[0].limit !== undefined).at(-1)![0];
const summaryInput = (): ClaimsDeskSnapshotInput => mocks.snapshot.mock.calls.filter(call => call[0].limit === undefined).at(-1)![0];
async function render() { await act(async () => root.render(React.createElement(ClaimsDeskHome))); }
async function open() { if (toggle().getAttribute('aria-expanded') !== 'true') await act(async () => toggle().click()); }
async function change(id: string, value: string) {
  await open();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select(id), value);
    select(id).dispatchEvent(new Event('change', { bubbles: true }));
  });
}

beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.user = { id: 41, role: 'admin', name: 'Admin', handlerProfileId: null }; mocks.preview = null;
  mocks.snapshot.mockReturnValue({ data: undefined, error: null, isFetching: true, refetch: vi.fn() });
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe('Home compact callback filters', () => {
  it('starts closed with one Filters control and a short scope/window summary, without giant groups or hidden tab stops', async () => {
    await render();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().textContent).toContain('Past 48 hours · Claims team');
    expect(strip().querySelectorAll('button')).toHaveLength(1);
    expect(strip().querySelector('select')).toBeNull();
    expect(strip().querySelector('[role="group"]')).toBeNull();
    expect(container.querySelector('.cd-home-filter-groups')).toBeNull();
    const contentId = toggle().getAttribute('aria-controls')!;
    await open();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(contentId)).not.toBeNull();
    await act(async () => toggle().click());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById(contentId)).toBeNull();
    expect(recordsInput()).toEqual({ period: 'all', receivedWithinHours: 48, sort: 'oldest', selection: 'overdue', offset: 0, limit: 5 });
    expect(summaryInput()).toEqual({ period: 'all', receivedWithinHours: 48 });
  });

  it('expands labeled native keyboard/touch controls including the independent calendar period', async () => {
    await render(); await open();
    expect(Array.from(strip().querySelectorAll('select')).map(control => control.id)).toEqual(['desk-received', 'desk-handler', 'desk-age', 'desk-sort', 'desk-period']);
    const names = ['Received window', 'Handler', 'Time since received', 'Record order', 'Metric period'];
    for (const [index, control] of Array.from(strip().querySelectorAll('select')).entries()) {
      const label = control.previousElementSibling as HTMLLabelElement;
      expect(label.tagName).toBe('LABEL'); expect(label.htmlFor).toBe(control.id); expect(label.textContent).toBe(names[index]);
      expect(control.parentElement?.className).toBe('cd-home-filter-field'); expect(control.disabled).toBe(false); expect(control.tabIndex).toBe(0);
      control.focus(); expect(document.activeElement).toBe(control);
    }
  });

  it('retains all exact select values and option copy', async () => {
    await render(); await open();
    const options = (id: string) => Array.from(select(id).options).map(option => [option.value, option.textContent]);
    expect(options('desk-received')).toEqual([['24', 'Past 24 hours'], ['48', 'Past 48 hours'], ['168', 'Past 7 days'], ['all', 'All received history / older backlog']]);
    expect(options('desk-handler')).toEqual([['all', 'Overall claims team']]);
    expect(options('desk-age')).toEqual([['all', 'All ages in window'], ['under_4h', 'Under 4 elapsed hours'], ['4_24h', '4–under 24 elapsed hours'], ['24_48h', '24–under 48 elapsed hours'], ['48h_plus', '48+ elapsed hours']]);
    expect(options('desk-sort')).toEqual([['oldest', 'Oldest received first'], ['newest', 'Newest received first']]);
    expect(select('desk-received').value).toBe('48'); expect(select('desk-sort').value).toBe('oldest'); expect(select('desk-period').value).toBe('all');
  });

  it('keeps the unchanged elapsed-age vs business-hour SLA explanation inside expansion', async () => {
    await render(); expect(container.querySelector('#desk-filter-context')).toBeNull(); await open();
    for (const id of ['desk-received', 'desk-age']) expect(select(id).getAttribute('aria-describedby')).toBe('desk-filter-context');
    expect(container.querySelector('#desk-filter-context')?.textContent).toBe('All counts and chart drills: received past 48 hours. Elapsed receipt age is separate from the four Eastern business-hour callback SLA. Older work is retained under all received history.');
    await change('desk-received', 'all'); expect(container.querySelector('#desk-filter-context')?.textContent).toContain('all received history · includes older backlog');
  });

  it('never adds a handler selector for handlers or impersonated handler previews, even when expanded', async () => {
    mocks.user = { id: 42, role: 'user', name: 'Handler', handlerProfileId: 7 }; await render(); await open();
    expect(strip().querySelector('#desk-handler')).toBeNull(); expect(recordsInput().handlerId).toBe(7);
    mocks.user = { id: 41, role: 'admin', name: 'Admin', handlerProfileId: null }; mocks.preview = { id: 8, name: 'Preview' }; await render();
    expect(strip().querySelector('#desk-handler')).toBeNull(); expect(recordsInput().handlerId).toBe(8); expect(summaryInput().handlerId).toBe(8);
    expect(toggle().textContent).toContain('Preview · Preview');
  });

  it('clears elapsed age when the receipt window changes while preserving sort and calendar period', async () => {
    await render(); await change('desk-period', '30d'); await change('desk-age', '24_48h'); await change('desk-sort', 'newest');
    expect(recordsInput()).toMatchObject({ period: '30d', receivedWithinHours: 48, receivedAgeBucket: '24_48h', sort: 'newest', selection: 'overdue' });
    await change('desk-received', '168'); expect(select('desk-age').value).toBe('all');
    expect(recordsInput()).toEqual({ period: '30d', receivedWithinHours: 168, sort: 'newest', selection: 'overdue', offset: 0, limit: 5 });
    expect(summaryInput()).toEqual({ period: '30d', receivedWithinHours: 168 });
    await change('desk-received', 'all'); expect(recordsInput()).not.toHaveProperty('receivedWithinHours'); expect(recordsInput()).not.toHaveProperty('receivedAgeBucket'); expect(select('desk-sort').value).toBe('newest');
  });

  it('resets receipt, elapsed age, calendar period, ordering and native-admin handler to the actual defaults', async () => {
    await render(); await change('desk-period', '30d'); await change('desk-received', 'all'); await change('desk-age', '48h_plus'); await change('desk-sort', 'newest');
    await act(async () => { const option = document.createElement('option'); option.value = '7'; option.textContent = 'Fixture'; select('desk-handler').add(option); });
    await change('desk-handler', '7'); expect(recordsInput().handlerId).toBe(7);
    await act(async () => strip().querySelector<HTMLButtonElement>('.cd-home-filter-actions button')!.click());
    expect(recordsInput()).toEqual({ period: 'all', receivedWithinHours: 48, sort: 'oldest', selection: 'overdue', offset: 0, limit: 5 });
    expect(summaryInput()).toEqual({ period: 'all', receivedWithinHours: 48 });
    expect(select('desk-handler').value).toBe('all'); expect(select('desk-age').value).toBe('all'); expect(select('desk-sort').value).toBe('oldest'); expect(select('desk-period').value).toBe('all');
    expect(toggle().textContent).toContain('Past 48 hours · Claims team');
  });

  it('reset cannot widen an own-handler or preview scope', async () => {
    mocks.preview = { id: 8, name: 'Preview' }; await render(); await change('desk-received', 'all'); await change('desk-sort', 'newest');
    await act(async () => strip().querySelector<HTMLButtonElement>('.cd-home-filter-actions button')!.click());
    expect(recordsInput()).toMatchObject({ handlerId: 8, receivedWithinHours: 48, sort: 'oldest', offset: 0 }); expect(summaryInput().handlerId).toBe(8);
    mocks.preview = null; mocks.user = { id: 42, role: 'user', name: 'Handler', handlerProfileId: 7 }; await render();
    await act(async () => strip().querySelector<HTMLButtonElement>('.cd-home-filter-actions button')!.click());
    expect(recordsInput().handlerId).toBe(7); expect(summaryInput().handlerId).toBe(7);
  });
});

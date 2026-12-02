// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ClaimsDeskTimeOff from './ClaimsDeskTimeOff';
import { checkedTimeOffCalendar, unavailableTimeOffCalendar, type CheckedTimeOffSnapshot } from '@shared/timeOffCalendar';

const now = new Date('2026-11-01T18:00:00Z');
const fixture: CheckedTimeOffSnapshot = { checkedAt: now.getTime(), coverageStart: '2026-11-01', coverageEndExclusive: '2026-12-01', entries: [
  { name: 'Fictional Day Person', source: 'team_calendar', kind: 'all_day', startDate: '2026-11-03', endDateExclusive: '2026-11-04' },
  { name: 'Fictional Timed Person', source: 'team_calendar', kind: 'timed', startsAt: Date.parse('2026-11-05T10:00:00-05:00'), endsAt: Date.parse('2026-11-05T14:00:00-05:00') },
  { name: 'Fictional Second Person', source: 'team_calendar', kind: 'all_day', startDate: '2026-11-03', endDateExclusive: '2026-11-04' },
] };
let root: Root;
let container: HTMLDivElement;
beforeEach(() => { vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
async function render(feed?: ReturnType<typeof checkedTimeOffCalendar>) { await act(async () => root.render(React.createElement(ClaimsDeskTimeOff, { feed, timeZone: 'America/Phoenix' }))); }

describe('Planned Team Time Off display', () => {
  it('lists names beside grouped dates and real local hours without a calendar expansion', async () => {
    await render(checkedTimeOffCalendar(fixture, now));
    expect(container.querySelectorAll('[data-time-off-name]')).toHaveLength(3);
    expect(container.querySelector('[aria-label="Absences on 2026-11-03"]')?.textContent).toContain('Fictional Day Person');
    expect(container.querySelector('[aria-label="Absences on 2026-11-03"]')?.textContent).toContain('Fictional Second Person');
    expect(container.querySelector('[aria-label="Absences on 2026-11-05"]')?.textContent).toContain('8:00 AM MST – 12:00 PM MST');
    expect(container.querySelector('[data-time-off-name]')?.closest('details')).toBeNull();
    expect(container.textContent).toContain('Last checked');
    expect(container.textContent).toContain('automatic refresh is not connected');
    expect(container.querySelector('details')?.open).toBe(false);
    expect(container.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(container.querySelector('button')).toBeNull();
  });
  it('keeps a stale schedule explicitly qualified instead of implying current availability', async () => {
    await render(checkedTimeOffCalendar(fixture, new Date('2026-11-03T18:00:00Z')));
    expect(container.textContent).toContain('out of date');
    expect(container.textContent).toContain('not live coverage');
    expect(container.querySelectorAll('[data-time-off-name]')).toHaveLength(3);
  });
  it('retains unavailable and failed-feed states without fabricating absence names', async () => {
    await render(unavailableTimeOffCalendar());
    expect(container.textContent).toContain('does not mean nobody is away');
    expect(container.querySelectorAll('[data-time-off-name]')).toHaveLength(0);
    await render();
    expect(container.textContent).toContain('Coverage is unknown');
    expect(container.querySelectorAll('[data-time-off-name]')).toHaveLength(0);
  });
  it('empty checked results are not presented as a complete staffing clearance', async () => {
    await render(checkedTimeOffCalendar({ ...fixture, entries: [] }, now));
    expect(container.textContent).toContain('not a live availability or staffing confirmation');
  });
});

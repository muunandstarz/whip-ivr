// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ClaimsDeskTimeOff from './ClaimsDeskTimeOff';
import { checkedTimeOffCalendar, unavailableTimeOffCalendar, type CheckedTimeOffSnapshot } from '@shared/timeOffCalendar';
import { dashboardTimeOffCalendar } from '../../../server/timeOffCalendarSnapshot';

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
async function render(feed?: ReturnType<typeof checkedTimeOffCalendar>, timeZone = 'America/Phoenix') { await act(async () => root.render(React.createElement(ClaimsDeskTimeOff, { feed, timeZone }))); }
async function click(element: HTMLElement) { await act(async () => element.click()); }
function button(text: string) { return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent === text)!; }
function visibleText(element: Element): string {
  if (element.hasAttribute('hidden')) return '';
  if (element.tagName === 'DETAILS' && !element.hasAttribute('open')) return element.querySelector('summary')?.textContent ?? '';
  return Array.from(element.childNodes).map(child => child.nodeType === Node.TEXT_NODE ? child.textContent : child instanceof Element ? visibleText(child) : '').join('');
}

describe('Planned Team Time Off display', () => {
  it('lists unmodified names beside grouped dates and real local hours without redundant OOO labels', async () => {
    await render(checkedTimeOffCalendar(fixture, now));
    expect(container.querySelectorAll('[data-time-off-name]')).toHaveLength(3);
    expect(container.querySelector('[aria-label="Absences on 2026-11-03"]')?.textContent).toContain('Fictional Day Person');
    expect(container.querySelector('[aria-label="Absences on 2026-11-03"]')?.textContent).toContain('Fictional Second Person');
    expect(container.querySelector('[aria-label="Absences on 2026-11-05"]')?.textContent).toContain('8:00 AM MST – 12:00 PM MST');
    expect(Array.from(container.querySelectorAll('.cd-time-off-name')).map(item => item.textContent)).toEqual(['Fictional Day Person', 'Fictional Second Person', 'Fictional Timed Person']);
    expect(container.querySelector('[data-time-off-name]')?.closest('details')).toBeNull();
    expect(visibleText(container)).not.toContain('OOO');
    expect(visibleText(container)).toContain('Times in America/Phoenix');
    expect(visibleText(container)).toContain('Last checked');
    expect(visibleText(container)).toContain('automatic refresh is not connected');
    expect(container.querySelector('details')?.open).toBe(false);
    expect(container.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(container.querySelector('button')?.getAttribute('aria-expanded')).toBe('true');
  });
  it('keeps a one-sentence stale/not-live warning and compact checked timestamp visible even when dates collapse', async () => {
    await render(checkedTimeOffCalendar(fixture, new Date('2026-11-03T18:00:00Z')));
    const status = container.querySelector('[role="status"]')!;
    expect(status.textContent).toBe('Saved schedule is out of date, not live coverage; confirm changes in the team calendar.');
    expect(status.closest('details')).toBeNull();
    expect(container.querySelectorAll('[data-time-off-name]')).toHaveLength(3);
    const toggle = container.querySelector<HTMLButtonElement>('.cd-announcement-toggle')!;
    toggle.focus(); expect(document.activeElement).toBe(toggle);
    expect(toggle.textContent).toContain('3');
    await click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)?.hidden).toBe(true);
    expect(visibleText(container)).not.toContain('Fictional Day Person');
    expect(visibleText(container)).toContain('out of date, not live coverage');
    expect(visibleText(container)).toContain('Last checked');
    expect(container.querySelector('.cd-time-off-checked time')?.getAttribute('datetime')).toBe(now.toISOString());
  });
  it('retains unavailable and failed-feed states without fabricating absence names', async () => {
    await render(unavailableTimeOffCalendar());
    expect(visibleText(container)).toContain('does not mean nobody is away');
    expect(container.querySelectorAll('[data-time-off-name]')).toHaveLength(0);
    await render();
    expect(visibleText(container)).toContain('Coverage is unknown');
    expect(container.querySelectorAll('[data-time-off-name]')).toHaveLength(0);
  });
  it('empty checked results are not presented as a complete staffing clearance', async () => {
    await render(checkedTimeOffCalendar({ ...fixture, entries: [] }, now));
    expect(visibleText(container)).toContain('not a live availability or staffing confirmation');
  });
  it('shows only the next three checked dates, expanding every remaining genuine name and time', async () => {
    const feed = dashboardTimeOffCalendar(new Date('2026-12-03T18:00:00Z'));
    await render(feed);
    expect(Array.from(container.querySelectorAll('.cd-time-off-dates h4 time')).map(item => item.getAttribute('datetime'))).toEqual(['2026-12-23', '2026-12-24', '2026-12-25']);
    expect(Array.from(container.querySelectorAll('.cd-time-off-name')).map(item => item.textContent)).toEqual(['Jasmine Lane Acosta', 'Daryl Ochate', 'Ana Padilla']);
    expect(visibleText(container)).toContain('8:00 AM MST – 12:00 PM MST');
    expect(visibleText(container)).not.toContain('Jovel Villa');
    expect(visibleText(container)).not.toContain('OOO');
    const more = button('More dates (2)'); more.focus(); expect(document.activeElement).toBe(more);
    expect(more.getAttribute('aria-expanded')).toBe('false');
    await click(more); expect(button('Show fewer dates').getAttribute('aria-expanded')).toBe('true');
    expect(Array.from(container.querySelectorAll('.cd-time-off-dates h4 time')).map(item => item.getAttribute('datetime'))).toEqual(['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01']);
    expect(Array.from(container.querySelectorAll('.cd-time-off-name')).map(item => item.textContent)).toEqual(['Jasmine Lane Acosta', 'Daryl Ochate', 'Ana Padilla', 'Bennet Carlos', 'Jovel Villa', 'Ana Padilla', 'Mary Joy Badua']);
    expect(container.querySelectorAll('[data-time-off-name]')).toHaveLength(7);
    expect(visibleText(container)).toContain('Jan 1, 2027');
    expect(container.querySelector('a')?.getAttribute('href')).toBe(feed.calendarUrl);
    expect(container.querySelector('a')?.getAttribute('target')).toBe('_blank');
    expect(container.querySelector('input, textarea, form')).toBeNull();
    await click(button('Show fewer dates')); expect(container.querySelectorAll('[data-time-off-name]')).toHaveLength(3);
  });
  it('retains checked coverage, owner caveat, and privacy source only inside secondary disclosure', async () => {
    const feed = dashboardTimeOffCalendar(new Date('2026-12-04T18:00:00Z'));
    await render(feed);
    const details = container.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(visibleText(container)).not.toContain('Checked window');
    expect(visibleText(container)).not.toContain('medical');
    await click(details.querySelector('summary')!); expect(details.open).toBe(true);
    expect(visibleText(container)).toContain('Checked window: 2026-12-02 through 2027-01-15');
    expect(visibleText(container)).toContain('Includes the owner’s confirmed personal-calendar absence.');
    expect(details.textContent).toContain(feed.privacyNote);
    expect(details.textContent).toContain('Owner-calendar entries have not been written into the shared calendar.');
    expect(visibleText(container)).toContain('out of date, not live coverage');
  });
  it('keeps all-day civil dates intact while timed hours follow the explicit viewer timezone', async () => {
    const feed = checkedTimeOffCalendar(fixture, now);
    await render(feed, 'America/New_York');
    expect(container.querySelector('[aria-label="Absences on 2026-11-03"] time')?.getAttribute('datetime')).toBe('2026-11-03');
    expect(container.querySelector('[aria-label="Absences on 2026-11-05"]')?.textContent).toContain('10:00 AM EST – 2:00 PM EST');
    expect(visibleText(container)).toContain('Times in America/New York');
    await render(feed, 'America/Phoenix');
    expect(container.querySelector('[aria-label="Absences on 2026-11-03"] time')?.getAttribute('datetime')).toBe('2026-11-03');
    expect(visibleText(container)).toContain('8:00 AM MST – 12:00 PM MST');
  });
});

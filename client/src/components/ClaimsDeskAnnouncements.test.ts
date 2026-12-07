// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardAnnouncement } from '../../../drizzle/schema';
import { buildTeamUpdates, type TeamUpdate } from '@shared/teamUpdates';
const mocks = vi.hoisted(() => ({
  user: { id: 41, role: 'admin' } as any, preview: null as { id: number; name: string } | null,
  feed: vi.fn(), list: vi.fn(), prefs: vi.fn(), save: vi.fn(), archive: vi.fn(), birthday: vi.fn(),
  saveHook: vi.fn(), archiveHook: vi.fn(), birthdayHook: vi.fn(), invalidateFeed: vi.fn(), invalidateList: vi.fn(), invalidatePrefs: vi.fn(),
  toastSuccess: vi.fn(), toastError: vi.fn(), refetch: vi.fn(), savePending: false, archivePending: false, listError: null as any, feedError: null as any,
}));
vi.mock('@/_core/hooks/useAuth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('@/contexts/ImpersonationContext', () => ({ useImpersonation: () => ({ impersonating: mocks.preview, isImpersonating: !!mocks.preview }) }));
vi.mock('sonner', () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock('@/components/ui/dialog', async () => {
  const R = await import('react');
  return {
    Dialog: ({ open, children }: any) => open ? R.createElement('div', { role: 'dialog' }, children) : null,
    DialogContent: ({ children }: any) => R.createElement('div', null, children),
    DialogHeader: ({ children }: any) => R.createElement('header', null, children),
    DialogTitle: ({ children }: any) => R.createElement('h2', null, children),
    DialogDescription: ({ children }: any) => R.createElement('p', null, children),
  };
});
vi.mock('@/lib/trpc', () => ({ trpc: {
  useUtils: () => ({ announcements: { getDashboardMessage: { invalidate: mocks.invalidateFeed }, list: { invalidate: mocks.invalidateList }, getBirthdayPreference: { invalidate: mocks.invalidatePrefs } } }),
  announcements: {
    getDashboardMessage: { useQuery: mocks.feed }, list: { useQuery: mocks.list }, getBirthdayPreference: { useQuery: mocks.prefs },
    save: { useMutation: (options: any) => { mocks.saveHook(options); return { mutate: mocks.save, isPending: mocks.savePending }; } },
    archive: { useMutation: (options: any) => { mocks.archiveHook(options); return { mutate: mocks.archive, isPending: mocks.archivePending }; } },
    setBirthdayPreference: { useMutation: (options: any) => { mocks.birthdayHook(options); return { mutate: mocks.birthday, isPending: false }; } },
  },
} }));
import ClaimsDeskAnnouncements from './ClaimsDeskAnnouncements';
import { COMPANY_HOLIDAYS_2026, companyHolidaySummary, newHireWelcomes } from '@shared/companyCalendar';
import { unavailableTimeOffCalendar } from '@shared/timeOffCalendar';
const now = new Date('2026-12-08T18:00:00Z');
function announcement(id: number, changes: Partial<DashboardAnnouncement> = {}): DashboardAnnouncement {
  return { id, title: `Fixture announcement ${id}`, message: `Genuine queried fixture message ${id}`, kind: 'feature', category: 'whats_new', actionHref: '/intake?view=by-handler', actionLabel: 'Open intake', isActive: true, isAutomated: false, automatedForDate: null, startsAt: new Date('2026-12-07T18:00:00Z'), endsAt: new Date('2026-12-09T18:00:00Z'), createdAt: new Date('2026-12-07T18:00:00Z'), updatedAt: new Date('2026-12-07T18:00:00Z'), createdByUserId: 41, ...changes };
}
let list: DashboardAnnouncement[];
let releases: TeamUpdate[];
let feed: any;
let preference: any;
let root: Root;
let container: HTMLDivElement;
async function render() { await act(async () => root.render(React.createElement(ClaimsDeskAnnouncements))); }
async function click(element: HTMLElement) { await act(async () => element.click()); }
function aria(label: string) { return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(b => b.getAttribute('aria-label') === label)!; }
function button(text: string) { return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === text)!; }
function labelled(label: string) { const l = Array.from(container.querySelectorAll<HTMLLabelElement>('label')).find(l => l.firstChild?.textContent === label)!; return l.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select')!; }
async function fill(label: string, value: string) {
  const element = labelled(label);
  await act(async () => {
    const prototype = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : element.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
function groupToggle(label: string) { return container.querySelector<HTMLButtonElement>(`section[aria-label="${label}"] > header .cd-announcement-toggle`)!; }
function visibleText(element: Element): string {
  if (element.hasAttribute('hidden')) return '';
  if (element.tagName === 'DETAILS' && !element.hasAttribute('open')) return element.querySelector('summary')?.textContent ?? '';
  return Array.from(element.childNodes).map(child => child.nodeType === Node.TEXT_NODE ? child.textContent : child instanceof Element ? visibleText(child) : '').join('');
}
async function submit() { await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); }
function rebuildFeed() {
  feed = { activeAnnouncements: list.filter(a => a.isActive && !a.isAutomated && (!a.startsAt || a.startsAt <= now) && (!a.endsAt || a.endsAt >= now)), teamUpdates: buildTeamUpdates(releases, list, now), birthdayNames: [], upcomingBirthdays: [], fallback: { message: null }, companyHolidays: companyHolidaySummary(now), plannedTimeOff: unavailableTimeOffCalendar(), newHireWelcomes: newHireWelcomes(now), viewer: { name: 'Fixture Admin', isHandlerPreview: false, isBirthday: false } };
}
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers(); vi.setSystemTime(now);
  mocks.user = { id: 41, role: 'admin' }; mocks.preview = null; mocks.listError = mocks.feedError = null; mocks.savePending = mocks.archivePending = false;
  list = [announcement(1), announcement(2, { title: 'Expired recap manual entry', startsAt: new Date('2026-12-01T18:00:00Z'), endsAt: new Date('2026-12-03T18:00:00Z') }), announcement(3, { title: 'Archived fixture entry', isActive: false }), announcement(4, { title: 'Automated fixture entry', isAutomated: true, kind: 'message', category: 'daily' })];
  releases = [{ id: 'release:fixture', source: 'release', title: 'Code-owned fixture release', message: 'Read-only deployment evidence', publishedAt: Date.parse('2026-12-08T16:00:00Z'), actionHref: '/training', actionLabel: 'Open Training' }];
  preference = null; rebuildFeed();
  mocks.feed.mockImplementation(() => ({ data: feed, isLoading: false, error: mocks.feedError, refetch: mocks.refetch }));
  mocks.list.mockImplementation(() => ({ data: list, error: mocks.listError }));
  mocks.prefs.mockImplementation(() => ({ data: { preference }, error: null }));
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
describe('Claims Desk announcements actual rendered native integration', () => {
  it('renders compact sections with only active two-business-day highlights and read-only releases', async () => {
    await render();
    expect(Array.from(container.querySelectorAll('.cd-announcement-section')).map(s => s.getAttribute('aria-label'))).toEqual(['What’s new', 'Birthdays', 'Company Holidays', 'Planned Team Time Off', 'New hire welcomes', 'Team MVP']);
    const release = container.querySelector('[data-team-update="release:fixture"]')!;
    expect(release.querySelector('button')).toBeNull();
    expect(container.textContent).toContain('Feature highlights · 2 business days');
    expect(container.querySelector('[data-team-update="announcement:2"]')).toBeNull();
    expect(container.querySelectorAll('[data-team-update]').length).toBeLessThanOrEqual(2);
    expect(container.textContent).not.toMatch(/48 hr|48 hours|weekly recap|30 days|7 days/i);
    expect(container.textContent).not.toContain('Archived fixture entry'); expect(container.textContent).not.toContain('Automated fixture entry');
    expect(mocks.list).toHaveBeenCalledWith(undefined, expect.objectContaining({ refetchOnMount: 'always', retry: false }));
  });
  it('native admin edits the actual protected-list ID without shortening full source or changing its window', async () => {
    await render(); await click(aria('Edit Fixture announcement 1'));
    expect(labelled('Title').value).toBe(list[0].title); expect(labelled('Message').value).toBe(list[0].message);
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('2 business days');
    await fill('Title', 'Edited genuine update'); await fill('Message', 'Updated actual manual entry'); await submit();
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ id: 1, title: 'Edited genuine update', message: 'Updated actual manual entry', kind: 'feature', category: 'whats_new', isActive: true, startsAt: list[0].startsAt, endsAt: list[0].endsAt }));
    await act(async () => mocks.saveHook.mock.calls.at(-1)![0].onSuccess());
    expect(container.querySelector('[role="dialog"]')).toBeNull(); expect(mocks.invalidateFeed).toHaveBeenCalled(); expect(mocks.invalidateList).toHaveBeenCalled();
  });
  it('archives genuine active entries without deleting or mutating release notes', async () => {
    await render(); await click(aria('Remove Fixture announcement 1'));
    expect(mocks.archive).toHaveBeenCalledWith({ id: 1 }); expect(mocks.save).not.toHaveBeenCalled();
    list[0].isActive = false; rebuildFeed(); await act(async () => mocks.archiveHook.mock.calls.at(-1)![0].onSuccess()); await render();
    expect(container.querySelector('[data-team-update="announcement:1"]')).toBeNull();
    expect(container.querySelector('[data-team-update="release:fixture"]')).not.toBeNull();
    expect(mocks.invalidateFeed).toHaveBeenCalled(); expect(mocks.invalidateList).toHaveBeenCalled();
  });
  it('creates only user-entered announcements in any of the five categories', async () => {
    await render(); await click(aria('Add Team MVP announcement'));
    expect(labelled('Category').value).toBe('mvp');
    await fill('Title', 'Actual MVP recognition'); await fill('Message', 'Actual approved team recognition'); await fill('Page link (optional)', ''); await submit();
    expect(mocks.save).toHaveBeenCalledWith({ id: undefined, title: 'Actual MVP recognition', message: 'Actual approved team recognition', category: 'mvp', kind: 'message', actionHref: null, actionLabel: 'Open updated page', isActive: true });
    expect(mocks.save.mock.calls[0][0]).not.toHaveProperty('startsAt');
    expect(mocks.save.mock.calls[0][0]).not.toHaveProperty('endsAt');
  });
  it('rejects unsafe links and shows mutation errors without pretending persistence succeeded', async () => {
    await render(); await click(aria('Add announcement')); await fill('Title', 'Entered announcement'); await fill('Message', 'Entered message'); await fill('Page link (optional)', '//outside.example'); await submit();
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.toastError).toHaveBeenCalledWith('Use an internal page link beginning with /.');
    await fill('Page link (optional)', '/training'); await submit(); expect(mocks.save).toHaveBeenCalled();
    await act(async () => mocks.saveHook.mock.calls.at(-1)![0].onError(new Error('Storage unavailable')));
    expect(mocks.toastError).toHaveBeenCalledWith('Storage unavailable'); expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(mocks.invalidateFeed).not.toHaveBeenCalled();
  });
  it('never mounts the protected list or exposes CRUD in handler preview, even with cached native feed data', async () => {
    mocks.preview = { id: 7, name: 'Fixture Handler' }; await render();
    expect(mocks.list).not.toHaveBeenCalled(); expect(container.querySelector('.cd-announcement-actions')).toBeNull(); expect(aria('Add announcement')).toBeUndefined();
    expect(mocks.feed).toHaveBeenLastCalledWith({ previewHandlerId: 7 }, expect.objectContaining({ refetchOnMount: 'always' }));
    expect(container.textContent).toContain('Fixture announcement 1'); expect(container.textContent).not.toContain('Expired recap manual entry'); expect(button('Share your birthday (optional)')).toBeUndefined();
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.archive).not.toHaveBeenCalled();
  });
  it('preview switches unmount admin controls/editor and return immediately remounts protected list', async () => {
    await render(); await click(aria('Edit Fixture announcement 1')); expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    const calls = mocks.list.mock.calls.length;
    mocks.preview = { id: 7, name: 'Fixture Handler' }; await render();
    expect(mocks.list.mock.calls).toHaveLength(calls); expect(container.querySelector('[role="dialog"]')).toBeNull(); expect(container.querySelector('.cd-announcement-actions')).toBeNull();
    mocks.preview = null; await render(); expect(mocks.list.mock.calls.length).toBeGreaterThan(calls);
    expect(aria('Edit Fixture announcement 1')).toBeDefined(); expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
  it('ordinary users never mount the protected admin list and receive only genuine public announcements', async () => {
    mocks.user = { id: 42, role: 'user' }; await render(); expect(mocks.list).not.toHaveBeenCalled();
    expect(container.querySelector('.cd-announcement-actions')).toBeNull(); expect(container.textContent).toContain('No announcements posted.');
    expect(container.textContent).not.toContain('Happy birthday');
    expect(mocks.feed).toHaveBeenLastCalledWith({ previewHandlerId: null }, expect.anything());
  });
  it('preserves genuine opt-in birthdays and month/day-only preferences without a birth year', async () => {
    mocks.user = { id: 42, role: 'user' }; feed.birthdayNames = ['Queried birthday teammate']; feed.upcomingBirthdays = [{ name: 'Queried upcoming teammate', dateLabel: 'Dec 9', daysAway: 1 }];
    await render(); expect(groupToggle('Birthdays').getAttribute('aria-expanded')).toBe('false'); expect(visibleText(container)).toContain('Happy birthday, Queried birthday teammate!'); await click(groupToggle('Birthdays')); expect(container.textContent).toContain('Today’s celebrations are shown above.'); expect(container.textContent).toContain('Remember to wish Queried upcoming teammate happy birthday · Dec 9 · tomorrow');
    await click(button('Share your birthday (optional)'));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('no birth year is collected');
    await click(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!); await fill('Month', '12'); await fill('Day', '8'); await submit();
    expect(mocks.birthday).toHaveBeenCalledWith({ isOptedIn: true, birthMonth: 12, birthDay: 8 });
    await act(async () => mocks.birthdayHook.mock.calls.at(-1)![0].onSuccess()); expect(mocks.invalidatePrefs).toHaveBeenCalled();
  });
  it('shows two updates by default and expands all recent items with links and genuine admin actions', async () => {
    list.push(announcement(5, { title: 'Another recent manual update', startsAt: new Date('2026-12-08T12:00:00Z') })); rebuildFeed();
    feed.teamUpdates.items.push({ ...releases[0], id: 'announcement:999', source: 'announcement', title: 'Unavailable manual source' });
    await render(); expect(container.querySelectorAll('[data-team-update]')).toHaveLength(2);
    const more = button('More updates (2)'); expect(more.getAttribute('aria-expanded')).toBe('false');
    more.focus(); expect(document.activeElement).toBe(more); expect(document.getElementById(more.getAttribute('aria-controls')!)).not.toBeNull();
    await click(more); expect(container.querySelectorAll('[data-team-update]')).toHaveLength(4);
    expect(container.querySelector('[data-team-update="announcement:999"] button')).toBeNull();
    expect(container.querySelector('[data-team-update="announcement:1"] a')?.getAttribute('href')).toBe('/intake?view=by-handler');
    expect(aria('Edit Fixture announcement 1')).toBeDefined();
    await click(button('Show fewer updates')); expect(container.querySelectorAll('[data-team-update]')).toHaveLength(2);
  });
  it('keeps all expanded source read-only in handler preview and rejects unsafe affected-page links', async () => {
    mocks.preview = { id: 7, name: 'Fixture Handler' };
    const source = 'First sentence. Second sentence. Full source only after expansion.';
    feed.teamUpdates.items = ['/training?tab=faq#help', '//outside.example', '/%2foutside.example', 'javascript:alert(1)'].map((actionHref, index) => ({ ...releases[0], id: `release:safe-${index}`, title: `Link fixture ${index}`, message: source, actionHref }));
    await render(); await click(button('More updates (2)'));
    for (const summary of container.querySelectorAll<HTMLElement>('[data-team-update] details summary')) await click(summary);
    expect(container.querySelectorAll('[data-team-update] details[open]')).toHaveLength(4);
    expect(Array.from(container.querySelectorAll('[data-team-update] a')).map(link => link.getAttribute('href'))).toEqual(['/training?tab=faq#help']);
    expect(container.querySelector('.cd-announcement-actions, .cd-mvp-management')).toBeNull();
    expect(aria('Add announcement')).toBeUndefined(); expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.archive).not.toHaveBeenCalled();
  });
  it('list failure keeps active public updates honest and editable-source controls unavailable', async () => {
    mocks.listError = new Error('No admin list'); await render();
    expect(container.textContent).toContain('Update editing is unavailable'); expect(container.querySelector('[data-team-update="announcement:1"] button')).toBeNull();
    expect(container.querySelector('[data-team-update="announcement:1"]')?.textContent).toContain('Fixture announcement 1');
    expect(mocks.archive).not.toHaveBeenCalled();
  });
  it('separates company holidays from unknown coverage and preserves the read-only calendar link', async () => {
    feed.companyHolidays = companyHolidaySummary(new Date('2026-12-24T17:00:00Z'));
    await render();
    const holidays = container.querySelector('[aria-label="Company Holidays"]')!;
    const timeOff = container.querySelector('[aria-label="Planned Team Time Off"]')!;
    expect(visibleText(holidays)).toContain('Christmas Eve');
    expect(holidays.textContent).toContain('Full company schedule (3 remaining)');
    expect(holidays.textContent).toContain('Early closure · time not supplied');
    expect(visibleText(holidays)).not.toContain('No 2027 schedule has been supplied');
    await click(Array.from(holidays.querySelectorAll('summary')).find(item => item.textContent === 'Schedule scope & hours')!);
    expect(visibleText(holidays)).toContain('No 2027 schedule has been supplied');
    expect(visibleText(timeOff)).toContain('does not mean nobody is away');
    expect(timeOff.textContent).toContain('name, date and OOO');
    expect(timeOff.textContent).not.toContain('Christmas');
    expect(timeOff.querySelector('a')?.getAttribute('href')).toBe(unavailableTimeOffCalendar().calendarUrl);
    expect(timeOff.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(timeOff.querySelector('button')?.className).toBe('cd-announcement-toggle');
  });
  it('keeps the full schedule collapsed and never renders past dates even after expansion', async () => {
    feed.companyHolidays = companyHolidaySummary(new Date('2026-12-02T17:00:00Z'));
    await render();
    const holidays = container.querySelector('[aria-label="Company Holidays"]')!;
    const schedule = holidays.querySelector('[aria-label="Full 2026 company schedule"]')!;
    const disclosure = schedule.closest('details')!;
    expect(disclosure.open).toBe(false);
    expect(visibleText(holidays)).toContain('Next scheduled: Dec 24, 2026 · Christmas Eve');
    expect(visibleText(holidays)).not.toContain('Dec 31');
    await click(disclosure.querySelector('summary')!); expect(disclosure.open).toBe(true);
    const dates = Array.from(schedule.querySelectorAll<HTMLElement>('[data-company-date]'));
    const expected = COMPANY_HOLIDAYS_2026.filter(item => item.date >= '2026-12-02');
    expect(dates.map(item => item.dataset.companyDate)).toEqual(expected.map(item => item.date));
    for (const [index, item] of dates.entries()) {
      expect(item.querySelector('time')?.getAttribute('datetime')).toBe(expected[index].date);
      expect(item.textContent).toContain(expected[index].name);
      expect(item.textContent).toContain('2026');
    }
    expect(holidays.textContent).not.toMatch(/Thanksgiving|Juneteenth|Memorial Day|New Year’s Day|Past company date/);
    expect(visibleText(holidays)).toContain('Provided 2026 dates only · today and future');
    expect(visibleText(holidays)).toContain('Dec 31');
  });
  it('keeps today on its Eastern date and never invents another year of schedule facts', async () => {
    feed.companyHolidays = companyHolidaySummary(new Date('2026-12-25T02:00:00Z'));
    await render();
    const holidays = container.querySelector('[aria-label="Company Holidays"]')!;
    const featured = holidays.querySelector('[aria-label="Featured company dates in the next 14 days"]')!;
    expect(Array.from(featured.querySelectorAll('time')).map(item => item.getAttribute('datetime'))).toEqual(['2026-12-24', '2026-12-25', '2026-12-31']);
    expect(holidays.querySelectorAll('[data-company-date]')).toHaveLength(3);
    expect(holidays.querySelector('.line-through')).toBeNull();
    feed.companyHolidays = companyHolidaySummary(new Date('2027-01-01T17:00:00Z')); await render();
    expect(holidays.querySelectorAll('[data-company-date]')).toHaveLength(0);
    expect(visibleText(holidays)).toContain('No further dates in the supplied 2026 schedule');
    expect(holidays.textContent).toContain('No 2027 schedule has been supplied');
  });
  it('renders supplied new-hire welcomes without fabricated IDs, birthdays or edit controls', async () => {
    await render();
    const welcomes = container.querySelector('[aria-label="New hire welcomes"]')!;
    expect(welcomes.classList.contains('cd-welcome-section')).toBe(true);
    expect(welcomes.querySelectorAll('.cd-welcome-chip')).toHaveLength(2);
    expect(welcomes.querySelectorAll('.cd-welcome-star')).toHaveLength(2);
    expect(welcomes.querySelector('.cd-welcome-chip .cd-announcement-item, .cd-welcome-chip img')).toBeNull();
    expect(welcomes.textContent).toContain('Welcome, Tanasia Hall!');
    expect(welcomes.textContent).toContain('Injury (PIP, UMBI, BI) · Started Dec 7, 2026');
    expect(welcomes.textContent).toContain('Welcome, Monique Scott!');
    expect(welcomes.textContent).toContain('Sr PD/Appraisal Specialist');
    expect(welcomes.querySelector('.cd-announcement-actions')).toBeNull();
    expect(welcomes.textContent).not.toContain('birthday');
    feed.newHireWelcomes = newHireWelcomes(new Date('2026-12-02T17:00:00Z')); await render();
    expect(container.textContent).toContain('Joining soon: Tanasia Hall');
    expect(container.textContent).toContain('Starts Dec 7, 2026');
    expect(welcomes.textContent).toContain('Joining soon: Monique Scott');
    expect(welcomes.textContent).not.toContain('Scheduled / upcoming welcome');
    expect(welcomes.textContent).not.toContain('Started');
    expect(welcomes.textContent).not.toContain('Welcome, Tanasia Hall!');
    expect(Array.from(welcomes.querySelectorAll('time')).map(item => item.getAttribute('datetime'))).toEqual(['2026-12-07', '2026-12-07']);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it('does not depend on obsolete weekly/major metadata for highlight labels', async () => {
    feed.teamUpdates = { items: [releases[0]] }; await render();
    expect(container.textContent).toContain('Feature highlights · 2 business days');
    expect(container.textContent).not.toMatch(/Weekly updates|Major launch|30 days|48 hr/);
  });
  it('bounds summaries to two sentences, preserving every character in accessible full details', async () => {
    const source = 'First sentence stays short. Second sentence stays short! Third sentence contains additional source.\nFinal line must remain unchanged.';
    releases[0].message = source; rebuildFeed(); await render();
    const article = container.querySelector('[data-team-update="release:fixture"]')!;
    expect(article.querySelector('.cd-announcement-summary')?.textContent).toBe('First sentence stays short. Second sentence stays short!');
    const details = article.querySelector('details')!;
    expect(details.open).toBe(false); expect(visibleText(article)).not.toContain('Third sentence');
    expect(details.querySelector('summary')?.getAttribute('aria-label')).toBe('Full announcement: Code-owned fixture release');
    await click(details.querySelector('summary')!); expect(details.open).toBe(true);
    expect(details.querySelector('.cd-announcement-source')?.textContent).toBe(source);
    expect(visibleText(article)).toContain('Final line must remain unchanged.');
    await click(details.querySelector('summary')!); expect(visibleText(article)).not.toContain('Third sentence');
  });
  it('bounds huge paragraphs and manual notices while preserving full source and safe affected-page links', async () => {
    const longSource = 'Very long source without a sentence boundary '.repeat(90);
    releases[0].message = longSource; releases[0].actionHref = '//outside.example';
    list.push(announcement(99, { category: 'new_hire', kind: 'message', message: longSource, actionHref: '/training?tab=new#help' })); rebuildFeed(); await render();
    for (const article of [container.querySelector('[data-team-update="release:fixture"]')!, container.querySelector('[aria-label="New hire welcomes"] .cd-announcement-item:last-child')!]) {
      expect(article.querySelector('.cd-announcement-summary')!.textContent!.length).toBeLessThanOrEqual(240);
      expect(article.querySelector('.cd-announcement-source')?.textContent).toBe(longSource);
    }
    expect(container.querySelector('[data-team-update="release:fixture"] a')).toBeNull();
    expect(container.querySelector('[aria-label="New hire welcomes"] .cd-announcement-item:last-child a')?.getAttribute('href')).toBe('/training?tab=new#help');
    await click(aria('Edit Fixture announcement 99')); expect(labelled('Message').value).toBe(longSource);
  });
  it('collapses groups with counted keyboard-focusable controls and preserves preferences outside birthdays', async () => {
    await render(); const toggle = groupToggle('What’s new');
    toggle.focus(); expect(document.activeElement).toBe(toggle); expect(toggle.textContent).toContain('2');
    const content = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(content.hidden).toBe(false); await click(toggle); expect(toggle.getAttribute('aria-expanded')).toBe('false'); expect(content.hidden).toBe(true);
    expect(visibleText(container)).not.toContain('Code-owned fixture release');
    expect(visibleText(container)).toContain('Share your birthday (optional)');
    await click(toggle); expect(visibleText(container)).toContain('Code-owned fixture release');
  });
  it('removes the old sidebar focus fallback even when the feed still contains legacy copy', async () => {
    feed.fallback = { message: 'Legacy fallback should not appear in this sidebar' }; await render();
    expect(container.textContent).not.toContain('Today’s focus'); expect(container.textContent).not.toContain('Legacy fallback');
    expect(container.querySelector('.cd-daily')).toBeNull();
  });
  it('puts priority welcomes before MVP and otherwise keeps MVP first with crowned names visible', async () => {
    feed.activeAnnouncements = [announcement(18, { category: 'mvp', kind: 'message', message: 'First Party: Fictional Winner.', startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86400000) })];
    feed.newHireWelcomes = [{ name: 'Confirmed New Hire', role: 'Claims Specialist', startDate: '2026-12-07', phase: 'upcoming', priority: true }];
    await render();
    expect(Array.from(container.querySelectorAll('.cd-announcement-section')).slice(0, 2).map(section => section.getAttribute('aria-label'))).toEqual(['New hire welcomes', 'Team MVP']);
    expect(visibleText(container)).toContain('Joining soon: Confirmed New Hire'); expect(visibleText(container)).toContain('Fictional Winner');
    feed.newHireWelcomes[0].priority = false; await render();
    expect(container.querySelector('.cd-announcement-section')?.getAttribute('aria-label')).toBe('Team MVP');
    expect(groupToggle('Team MVP').getAttribute('aria-expanded')).toBe('true');
  });
  it('promotes supplied Monday starters on the preceding business Friday without fabricating announcements', async () => {
    feed.activeAnnouncements = [announcement(18, { category: 'mvp', kind: 'message', message: 'First Party: Fictional Winner.', startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86400000) })];
    feed.newHireWelcomes = newHireWelcomes(new Date('2026-12-04T05:00:00Z')); await render();
    expect(container.querySelector('.cd-announcement-section')?.getAttribute('aria-label')).toBe('New hire welcomes');
    expect(visibleText(container)).toContain('Joining soon: Tanasia Hall');
    expect(visibleText(container)).toContain('Starts Dec 7, 2026');
    expect(mocks.save).not.toHaveBeenCalled();
    feed.newHireWelcomes = newHireWelcomes(new Date('2026-12-03T18:00:00Z')); await render();
    expect(container.querySelector('.cd-announcement-section')?.getAttribute('aria-label')).toBe('Team MVP');
  });
  it('does not show stale calendar facts or birthday names when the protected feed fails', async () => {
    feed.birthdayNames = ['Stale Private Name']; mocks.feedError = new Error('No feed'); await render();
    expect(container.textContent).not.toContain('Stale Private Name');
    expect(container.textContent).not.toContain('Tanasia Hall');
    expect(container.textContent).not.toContain('Christmas Eve');
    expect(container.querySelector('[aria-label="Planned Team Time Off"]')?.textContent).toContain('Coverage is unknown');
  });
  it('query failure shows retry rather than made-up announcements', async () => {
    mocks.feedError = new Error('No public feed'); await render(); expect(container.textContent).toContain('Announcements could not load'); expect(container.querySelectorAll('[data-team-update]')).toHaveLength(0);
    await click(button('Try again')); expect(mocks.refetch).toHaveBeenCalled();
  });
  it('presents the existing weekly picks as crowned names without title, dates, QA paragraphs or rationale', async () => {
    const original = announcement(8700005, { category: 'mvp', kind: 'message', title: 'Provisional MVP picks · Nov 25–Dec 1, 2026', message: 'First Party: Lorraine Tria.\nLiability: Giovanni Cabrera.\nSubro: Daniel Giono.\n\nProvisional selections. Recognition is pending QA review.', startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86400000) });
    feed.activeAnnouncements = [original];
    await render();
    const section = container.querySelector('[aria-label="Team MVP"]')!;
    expect(section.classList.contains('cd-mvp-section')).toBe(true);
    expect(container.querySelector('.cd-announcement-section')?.getAttribute('aria-label')).toBe('Team MVP');
    expect(Array.from(section.querySelectorAll('[data-mvp-name]')).map(row => row.getAttribute('data-mvp-name'))).toEqual(['Lorraine Tria', 'Giovanni Cabrera', 'Daniel Giano']);
    expect(Array.from(section.querySelectorAll('.cd-mvp-team')).map(row => row.textContent)).toEqual(['First Party team', 'Liability team', 'Subro team']);
    expect(Array.from(section.querySelectorAll('.cd-mvp-crown')).map(row => row.textContent)).toEqual(['👑', '👑', '👑']);
    expect(section.textContent).not.toMatch(/Provisional|QA review|Nov 25|Daniel Giono/);
    expect(section.querySelector('time')).toBeNull();
    expect(section.querySelector('.cd-mvp-management')?.hasAttribute('open')).toBe(false);
    await click(aria(`Edit ${original.title}`));
    expect(labelled('Message').value).toBe(original.message);
    expect(mocks.save).not.toHaveBeenCalled();
    expect(original.message).toContain('Daniel Giono');
  });
  it('gives handlers the same recognition without management controls or stale feed-error winners', async () => {
    mocks.user = { id: 42, role: 'user' };
    feed.activeAnnouncements = [announcement(17, { category: 'mvp', kind: 'message', message: 'First Party: Fictional Winner.', startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86400000) })];
    await render();
    expect(container.querySelector('[data-mvp-name="Fictional Winner"]')).not.toBeNull();
    expect(container.querySelector('.cd-mvp-management')).toBeNull();
    expect(mocks.list).not.toHaveBeenCalled();
    mocks.feedError = new Error('Feed unavailable'); await render();
    expect(container.querySelector('[data-mvp-name]')).toBeNull();
  });
});


describe('always-visible genuine celebrations and native expiry', () => {
  it('shows the existing one-day birthday notice outside every collapsed group with no insert or consent change', async () => {
    vi.setSystemTime(new Date('2026-12-07T17:00:00Z'));
    feed.activeAnnouncements = [announcement(9120001, { category: 'birthday', kind: 'message', title: 'Happy birthday, Fixture Teammate!', message: 'Wishing Fixture Teammate a wonderful birthday.', startsAt: new Date('2026-12-07T05:00:00Z'), endsAt: new Date('2026-12-08T04:59:59Z') })];
    feed.birthdayNames = []; feed.upcomingBirthdays = [{ name: 'Future Birthday', dateLabel: 'Dec 9', daysAway: 2 }];
    await render();
    for (const toggle of container.querySelectorAll<HTMLButtonElement>('.cd-announcement-section > header .cd-announcement-toggle')) if (toggle.getAttribute('aria-expanded') === 'true') await click(toggle);
    const strip = container.querySelector('[aria-label="Today’s birthdays"]')!;
    expect(strip).not.toBeNull(); expect(strip.closest('.cd-announcement-group-content')).toBeNull();
    expect(visibleText(container)).toContain('Happy birthday, Fixture Teammate!');
    expect(container.querySelectorAll('.cd-today-birthdays article')).toHaveLength(1);
    expect(container.textContent?.match(/Happy birthday, Fixture Teammate!/g)).toHaveLength(1);
    expect(visibleText(container)).not.toContain('Future Birthday');
    expect(groupToggle('Birthdays').getAttribute('aria-expanded')).toBe('false');
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.birthday).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(new Date('2026-12-08T05:00:00Z').getTime() - Date.now()); });
    expect(container.querySelector('[aria-label="Today’s birthdays"]')).toBeNull();
  });
  it('removes current MVP rows and count at the exact native cutoff with the cached feed unchanged', async () => {
    vi.setSystemTime(new Date('2026-12-08T19:59:59.999Z'));
    feed.activeAnnouncements = [announcement(8700005, { category: 'mvp', kind: 'message', message: 'First Party: Fictional Winner.', startsAt: new Date('2026-12-02T22:37:21Z'), endsAt: new Date('2026-12-09T22:37:21Z') })];
    await render(); expect(container.querySelector('[data-mvp-name="Fictional Winner"]')).not.toBeNull();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(container.querySelector('[data-mvp-name]')).toBeNull();
    expect(groupToggle('Team MVP').textContent).toContain('0');
    expect(container.textContent).not.toContain('Fictional Winner');
    expect(feed.activeAnnouncements).toHaveLength(1); expect(feed.activeAnnouncements[0].isActive).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.archive).not.toHaveBeenCalled();
  });
});

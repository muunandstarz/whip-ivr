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
async function submit() { await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); }
function rebuildFeed() {
  feed = { activeAnnouncements: list.filter(a => a.isActive && !a.isAutomated && (!a.startsAt || a.startsAt <= now) && (!a.endsAt || a.endsAt >= now)), teamUpdates: buildTeamUpdates(releases, list, now), birthdayNames: [], upcomingBirthdays: [], fallback: { message: null }, companyHolidays: companyHolidaySummary(now), plannedTimeOff: unavailableTimeOffCalendar(), newHireWelcomes: newHireWelcomes(now), viewer: { name: 'Fixture Admin', isHandlerPreview: false, isBirthday: false } };
}
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.user = { id: 41, role: 'admin' }; mocks.preview = null; mocks.listError = mocks.feedError = null; mocks.savePending = mocks.archivePending = false;
  list = [announcement(1), announcement(2, { title: 'Expired recap manual entry', startsAt: new Date('2026-12-01T18:00:00Z'), endsAt: new Date('2026-12-03T18:00:00Z') }), announcement(3, { title: 'Archived fixture entry', isActive: false }), announcement(4, { title: 'Automated fixture entry', isAutomated: true, kind: 'message', category: 'daily' })];
  releases = [{ id: 'release:fixture', source: 'release', title: 'Code-owned fixture release', message: 'Read-only deployment evidence', publishedAt: Date.parse('2026-12-08T16:00:00Z'), actionHref: '/training', actionLabel: 'Open Training' }];
  preference = null; rebuildFeed();
  mocks.feed.mockImplementation(() => ({ data: feed, isLoading: false, error: mocks.feedError, refetch: mocks.refetch }));
  mocks.list.mockImplementation(() => ({ data: list, error: mocks.listError }));
  mocks.prefs.mockImplementation(() => ({ data: { preference }, error: null }));
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
describe('Claims Desk announcements actual rendered native integration', () => {
  it('renders separated calendar sections with genuine 48h highlight and weekly recap; release notes stay read-only', async () => {
    await render();
    expect(Array.from(container.querySelectorAll('.cd-announcement-section')).map(s => s.getAttribute('aria-label'))).toEqual(['What’s new', 'Birthdays', 'Company Holidays', 'Planned Team Time Off', 'New hire welcomes', 'Team MVP']);
    const release = container.querySelector('[data-team-update="release:fixture"]')!;
    expect(release.textContent).toContain('New · 48 hr highlight'); expect(release.querySelector('button')).toBeNull();
    expect(container.querySelector('[data-team-update="announcement:2"]')?.textContent).toContain('Expired recap manual entry');
    expect(container.querySelector('[data-team-update="announcement:2"]')?.textContent).not.toContain('48 hr highlight');
    expect(feed.activeAnnouncements.some((a: any) => a.id === 2)).toBe(false);
    expect(container.textContent).not.toContain('Archived fixture entry'); expect(container.textContent).not.toContain('Automated fixture entry');
    expect(mocks.list).toHaveBeenCalledWith(undefined, expect.objectContaining({ refetchOnMount: 'always', retry: false }));
  });
  it('native admin can edit an expired recap entry using the actual protected-list ID and original window', async () => {
    await render(); await click(aria('Edit Expired recap manual entry'));
    expect(labelled('Title').value).toBe('Expired recap manual entry'); expect(labelled('Message').value).toBe(list[1].message);
    await fill('Title', 'Edited genuine recap'); await fill('Message', 'Updated actual manual entry'); await submit();
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ id: 2, title: 'Edited genuine recap', message: 'Updated actual manual entry', kind: 'feature', category: 'whats_new', isActive: true, startsAt: list[1].startsAt, endsAt: list[1].endsAt }));
    await act(async () => mocks.saveHook.mock.calls.at(-1)![0].onSuccess());
    expect(container.querySelector('[role="dialog"]')).toBeNull(); expect(mocks.invalidateFeed).toHaveBeenCalled(); expect(mocks.invalidateList).toHaveBeenCalled();
  });
  it('archives genuine expired recap entries without deleting or mutating release notes', async () => {
    await render(); await click(aria('Remove Expired recap manual entry'));
    expect(mocks.archive).toHaveBeenCalledWith({ id: 2 }); expect(mocks.save).not.toHaveBeenCalled();
    list[1].isActive = false; rebuildFeed(); await act(async () => mocks.archiveHook.mock.calls.at(-1)![0].onSuccess()); await render();
    expect(container.querySelector('[data-team-update="announcement:2"]')).toBeNull();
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
    expect(container.textContent).toContain('Expired recap manual entry'); expect(button('Share your birthday (optional)')).toBeUndefined();
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.archive).not.toHaveBeenCalled();
  });
  it('preview switches unmount admin controls/editor and return immediately remounts protected list', async () => {
    await render(); await click(aria('Edit Expired recap manual entry')); expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    const calls = mocks.list.mock.calls.length;
    mocks.preview = { id: 7, name: 'Fixture Handler' }; await render();
    expect(mocks.list.mock.calls).toHaveLength(calls); expect(container.querySelector('[role="dialog"]')).toBeNull(); expect(container.querySelector('.cd-announcement-actions')).toBeNull();
    mocks.preview = null; await render(); expect(mocks.list.mock.calls.length).toBeGreaterThan(calls);
    expect(aria('Edit Expired recap manual entry')).toBeDefined(); expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
  it('ordinary users never mount the protected admin list and receive only genuine public announcements', async () => {
    mocks.user = { id: 42, role: 'user' }; await render(); expect(mocks.list).not.toHaveBeenCalled();
    expect(container.querySelector('.cd-announcement-actions')).toBeNull(); expect(container.textContent).toContain('No announcements posted.');
    expect(container.textContent).not.toContain('Happy birthday');
    expect(mocks.feed).toHaveBeenLastCalledWith({ previewHandlerId: null }, expect.anything());
  });
  it('preserves genuine opt-in birthdays and month/day-only preferences without a birth year', async () => {
    mocks.user = { id: 42, role: 'user' }; feed.birthdayNames = ['Queried birthday teammate']; feed.upcomingBirthdays = [{ name: 'Queried upcoming teammate', dateLabel: 'Dec 9', daysAway: 1 }];
    await render(); expect(container.textContent).toContain('Remember to wish Queried birthday teammate happy birthday · today'); expect(container.textContent).toContain('Remember to wish Queried upcoming teammate happy birthday · Dec 9 · tomorrow');
    await click(button('Share your birthday (optional)'));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('no birth year is collected');
    await click(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!); await fill('Month', '12'); await fill('Day', '8'); await submit();
    expect(mocks.birthday).toHaveBeenCalledWith({ isOptedIn: true, birthMonth: 12, birthDay: 8 });
    await act(async () => mocks.birthdayHook.mock.calls.at(-1)![0].onSuccess()); expect(mocks.invalidatePrefs).toHaveBeenCalled();
  });
  it('retains recap expansion and hides controls for unknown/manual IDs rather than inventing a target', async () => {
    list.push(announcement(5, { startsAt: new Date('2026-12-05T18:00:00Z'), endsAt: new Date('2026-12-07T18:00:00Z') })); rebuildFeed();
    feed.teamUpdates.items.push({ ...releases[0], id: 'announcement:999', source: 'announcement', title: 'Unavailable manual source' });
    await render(); expect(container.querySelectorAll('[data-team-update]')).toHaveLength(3);
    await click(button('View all 5 updates')); expect(container.querySelectorAll('[data-team-update]')).toHaveLength(5);
    expect(container.querySelector('[data-team-update="announcement:999"] button')).toBeNull();
    await click(button('Show fewer updates')); expect(container.querySelectorAll('[data-team-update]')).toHaveLength(3);
  });
  it('list failure keeps public recap honest and editable-source controls unavailable', async () => {
    mocks.listError = new Error('No admin list'); await render();
    expect(container.textContent).toContain('Recap editing is unavailable'); expect(container.querySelector('[data-team-update="announcement:2"] button')).toBeNull();
    expect(container.querySelector('[data-team-update="announcement:2"]')?.textContent).toContain('Expired recap manual entry');
    expect(mocks.archive).not.toHaveBeenCalled();
  });
  it('separates confirmed holidays from unknown live coverage and uses only the exact read-only calendar link', async () => {
    feed.companyHolidays = companyHolidaySummary(new Date('2026-12-24T17:00:00Z'));
    await render();
    const holidays = container.querySelector('[aria-label="Company Holidays"]')!;
    const timeOff = container.querySelector('[aria-label="Planned Team Time Off"]')!;
    expect(holidays.textContent).toContain('Christmas Eve');
    expect(holidays.textContent).toContain('Full 2026 company schedule');
    expect(holidays.textContent).toContain('Early closure · time not supplied');
    expect(holidays.textContent).toContain('No 2027 schedule has been supplied');
    expect(timeOff.textContent).toContain('does not mean nobody is away');
    expect(timeOff.textContent).toContain('name, date and OOO');
    expect(timeOff.textContent).not.toContain('Christmas');
    expect(timeOff.querySelector('a')?.getAttribute('href')).toBe(unavailableTimeOffCalendar().calendarUrl);
    expect(timeOff.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(timeOff.querySelector('button')).toBeNull();
  });
  it('shows every supplied holiday now without expanding a calendar and mutes only past dates', async () => {
    feed.companyHolidays = companyHolidaySummary(new Date('2026-12-02T17:00:00Z'));
    await render();
    const holidays = container.querySelector('[aria-label="Company Holidays"]')!;
    const schedule = holidays.querySelector('[aria-label="Full 2026 company schedule"]')!;
    const dates = Array.from(schedule.querySelectorAll<HTMLElement>('[data-company-date]'));
    expect(dates.map(item => item.dataset.companyDate)).toEqual(COMPANY_HOLIDAYS_2026.map(item => item.date));
    expect(holidays.querySelector('details')).toBeNull();
    expect(schedule.closest('details')).toBeNull();
    for (const [index, item] of dates.entries()) {
      const past = COMPANY_HOLIDAYS_2026[index].date < '2026-12-02';
      expect(item.querySelector('time')?.getAttribute('datetime')).toBe(COMPANY_HOLIDAYS_2026[index].date);
      expect(item.querySelector('time')?.textContent).toContain('2026');
      expect(item.textContent).toContain(COMPANY_HOLIDAYS_2026[index].name);
      expect(item.dataset.past).toBe(String(past));
      expect(item.classList.contains('text-muted-foreground')).toBe(past);
      expect(item.querySelector('.line-through') !== null).toBe(past);
      if (past) expect(item.textContent).toContain('Past company date');
      if (COMPANY_HOLIDAYS_2026[index].kind === 'early_closure') expect(item.textContent).toContain('time not supplied');
    }
    expect(dates.filter(item => item.dataset.past === 'true')).toHaveLength(8);
    expect(holidays.querySelector('[aria-label="Featured company dates in the next 14 days"]')?.textContent).toContain('No confirmed company holidays or early closures in the next 14 days');
    expect(schedule.textContent).not.toMatch(/Martin Luther|Presidents|Veterans|Columbus|2027/);
  });
  it('retains the supplemental two-week highlights and never strikes a date on its Eastern day', async () => {
    feed.companyHolidays = companyHolidaySummary(new Date('2026-12-25T02:00:00Z'));
    await render();
    const holidays = container.querySelector('[aria-label="Company Holidays"]')!;
    const featured = holidays.querySelector('[aria-label="Featured company dates in the next 14 days"]')!;
    expect(Array.from(featured.querySelectorAll('time')).map(item => item.getAttribute('datetime'))).toEqual(['2026-12-24', '2026-12-25', '2026-12-31']);
    expect(holidays.querySelector('[data-company-date="2026-12-24"] .line-through')).toBeNull();
    expect(holidays.querySelectorAll('[data-company-date]')).toHaveLength(11);
    feed.companyHolidays = companyHolidaySummary(new Date('2027-01-01T17:00:00Z'));
    await render();
    expect(holidays.querySelectorAll('[data-past="true"]')).toHaveLength(11);
    expect(holidays.textContent).toContain('No 2027 schedule has been supplied');
  });
  it('renders supplied new-hire welcomes without fabricated IDs, birthdays or edit controls', async () => {
    await render();
    const welcomes = container.querySelector('[aria-label="New hire welcomes"]')!;
    expect(welcomes.textContent).toContain('Welcome, Tanasia Brown!');
    expect(welcomes.textContent).toContain('Injury Specialist · Started Dec 7, 2026');
    expect(welcomes.textContent).toContain('Welcome, Monique Scott!');
    expect(welcomes.textContent).toContain('Sr PD/Appraisal Specialist');
    expect(welcomes.querySelector('.cd-announcement-actions')).toBeNull();
    expect(welcomes.textContent).not.toContain('birthday');
    feed.newHireWelcomes = newHireWelcomes(new Date('2026-12-02T17:00:00Z')); await render();
    expect(container.textContent).toContain('Joining soon: Tanasia Brown');
    expect(container.textContent).toContain('Starts Dec 7, 2026');
    expect(welcomes.textContent).toContain('Joining soon: Monique Scott');
    expect(welcomes.textContent).toContain('Scheduled / upcoming welcome');
    expect(welcomes.textContent).not.toContain('Started');
    expect(welcomes.textContent).not.toContain('Welcome, Tanasia Brown!');
    expect(Array.from(welcomes.querySelectorAll('time')).map(item => item.getAttribute('datetime'))).toEqual(['2026-12-07', '2026-12-07']);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it('labels the default weekly window and explicitly major 30-day launches', async () => {
    releases[0].importance = 'major'; rebuildFeed(); await render();
    expect(container.textContent).toContain('Weekly updates · Major launches stay 30 days');
    expect(container.querySelector('[data-team-update="release:fixture"]')?.textContent).toContain('Major launch · 30 days');
  });
  it('does not show stale calendar facts or birthday names when the protected feed fails', async () => {
    feed.birthdayNames = ['Stale Private Name']; mocks.feedError = new Error('No feed'); await render();
    expect(container.textContent).not.toContain('Stale Private Name');
    expect(container.textContent).not.toContain('Tanasia Brown');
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

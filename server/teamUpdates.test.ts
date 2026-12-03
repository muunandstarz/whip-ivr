import { describe, expect, it } from 'vitest';
import { buildTeamUpdates, safeDashboardUpdateHref, type TeamUpdate, type TeamUpdateAnnouncement } from '../shared/teamUpdates.js';

const NOW = new Date('2026-12-01T16:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const ago = (milliseconds: number) => new Date(NOW.getTime() - milliseconds);

function release(id: string, publishedAt = NOW.getTime(), overrides: Partial<TeamUpdate> = {}): TeamUpdate {
  return {
    id,
    title: 'Product improvement',
    message: 'A useful change for the team.',
    actionLabel: 'View update',
    actionHref: '/dashboard',
    publishedAt,
    source: 'release',
    ...overrides,
  };
}

function announcement(id: number, overrides: Partial<TeamUpdateAnnouncement> = {}): TeamUpdateAnnouncement {
  return {
    id,
    title: 'Manual product announcement',
    message: 'A useful improvement published by an admin.',
    kind: 'feature',
    isActive: true,
    startsAt: ago(HOUR_MS),
    endsAt: ago(-HOUR_MS),
    createdAt: ago(DAY_MS),
    actionLabel: 'Open page',
    actionHref: '/settings?tab=announcements#team-updates',
    ...overrides,
  };
}

const ids = (items: readonly TeamUpdate[]) => items.map((item) => item.id);

describe('safeDashboardUpdateHref', () => {
  it.each([
    '/',
    '/dashboard',
    '/settings?tab=announcements#team-updates',
    '/loss-intake?status=open&handler=7',
    '/claims-qa#my-scorecards',
    '/reports?period=month&month=2026-11',
    '/rental?search=Mary%20Joy',
    '/settings?returnTo=%2Fdashboard',
    '/settings?label=Caf%C3%A9',
  ])('preserves the safe internal query/hash URL %s', (href) => {
    expect(safeDashboardUpdateHref(href)).toBe(href);
  });

  it('trims ordinary outer spaces without dropping query or hash information', () => {
    expect(safeDashboardUpdateHref(' /settings?tab=announcements#updates ')).toBe('/settings?tab=announcements#updates');
  });

  it.each([
    null,
    undefined,
    123,
    {},
    '',
    '   ',
    'dashboard',
    '?tab=announcements',
    '#updates',
    '//evil.example/path',
    '///evil.example/path',
    'https://evil.example/path',
    'https://dashboard.invalid/dashboard',
    'http://evil.example/path',
    'javascript:alert(1)',
    'data:text/html,unsafe',
    'mailto:team@example.com',
    '/\\evil.example',
    '\\dashboard',
    '/dashboard\\settings',
    '/dashboard\n',
    '\t/dashboard',
    '/dash\u0000board',
    '/dashboard?x=\u007f',
    '/dashboard#\u0085',
    '/%2fevil.example',
    '/%2Fevil.example',
    '/%5cevil.example',
    '/dashboard?x=%0a',
    '/dashboard#%00',
    '/dashboard#%7f',
    '/dashboard#%C2%85',
    '/..//evil.example',
    '/%2e%2e//evil.example',
    '/dashboard?malformed=%',
  ])('rejects the unsafe or non-relative destination %j', (href) => {
    expect(safeDashboardUpdateHref(href)).toBeNull();
  });
});

describe('buildTeamUpdates', () => {
  it('returns honest business-day metadata when nothing is published', () => {
    expect(buildTeamUpdates([], [], NOW)).toEqual({ items: [], latest: null, retentionPolicy: 'twoBusinessDays', windowBusinessDays: 2 });
  });

  it('includes both two-business-day endpoints and excludes just-old and future releases', () => {
    const result = buildTeamUpdates([
      release('at-now'),
      release('at-2-business-days', ago(4 * DAY_MS).getTime()),
      release('too-old', ago(4 * DAY_MS + 1).getTime()),
      release('future', NOW.getTime() + 1),
    ], [], NOW);
    expect(ids(result.items)).toEqual(['at-now', 'at-2-business-days']);
    expect(result.latest?.id).toBe('at-now');
  });

  it('applies the same inclusive business-day window to manual feature starts', () => {
    const result = buildTeamUpdates([], [
      announcement(1, { startsAt: NOW }),
      announcement(2, { startsAt: ago(4 * DAY_MS), endsAt: ago(2 * DAY_MS) }),
      announcement(3, { startsAt: ago(4 * DAY_MS + 1) }),
      announcement(4, { startsAt: ago(-1) }),
    ], NOW);
    expect(ids(result.items)).toEqual(['announcement:1', 'announcement:2']);
  });

  it('uses createdAt only when startsAt is absent, including its boundaries and future exclusion', () => {
    const result = buildTeamUpdates([], [
      announcement(1, { startsAt: null, createdAt: NOW }),
      announcement(2, { startsAt: null, createdAt: ago(4 * DAY_MS) }),
      announcement(3, { startsAt: null, createdAt: ago(4 * DAY_MS + 1) }),
      announcement(4, { startsAt: null, createdAt: ago(-1) }),
      announcement(5, { startsAt: ago(-DAY_MS), createdAt: ago(HOUR_MS) }),
      announcement(6, { startsAt: ago(31 * DAY_MS), createdAt: ago(HOUR_MS) }),
    ], NOW);
    expect(ids(result.items)).toEqual(['announcement:1', 'announcement:2']);
    expect(result.items[0].publishedAt).toBe(NOW.getTime());
  });

  it('expires major and routine releases identically, without an old major recap', () => {
    const result = buildTeamUpdates([
      release('routine-default-old', ago(8 * DAY_MS).getTime()),
      release('routine-explicit-boundary', ago(4 * DAY_MS).getTime(), { importance: 'routine' }),
      release('major-boundary', ago(4 * DAY_MS).getTime(), { importance: 'major' }),
      release('major-expired', ago(4 * DAY_MS + 1).getTime(), { importance: 'major' }),
      release('major-old', ago(20 * DAY_MS).getTime(), { importance: 'major' }),
      release('major-future', NOW.getTime() + 1, { importance: 'major' }),
    ], [], NOW);
    expect(ids(result.items)).toEqual(['major-boundary', 'routine-explicit-boundary']);
    expect(result.latest?.id).toBe('major-boundary');
    expect(result).toMatchObject({ retentionPolicy: 'twoBusinessDays', windowBusinessDays: 2 });
  });

  it('does not accept a major retention override from a manual announcement row', () => {
    const manual = { ...announcement(99, { startsAt: ago(20 * DAY_MS) }), importance: 'major' };
    expect(buildTeamUpdates([], [manual], NOW).items).toEqual([]);
  });

  it('keeps a release at the exact business-day cutoff and removes it entirely one millisecond later', () => {
    const boundary = release('boundary', ago(4 * DAY_MS).getTime());
    const older = release('older', ago(4 * DAY_MS + 1).getTime());
    expect(buildTeamUpdates([boundary, older], [], NOW).latest?.id).toBe('boundary');
    const olderOnly = buildTeamUpdates([older], [], NOW);
    expect(ids(olderOnly.items)).toEqual([]);
    expect(olderOnly.latest).toBeNull();
  });

  it('applies the business-day boundary to announcements with no stored expiry', () => {
    const boundary = announcement(1, { startsAt: ago(4 * DAY_MS), endsAt: null });
    const older = announcement(2, { startsAt: ago(4 * DAY_MS + 1), endsAt: null });
    expect(buildTeamUpdates([], [boundary, older], NOW).latest?.id).toBe('announcement:1');
    expect(buildTeamUpdates([], [older], NOW).latest).toBeNull();
  });

  it('ignores legacy stored expiry but never keeps an older hidden recap', () => {
    const result = buildTeamUpdates([], [
      announcement(1, { startsAt: ago(HOUR_MS), endsAt: ago(1) }),
      announcement(2, { startsAt: ago(20 * DAY_MS), endsAt: ago(18 * DAY_MS) }),
    ], NOW);
    expect(ids(result.items)).toEqual(['announcement:1']);
    expect(result.latest?.id).toBe('announcement:1');
  });

  it('does not let stored end dates shorten the business-day policy', () => {
    const atExpiry = announcement(1, { endsAt: NOW });
    const expired = announcement(2, { endsAt: ago(1) });
    expect(buildTeamUpdates([], [atExpiry], NOW).latest?.id).toBe('announcement:1');
    const result = buildTeamUpdates([], [expired], NOW);
    expect(result.items).toHaveLength(1);
    expect(result.latest?.id).toBe('announcement:2');
  });

  it('does not let a distant expiry extend the business-day policy', () => {
    const result = buildTeamUpdates([], [
      announcement(1, { startsAt: ago(5 * DAY_MS), endsAt: ago(-10 * DAY_MS) }),
    ], NOW);
    expect(result.items).toHaveLength(0);
    expect(result.latest).toBeNull();
  });

  it('preserves explicit archive semantics regardless of age or expiry', () => {
    const visible = announcement(1, { endsAt: ago(1) });
    expect(buildTeamUpdates([], [visible], NOW).items).toHaveLength(1);
    expect(buildTeamUpdates([], [{ ...visible, isActive: false }], NOW)).toEqual({
      items: [], latest: null, retentionPolicy: 'twoBusinessDays', windowBusinessDays: 2,
    });
    const recentArchived = announcement(2, { isActive: false });
    expect(buildTeamUpdates([], [recentArchived], NOW).items).toEqual([]);
    expect(visible.isActive).toBe(true);
  });

  it('excludes daily and manual non-feature messages without affecting release notes', () => {
    const automatedDaily = { ...announcement(2, { kind: 'message' }), isAutomated: true };
    const result = buildTeamUpdates([release('release:1')], [
      announcement(1, { kind: 'message' }),
      automatedDaily,
      announcement(3, { isActive: false }),
    ], NOW);
    expect(ids(result.items)).toEqual(['release:1']);
  });

  it('merges manual features and catalogue releases, newest first with stable source IDs', () => {
    const result = buildTeamUpdates([
      release('release:older', ago(4 * DAY_MS).getTime(), { importance: 'major' }),
      release('release:newer', ago(2 * HOUR_MS).getTime()),
    ], [announcement(42), announcement(7, { startsAt: ago(3 * DAY_MS) })], NOW);
    expect(ids(result.items)).toEqual(['announcement:42', 'release:newer', 'announcement:7', 'release:older']);
    expect(result.items.map((item) => item.source)).toEqual(['announcement', 'release', 'announcement', 'release']);
    expect(result.latest).toBe(result.items[0]);
    expect(result.items[0]).toMatchObject({
      title: 'Manual product announcement',
      message: 'A useful improvement published by an admin.',
      actionLabel: 'Open page',
      actionHref: '/settings?tab=announcements#team-updates',
      publishedAt: ago(HOUR_MS).getTime(),
    });
  });

  it('selects a current feature despite its legacy stored expiry', () => {
    const result = buildTeamUpdates([release('release:fresh', ago(2 * HOUR_MS).getTime())], [
      announcement(1, { endsAt: ago(1) }),
    ], NOW);
    expect(ids(result.items)).toEqual(['announcement:1', 'release:fresh']);
    expect(result.latest?.id).toBe('announcement:1');
  });

  it('sorts equal publication times by stable ID independent of input order', () => {
    const releases = [release('release:z'), release('release:a')];
    const announcements = [announcement(2, { startsAt: NOW }), announcement(1, { startsAt: NOW })];
    const expected = buildTeamUpdates(releases, announcements, NOW);
    expect(ids(expected.items)).toEqual(['announcement:1', 'announcement:2', 'release:a', 'release:z']);
    expect(buildTeamUpdates([...releases].reverse(), [...announcements].reverse(), NOW)).toEqual(expected);
  });

  it('deduplicates stable IDs, keeping the newest occurrence rather than deduplicating titles', () => {
    const releases = [
      release('release:same', ago(DAY_MS).getTime(), { title: 'Old revision' }),
      release('release:same', ago(HOUR_MS).getTime(), { title: 'Latest revision' }),
      release('release:distinct', ago(2 * DAY_MS).getTime(), { title: 'Latest revision' }),
    ];
    const announcements = [
      announcement(1, { startsAt: ago(2 * DAY_MS) }),
      announcement(1, { startsAt: ago(2 * HOUR_MS) }),
    ];
    const result = buildTeamUpdates(releases, announcements, NOW);
    expect(ids(result.items)).toEqual(['release:same', 'announcement:1', 'release:distinct']);
    expect(result.items[0].title).toBe('Latest revision');
    expect(buildTeamUpdates([...releases].reverse(), [...announcements].reverse(), NOW)).toEqual(result);
  });

  it('resolves duplicate-ID content ties deterministically and deduplicates across sources', () => {
    const releases = [
      release('release:duplicate', NOW.getTime(), { title: 'Zulu' }),
      release('release:duplicate', NOW.getTime(), { title: 'Alpha' }),
      release('announcement:7', ago(2 * HOUR_MS).getTime()),
    ];
    const announcements = [announcement(7)];
    const result = buildTeamUpdates(releases, announcements, NOW);
    expect(ids(result.items)).toEqual(['release:duplicate', 'announcement:7']);
    expect(result.items[0].title).toBe('Alpha');
    expect(result.items[1].source).toBe('announcement');
    expect(buildTeamUpdates([...releases].reverse(), announcements, NOW)).toEqual(result);
  });

  it('resolves duplicate release IDs with different importance independently of input order', () => {
    const releases = [release('duplicate', NOW.getTime(), { importance: 'major' }), release('duplicate', NOW.getTime(), { importance: 'routine' })];
    const expected = buildTeamUpdates(releases, [], NOW);
    expect(buildTeamUpdates([...releases].reverse(), [], NOW)).toEqual(expected);
    expect(expected.items).toHaveLength(1);
  });

  it('deduplicates identical content regardless of obsolete stored expiry', () => {
    const duplicates = [announcement(1), announcement(1, { endsAt: ago(1) })];
    const result = buildTeamUpdates([], duplicates, NOW);
    expect(result.items).toHaveLength(1);
    expect(result.latest?.id).toBe('announcement:1');
    expect(buildTeamUpdates([], [...duplicates].reverse(), NOW)).toEqual(result);
  });

  it('sanitizes action URLs from both sources without removing the product update', () => {
    const result = buildTeamUpdates([
      release('release:unsafe', NOW.getTime(), { actionHref: 'javascript:alert(1)' }),
      release('release:safe', ago(DAY_MS).getTime(), { actionHref: '/reports?month=2026-11#trend', actionLabel: ' View reports ' }),
    ], [announcement(1, { actionHref: '//evil.example' })], NOW);
    expect(result.items.find((item) => item.id === 'release:unsafe')).toMatchObject({ actionHref: null, actionLabel: null });
    expect(result.items.find((item) => item.id === 'announcement:1')).toMatchObject({ actionHref: null, actionLabel: null });
    expect(result.items.find((item) => item.id === 'release:safe')).toMatchObject({ actionHref: '/reports?month=2026-11#trend', actionLabel: 'View reports' });
    expect(result.items).toHaveLength(3);
  });

  it('handles missing optional action metadata and no startsAt structurally', () => {
    const manual = { id: 'manual', title: 'A change', message: 'Details', kind: 'feature', isActive: true, createdAt: NOW };
    expect(buildTeamUpdates([], [manual], NOW).items[0]).toEqual({
      id: 'announcement:manual', title: 'A change', message: 'Details',
      source: 'announcement', publishedAt: NOW.getTime(), actionLabel: null, actionHref: null,
    });
  });

  it('excludes non-finite publication dates', () => {
    const result = buildTeamUpdates([
      release('invalid', Number.NaN),
      release('infinite', Number.POSITIVE_INFINITY),
    ], [announcement(1, { startsAt: new Date('invalid') })], NOW);
    expect(result).toEqual({ items: [], latest: null, retentionPolicy: 'twoBusinessDays', windowBusinessDays: 2 });
  });

  it('does not mutate caller-owned arrays, entries, actions, or timestamps', () => {
    const originalRelease = Object.freeze(release('release:1', NOW.getTime(), { actionHref: ' /dashboard ', actionLabel: ' Open ' }));
    const originalAnnouncement = Object.freeze(announcement(1));
    const releases = Object.freeze([originalRelease]);
    const announcements = Object.freeze([originalAnnouncement]);
    const originalNow = NOW.getTime();
    const originalStart = originalAnnouncement.startsAt?.getTime();
    const first = buildTeamUpdates(releases, announcements, NOW);
    expect(buildTeamUpdates(releases, announcements, NOW)).toEqual(first);
    expect(originalRelease.actionHref).toBe(' /dashboard ');
    expect(originalRelease.actionLabel).toBe(' Open ');
    expect(originalAnnouncement.startsAt?.getTime()).toBe(originalStart);
    expect(NOW.getTime()).toBe(originalNow);
    expect(first.items.find((item) => item.id === originalRelease.id)).not.toBe(originalRelease);
  });
});

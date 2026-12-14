import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getTableName } from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import type { TrpcContext } from '../_core/context';
import type { User } from '../../drizzle/schema';
const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock('../db.js', () => ({ getDb: mocks.getDb }));
import { announcementsRouter } from './announcements';
import { dailyEncouragement } from '../../shared/dailyEncouragement';
const NOW = new Date('2026-12-02T17:00:00Z');
const admin: User = { id: 41, openId: 'fixture', name: 'Shared Display Name', email: 'admin@example.test', role: 'admin', handlerProfileId: null, loginMethod: 'clerk', onboardingSeenAt: null, createdAt: NOW, updatedAt: NOW, lastSignedIn: NOW };
const caller = (user: User | null = admin, headers: Record<string, unknown> = {}) => announcementsRouter.createCaller({ user, req: { headers }, res: {} } as TrpcContext);
const dialect = new MySqlDialect();
let handlerRows: any[];
let linkedRows: any[];
let preferences: any[];
let announcementRows: any[];
let writes: any[];
let reads: { table: string; params: unknown[]; sql: string }[];
function database() {
  return {
    select: vi.fn(() => ({ from: (table: any) => {
      const name = getTableName(table);
      let params: unknown[] = [];
      // Current native admission reads membership before the calendar procedure.
      // Keep the real access guard; only these fictional native users are admitted.
      const data = () => name === 'avowprint_workspace_members' ? ([41, 42].includes(Number(params[0])) ? [{ userId: Number(params[0]), claimsAccess: true, role: 'none', active: true }] : []) : name === 'handlers' ? handlerRows : name === 'users' ? linkedRows : name === 'user_birthday_preferences' ? preferences.filter(item => item.userId === params[0]) : name === 'dashboard_announcements' ? announcementRows : [];
      const chain = {
        where: (expression: any) => { const query = dialect.sqlToQuery(expression); params = query.params; reads.push({ table: name, ...query }); return chain; },
        limit: async () => data(),
        orderBy: async () => data(),
        innerJoin: async () => preferences,
      };
      return chain;
    } })),
    insert: vi.fn((table: any) => ({ values: async (values: any) => { writes.push({ table: getTableName(table), values }); return [{ insertId: 99 }]; } })),
    update: vi.fn((table: any) => ({ set: (values: any) => ({ where: async () => writes.push({ table: getTableName(table), values }) }) })),
  };
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(NOW); vi.clearAllMocks(); writes = []; reads = [];
  handlerRows = [{ name: 'Shared Display Name', email: null }]; linkedRows = [];
  announcementRows = [];
  preferences = [{ userId: 41, name: 'Shared Display Name', birthMonth: 12, birthDay: 2, isOptedIn: true }];
  mocks.getDb.mockResolvedValue(database());
});
afterEach(() => vi.useRealTimers());

describe('announcement birthday identity and calendar API (mocked storage)', () => {
  it('returns the exact personal birthday boolean by user ID and source-bounded calendar fields', async () => {
    const response = await caller().getDashboardMessage();
    expect(response.viewer).toEqual({ name: 'Shared Display Name', isHandlerPreview: false, isBirthday: true });
    expect(response.birthdayNames).toEqual(['Shared Display Name']);
    expect(response.companyHolidays.upcoming).toEqual([]);
    expect(response.plannedTimeOff.status).toBe('unavailable');
    expect(response.newHireWelcomes.map(item => item.name)).toEqual(['Tanasia Hall', 'Monique Scott']);
    expect(writes).toEqual([]);
  });
  it('does not infer birthday identity from another person with the same name', async () => {
    const response = await caller({ ...admin, id: 42 }).getDashboardMessage();
    expect(response.birthdayNames).toEqual(['Shared Display Name']);
    expect(response.viewer.isBirthday).toBe(false);
  });
  it.each([null, 'no-linked-account@example.test'])('never falls back to the admin preference in an unlinked preview (%s)', async email => {
    handlerRows = [{ name: admin.name, email }];
    const client = caller({ ...admin, handlerProfileId: 7 });
    expect((await client.getDashboardMessage({ previewHandlerId: 7 })).viewer).toEqual({ name: admin.name, isHandlerPreview: true, isBirthday: false });
    expect((await client.getBirthdayPreference({ previewHandlerId: 7 })).preference).toBeNull();
    expect(reads.filter(item => item.table === 'user_birthday_preferences')).toEqual([]);
    expect(writes).toEqual([]);
  });
  it('uses an exact unique linked account, and fails closed for ambiguous emails', async () => {
    handlerRows = [{ name: 'Preview Name', email: 'LINKED@example.test' }]; linkedRows = [{ id: 42, name: 'Linked Account' }];
    preferences.push({ userId: 42, name: 'Linked Account', birthMonth: 12, birthDay: 2, isOptedIn: true });
    const client = caller({ ...admin, handlerProfileId: 7 });
    expect((await client.getDashboardMessage()).viewer).toEqual({ name: 'Linked Account', isHandlerPreview: true, isBirthday: true });
    expect((await client.getBirthdayPreference()).preference).toMatchObject({ userId: 42 });
    expect(reads.find(item => item.table === 'users')?.params).toEqual(['linked@example.test']);
    linkedRows.push({ id: 43, name: 'Ambiguous' });
    expect((await client.getDashboardMessage()).viewer.isBirthday).toBe(false);
    expect((await client.getBirthdayPreference()).preference).toBeNull();
  });
  it('treats preview cache input only as a cache key, never an authorization or identity override', async () => {
    const response = await caller({ ...admin, id: 42, role: 'user' }).getDashboardMessage({ previewHandlerId: 7 });
    expect(response.viewer).toMatchObject({ isHandlerPreview: false, isBirthday: false });
    expect(reads.some(item => item.table === 'handlers')).toBe(false);
  });
  it.each([
    [{ ...admin, handlerProfileId: 7 }, {}],
    [admin, { 'x-impersonate-handler-id': '7' }],
    [{ ...admin, role: 'user' }, { 'x-impersonate-handler-id': '7' }],
  ] as const)('rejects birthday writes during impersonation before any storage reads', async (user, headers) => {
    await expect(caller(user as User, headers).setBirthdayPreference({ isOptedIn: true, birthMonth: 12, birthDay: 2 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(reads.filter(item => item.table !== 'avowprint_workspace_members')).toEqual([]); expect(writes).toEqual([]);
  });
  it.each([[2, 30], [4, 31], [12, 32], [0, 1], [2, undefined]])('rejects impossible preference writes %s/%s without writing', async (birthMonth, birthDay) => {
    await expect(caller().setBirthdayPreference({ isOptedIn: true, birthMonth, birthDay })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(writes).toEqual([]);
  });
  it('accepts Feb 29 and stores only the native account month/day, and clears them on opt-out', async () => {
    await caller().setBirthdayPreference({ isOptedIn: true, birthMonth: 2, birthDay: 29 });
    expect(writes[0].values).toMatchObject({ birthMonth: 2, birthDay: 29, isOptedIn: true });
    await caller().setBirthdayPreference({ isOptedIn: false });
    expect(writes[1].values).toEqual({ birthMonth: null, birthDay: null, isOptedIn: false });
  });
  it('queries one feature feed without a hidden recap and retains seven-day bounds only for ordinary notices', async () => {
    await caller().getDashboardMessage();
    const queries = reads.filter(item => item.table === 'dashboard_announcements');
    expect(queries).toHaveLength(1);
    const weekStart = new Date(NOW.getTime() - 7 * 86_400_000).getTime();
    for (const query of queries) expect(query.params.some(value => typeof value === 'string' && new Date(value).getTime() === weekStart)).toBe(true);
    expect(queries[0].sql).toContain('is_automated');
  });
  it('defaults ordinary manual announcements to seven days and clamps overly long explicit expiry', async () => {
    await caller().save({ title: 'Ordinary notice', message: 'Approved team information', kind: 'message' });
    expect(writes[0].values.endsAt.getTime() - writes[0].values.startsAt.getTime()).toBe(7 * 86_400_000);
    await caller().save({ title: 'Ordinary notice', message: 'Approved team information', kind: 'message', startsAt: NOW, endsAt: new Date(NOW.getTime() + 30 * 86_400_000) });
    expect(writes[1].values.endsAt.getTime() - writes[1].values.startsAt.getTime()).toBe(7 * 86_400_000);
  });
  it('does not republish an edited ordinary notice or extend its original expiry', async () => {
    const startsAt = new Date('2026-11-29T17:00:00Z'); const endsAt = new Date('2026-12-03T17:00:00Z');
    announcementRows = [{ id: 6, startsAt, endsAt, createdAt: startsAt }];
    await caller().save({ id: 6, title: 'Edited notice', message: 'Approved team information', kind: 'message', startsAt: NOW, endsAt: new Date('2027-01-01T17:00:00Z') });
    expect(writes[0].values).toMatchObject({ startsAt, endsAt });
  });
  it('applies the exact two-business-day feature boundary to every feed without rewriting legacy rows', async () => {
    // Synthetic Friday/Tuesday boundary is outside the dated release catalogue
    // window, so newly shipped notes cannot obscure the legacy-row TTL assertions.
    const publication = new Date('2027-01-08T16:00:00Z');
    const now = new Date('2027-01-12T16:00:00Z');
    vi.setSystemTime(now);
    const feature = (id: number, changes: any = {}) => ({
      id, kind: 'feature', title: `Feature ${id}`, message: 'Original content', isActive: true,
      isAutomated: false, startsAt: publication, createdAt: new Date('2026-11-01T16:00:00Z'),
      endsAt: new Date('2027-01-10T16:00:00Z'), updatedAt: now,
      actionHref: '/training?tab=one#start', actionLabel: ' Training ', ...changes,
    });
    announcementRows = [
      feature(1),
      feature(2, { startsAt: new Date(publication.getTime() - 1), endsAt: new Date('2027-02-01T16:00:00Z') }),
      feature(3, { isActive: false }),
      feature(4, { startsAt: new Date(now.getTime() + 60_000) }),
      feature(5, { startsAt: null, createdAt: publication, actionHref: '//unsafe.test' }),
      feature(6, { startsAt: new Date('2026-11-20T16:00:00Z'), importance: 'major' }),
    ];
    const snapshot = JSON.stringify(announcementRows);
    const at = await caller().getDashboardMessage();
    expect(at.activeAnnouncements.map(item => item.id)).toEqual([1, 5]);
    expect(at.weeklyUpdates.map(item => item.id)).toEqual([1, 5]);
    expect(at.teamUpdates.items.map(item => item.id)).toEqual(['announcement:1', 'announcement:5']);
    expect(at.teamUpdates.latest?.publishedAt).toBe(publication.getTime());
    expect(at.announcement).toMatchObject({ id: 1, startsAt: publication, endsAt: new Date('2027-01-10T16:00:00Z'), actionLabel: 'Training' });
    expect(at.activeAnnouncements[1]).toMatchObject({ actionHref: null, actionLabel: null });
    expect(at.teamUpdates).toMatchObject({ retentionPolicy: 'twoBusinessDays', windowBusinessDays: 2 });
    vi.setSystemTime(new Date(now.getTime() + 1));
    const after = await caller().getDashboardMessage();
    expect(after.activeAnnouncements).toEqual([]);
    expect(after.weeklyUpdates).toEqual([]);
    expect(after.teamUpdates.items).toEqual([]);
    expect(after.announcement).toBeNull();
    expect(writes).toEqual([]);
    expect(JSON.stringify(announcementRows)).toBe(snapshot);
  });
  it('uses shared 06:00 encouragement even when an active persisted daily row contains yesterday text', async () => {
    announcementRows = [{ id: 1, kind: 'message', isActive: true, isAutomated: true, title: 'Good morning, team', message: 'Yesterday persisted text', startsAt: NOW, createdAt: NOW, endsAt: null }];
    const before = new Date('2026-12-04T10:59:59.999Z');
    vi.setSystemTime(before);
    const previous = await caller().getDashboardMessage();
    expect(previous.announcement?.message).toBe(dailyEncouragement(before).message);
    expect(previous.fallback.message).toBe(dailyEncouragement(before).message);
    const now = new Date('2026-12-04T11:00:00Z');
    vi.setSystemTime(now);
    const response = await caller().getDashboardMessage();
    expect(response.announcement?.message).toBe(dailyEncouragement(now).message);
    expect(response.fallback.message).toBe(dailyEncouragement(now).message);
    expect(response.fallback.message).not.toBe(previous.fallback.message);
    expect(announcementRows[0].message).toBe('Yesterday persisted text');
    expect(writes).toEqual([]);
  });
  it('preserves a missing startsAt and original createdAt publication fallback on feature edit', async () => {
    const createdAt = new Date('2026-12-04T16:00:00Z');
    announcementRows = [{ id: 6, startsAt: null, createdAt, endsAt: new Date('2026-12-06T16:00:00Z') }];
    await caller().save({ id: 6, title: 'Edited feature', message: 'Updated wording, not republished', kind: 'feature', startsAt: NOW });
    expect(writes[0].values).toMatchObject({ startsAt: null, endsAt: new Date('2026-12-08T16:00:00Z') });
    expect(writes[0].values).not.toHaveProperty('createdAt');
  });
  it('rejects unsafe publication URLs and unauthorized admin operations before storage', async () => {
    for (const actionHref of ['//unsafe.test', 'javascript:alert(1)', '/%5cunsafe.test']) {
      await expect(caller().save({ title: 'Unsafe link', message: 'Never published', kind: 'feature', actionHref })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
    const user = caller({ ...admin, role: 'user' });
    await expect(user.save({ title: 'Not authorized', message: 'Never published', kind: 'feature' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(caller(admin, { 'x-impersonate-handler-id': 7 }).archive({ id: 6 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(reads.filter(item => item.table !== 'avowprint_workspace_members')).toEqual([]); expect(writes).toEqual([]);
  });
  it('retains authentication for calendar information', async () => {
    await expect(caller(null).getDashboardMessage()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
});


describe('current MVP owner cutoff is read-only and source-bounded', () => {
  it('filters only the known current batch at the exact cutoff and preserves historical storage', async () => {
    const award = { id: 8700005, category: 'mvp', kind: 'message', title: 'Current MVP', message: 'First Party: Fictional Winner.', isActive: true, isAutomated: false, startsAt: new Date('2026-12-02T22:37:21Z'), createdAt: new Date('2026-12-02T22:37:21Z'), endsAt: new Date('2026-12-09T22:37:21Z'), updatedAt: NOW };
    announcementRows = [award, { ...award, id: 8700006, title: 'Another recognition' }];
    const original = JSON.stringify(announcementRows);
    vi.setSystemTime(new Date('2026-12-08T19:59:59.999Z'));
    expect((await caller().getDashboardMessage()).activeAnnouncements.map(a => a.id)).toEqual([8700005, 8700006]);
    for (const at of ['2026-12-08T20:00:00Z', '2026-12-08T20:00:00.001Z']) {
      vi.setSystemTime(new Date(at));
      const response = await caller().getDashboardMessage();
      expect(response.activeAnnouncements.map(a => a.id)).toEqual([8700006]);
      expect(response.announcement?.id).toBe(8700006);
    }
    expect(JSON.stringify(announcementRows)).toBe(original); expect(writes).toEqual([]);
  });
});

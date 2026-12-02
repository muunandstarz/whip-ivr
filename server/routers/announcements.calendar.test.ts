import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getTableName } from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import type { TrpcContext } from '../_core/context';
import type { User } from '../../drizzle/schema';
const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock('../db.js', () => ({ getDb: mocks.getDb }));
import { announcementsRouter } from './announcements';
const NOW = new Date('2026-12-02T17:00:00Z');
const admin: User = { id: 41, openId: 'fixture', name: 'Shared Display Name', email: 'admin@example.test', role: 'admin', handlerProfileId: null, loginMethod: 'clerk', onboardingSeenAt: null, createdAt: NOW, updatedAt: NOW, lastSignedIn: NOW };
const caller = (user: User | null = admin, headers: Record<string, unknown> = {}) => announcementsRouter.createCaller({ user, req: { headers }, res: {} } as TrpcContext);
const dialect = new MySqlDialect();
let handlerRows: any[];
let linkedRows: any[];
let preferences: any[];
let writes: any[];
let reads: { table: string; params: unknown[]; sql: string }[];
function database() {
  return {
    select: vi.fn(() => ({ from: (table: any) => {
      const name = getTableName(table);
      let params: unknown[] = [];
      const data = () => name === 'handlers' ? handlerRows : name === 'users' ? linkedRows : name === 'user_birthday_preferences' ? preferences.filter(item => item.userId === params[0]) : [];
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
    expect(response.newHireWelcomes.map(item => item.name)).toEqual(['Tanasia Brown', 'Monique Scott']);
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
    expect(mocks.getDb).not.toHaveBeenCalled(); expect(writes).toEqual([]);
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
  it('queries only a seven-day manual recap and bounds old non-automated notices', async () => {
    await caller().getDashboardMessage();
    const queries = reads.filter(item => item.table === 'dashboard_announcements');
    expect(queries).toHaveLength(2);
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
    await caller().save({ id: 6, title: 'Edited notice', message: 'Approved team information', kind: 'message', startsAt, endsAt });
    expect(writes[0].values).toMatchObject({ startsAt, endsAt });
  });
  it('retains authentication for calendar information', async () => {
    await expect(caller(null).getDashboardMessage()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
});

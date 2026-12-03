import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTableName } from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import type { TrpcContext } from '../_core/context';
import type { DashboardAnnouncement, User } from '../../drizzle/schema';
const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock('../db.js', () => ({ getDb: mocks.getDb }));
import { announcementsRouter } from './announcements';
import { companyBusinessDaysAfter } from '../../shared/companyBusinessTime';
const now = new Date('2026-12-08T18:00:00Z');
const entry = (id: number, changes: Partial<DashboardAnnouncement> = {}): DashboardAnnouncement => ({
  id, title: `Fixture update ${id}`, message: 'Actual mocked manual content', kind: 'feature', category: 'whats_new', actionHref: '/training', actionLabel: 'Open training', isActive: true, isAutomated: false, automatedForDate: null, startsAt: new Date('2026-12-01T18:00:00Z'), endsAt: new Date('2026-12-03T18:00:00Z'), createdAt: new Date('2026-12-01T18:00:00Z'), updatedAt: new Date('2026-12-01T18:00:00Z'), createdByUserId: 41, ...changes,
});
const admin = (role: User['role'] = 'admin'): User => ({ id: 41, openId: 'FIXTURE_ACCOUNT', role, name: 'Fixture Admin', email: 'fixture@example.test', loginMethod: 'clerk', handlerProfileId: null, createdAt: now, updatedAt: now, lastSignedIn: now, onboardingSeenAt: null });
const caller = (user: User | null = admin(), headers: Record<string, unknown> = {}) => announcementsRouter.createCaller({ user, req: { headers }, res: {} } as TrpcContext);
let entries: DashboardAnnouncement[];
let writes: { table: string; values: Record<string, unknown>; id?: number }[];
const dialect = new MySqlDialect();
function database() {
  return {
    select: vi.fn(() => ({ from: (table: any) => ({
      orderBy: async () => entries,
      where: (expression: any) => ({ limit: async () => entries.filter(item => item.id === dialect.sqlToQuery(expression).params[0]) }),
    }) })),
    update: vi.fn((table: any) => ({ set: (values: Record<string, unknown>) => ({ where: async (expression: any) => {
      const compiled = dialect.sqlToQuery(expression);
      const id = compiled.params[0] as number;
      writes.push({ table: getTableName(table), values, id });
      Object.assign(entries.find(a => a.id === id)!, values);
    } }) })),
    insert: vi.fn((table: any) => ({ values: async (values: Record<string, unknown>) => {
      writes.push({ table: getTableName(table), values }); return [{ insertId: 99 }];
    } })),
  };
}
beforeEach(() => {
  vi.clearAllMocks(); entries = [entry(1), entry(2, { isActive: false }), entry(3, { startsAt: new Date('2026-12-07T18:00:00Z'), endsAt: new Date('2026-12-09T18:00:00Z') })];
  writes = []; mocks.getDb.mockResolvedValue(database());
});
describe('Claims Desk native-admin announcements actual router, mocked storage', () => {
  it('existing protected native-admin list retains expired rows for management only, without writes', async () => {
    const result = await caller().list();
    expect(result.map(a => a.id)).toEqual([1, 2, 3]); expect(result[0].endsAt! < now).toBe(true);
    expect(result[0]).toMatchObject({ isActive: true, isAutomated: false }); expect(writes).toEqual([]);
  });
  it.each(['list', 'save', 'archive'] as const)('retains server Handler View prohibition for %s before touching storage', async endpoint => {
    const client = caller({ ...admin(), handlerProfileId: 7 }, { 'x-impersonate-handler-id': '7' });
    await expect((client[endpoint] as Function)(endpoint === 'save' ? { title: 'Entered content', message: 'Entered message', kind: 'feature' } : endpoint === 'archive' ? { id: 1 } : undefined)).rejects.toMatchObject({ code: 'FORBIDDEN', message: 'Exit Handler View to manage team announcements.' });
    expect(mocks.getDb).not.toHaveBeenCalled(); expect(writes).toEqual([]);
  });
  it.each(['list', 'save', 'archive'] as const)('ordinary users and unauthenticated callers cannot use native-admin %s', async endpoint => {
    for (const user of [admin('user'), null]) {
      await expect((caller(user)[endpoint] as Function)(endpoint === 'save' ? { title: 'Entered content', message: 'Entered message', kind: 'feature' } : endpoint === 'archive' ? { id: 1 } : undefined)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(mocks.getDb).not.toHaveBeenCalled(); expect(writes).toEqual([]);
  });
  it('native edit preserves original publication rather than republishing an expired feature', async () => {
    const original = entries[0];
    const result = await caller().save({ id: 1, title: 'Edited native content', message: 'Edited native message', kind: 'feature', category: 'whats_new', startsAt: now, endsAt: new Date('2027-01-01T17:00:00Z'), actionHref: '/training', actionLabel: 'Open Training' });
    expect(result).toEqual({ id: 1, endsAt: new Date('2026-12-03T18:00:00Z') });
    expect(writes).toHaveLength(1); expect(writes[0]).toMatchObject({ id: 1, table: 'dashboard_announcements', values: { startsAt: new Date('2026-12-01T18:00:00Z'), endsAt: new Date('2026-12-03T18:00:00Z'), isActive: true, isAutomated: false } });
  });
  it('archive updates isActive only, retaining data and native edit identity', async () => {
    expect(await caller().archive({ id: 1 })).toEqual({ ok: true });
    expect(writes).toEqual([{ table: 'dashboard_announcements', values: { isActive: false }, id: 1 }]);
    expect(entries[0].title).toBe('Fixture update 1'); expect(entries[0].isActive).toBe(false);
  });
  it('creates native user-entered feature content with a real two-business-day window', async () => {
    const result = await caller().save({ title: 'Actual entered content', message: 'Actual entered message', kind: 'feature', category: 'whats_new', actionHref: '/intake' });
    expect(result.id).toBe(99); expect(writes).toHaveLength(1);
    const values = writes[0].values;
    expect(values).toMatchObject({ title: 'Actual entered content', message: 'Actual entered message', createdByUserId: 41, isAutomated: false });
    expect(values.endsAt).toEqual(companyBusinessDaysAfter(values.startsAt as Date, 2));
  });
});

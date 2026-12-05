import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  pending: [] as any[], updates: [] as any[], removals: 0,
  failUpdate: false,
}));
vi.mock('drizzle-orm/mysql2', () => ({ drizzle: () => ({
  select: () => ({ from: () => ({ where: () => ({ limit: async () => m.pending }) }) }),
  update: () => ({ set: (values: any) => ({ where: async () => {
    if (m.failUpdate) throw new Error('mock update failed');
    m.updates.push(values);
  } }) }),
  delete: () => ({ where: async () => { m.removals++; } }),
}) }));
import { applyPreAuthorization } from './db';

beforeEach(() => { m.pending = []; m.updates = []; m.removals = 0; m.failUpdate = false; });
describe('named pending access applied on actual sign-in flow (offline DB fixture)', () => {
  it('applies the requested name, role and exact handler link, then consumes pending access', async () => {
    m.pending = [{ id: 40, name: '  Example Handler  ', role: 'user', handlerProfileId: 72 }];
    await applyPreAuthorization(10, ' EXAMPLE@EXAMPLE.COM ');
    expect(m.updates).toEqual([{ name: 'Example Handler', role: 'user', handlerProfileId: 72 }]);
    expect(m.removals).toBe(1);
  });
  it.each([null, undefined, '', '  '])('keeps the SSO name when legacy pending name is %s', async name => {
    m.pending = [{ id: 41, name, role: 'user', handlerProfileId: null }];
    await applyPreAuthorization(11, 'example@example.com');
    expect(m.updates).toEqual([{ role: 'user' }]);
    expect(m.removals).toBe(1);
  });
  it('does not consume pending access when the account update fails', async () => {
    m.pending = [{ id: 42, name: 'Example Handler', role: 'user', handlerProfileId: 72 }];
    m.failUpdate = true;
    await expect(applyPreAuthorization(12, 'example@example.com')).rejects.toThrow('mock update failed');
    expect(m.removals).toBe(0);
  });
  it('does not update accounts without a matching pending record', async () => {
    await applyPreAuthorization(13, 'example@example.com');
    expect(m.updates).toEqual([]); expect(m.removals).toBe(0);
  });
  it('does nothing for a missing email', async () => {
    await applyPreAuthorization(14, null);
    expect(m.updates).toEqual([]); expect(m.removals).toBe(0);
  });
});

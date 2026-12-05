import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGENT_EXTENSIONS, isClaimsTeamCall } from './aircall';
import { getHandlerByAircallUserId, refreshClaimsTeamNumbers } from './aircallSync';

afterEach(() => vi.unstubAllGlobals());
describe('new handler call attribution metadata (offline API fixture)', () => {
  it.each([
    [2149108, '043'],
    [2149109, '053'],
  ] as const)('recognizes verified agent %s on a direct call without configuring a phone route', (id, extension) => {
    expect(AGENT_EXTENSIONS[id]).toBe(extension);
    expect(isClaimsTeamCall({ number: { id: 999991 }, user: { id } })).toBe(true);
    expect(isClaimsTeamCall({ number: { id: 999991 }, user: { id: 999992 } })).toBe(false);
  });
  it('maps the two exact work emails to actual created profile IDs and retains existing identities', async () => {
    const get = vi.fn(async (_url: string, _options?: unknown) => ({ ok: true, json: async () => ({ users: [
      { id: 2149108, email: 'monique.scott@drivewhip.com', name: 'Monique Scott', numbers: [] },
      { id: 2149109, email: 'tanasia.hall@drivewhip.com', name: 'Tanasia Hall', numbers: [] },
      { id: 1940186, email: 'tim.chan@drivewhip.com', name: 'Tim Chan', numbers: [] },
      { id: 999992, email: 'other@example.test', name: 'Unrelated account', numbers: [{ id: 999991 }] },
    ] }) }));
    vi.stubGlobal('fetch', get);
    await refreshClaimsTeamNumbers();
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0]?.[0]).toBe('https://api.aircall.io/v1/users?per_page=50&page=1');
    expect(getHandlerByAircallUserId(2149108)).toEqual({ id: 5490001, name: 'Monique Scott' });
    expect(getHandlerByAircallUserId(2149109)).toEqual({ id: 5490002, name: 'Tanasia Hall' });
    expect(getHandlerByAircallUserId(1940186)).toEqual({ id: 90001, name: 'Tim Chan' });
    expect(getHandlerByAircallUserId(999992)).toBeNull();
    expect(getHandlerByAircallUserId(null)).toBeNull();
  });
});

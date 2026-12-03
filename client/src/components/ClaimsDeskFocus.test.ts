// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dailyEncouragement } from '@shared/dailyEncouragement';
import type { ClaimsDeskScope } from '@shared/claimsDeskMetrics';
const mocks = vi.hoisted(() => ({ user: { id: 41, role: 'admin', handlerProfileId: null } as any, preview: null as any, data: undefined as any, error: null as any, query: vi.fn(), refetch: vi.fn(), select: vi.fn() }));
vi.mock('@/_core/hooks/useAuth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('@/contexts/ImpersonationContext', () => ({ useImpersonation: () => ({ isImpersonating: !!mocks.preview, impersonating: mocks.preview }) }));
vi.mock('@/lib/trpc', () => ({ trpc: { claimsDesk: { focus: { useQuery: mocks.query } } } }));
import ClaimsDeskFocus, { focusScopeMatches } from './ClaimsDeskFocus';
const all: ClaimsDeskScope = { kind: 'all', handlerId: null, handlerName: null, sourceHandlerIds: [] };
const own: ClaimsDeskScope = { kind: 'handler', handlerId: 7, handlerName: 'Fictional Handler', sourceHandlerIds: [7] };
let root: Root; let container: HTMLDivElement;
async function render() { await act(async () => root.render(React.createElement(ClaimsDeskFocus, { onSelect: mocks.select }))); }
const actions = () => Array.from(container.querySelectorAll<HTMLButtonElement>('[data-focus-selection]'));
const quote = () => container.querySelector('blockquote')!;
beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-04T10:59:00Z'));
  vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.user = { id: 41, role: 'admin', handlerProfileId: null }; mocks.preview = null; mocks.error = null;
  mocks.data = { now: new Date(), scope: all, overdue: 12, dueSoon: 3, outsideHoursMissed: 2, dueSoonBusinessMinutes: 60, outsideHoursWindowHours: 24 };
  mocks.query.mockImplementation(() => ({ data: mocks.data, error: mocks.error, refetch: mocks.refetch }));
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
describe('current priorities and daily encouragement', () => {
  it('shows team priorities for native admin and passes the exact selection for each count', async () => {
    await render(); expect(container.textContent).toContain('Claims team priorities');
    expect(actions().map(button => button.querySelector('strong')?.textContent)).toEqual(['12', '3', '2']);
    for (const button of actions()) { await act(async () => button.click()); expect(mocks.select).toHaveBeenLastCalledWith(button.dataset.focusSelection); expect(button.getAttribute('aria-controls')).toBe('metric-records'); }
    expect(quote().textContent).toBe(dailyEncouragement(new Date()).message);
    expect(container.querySelector('details')?.open).toBe(false);
    expect(container.querySelector('details')?.textContent).toContain('unknown return state');
  });
  it('queries only the actual preview identity, hides stale team data, and refreshes on return without reload', async () => {
    await render(); mocks.preview = { id: 7, name: 'Fictional Handler' }; await render();
    expect(actions()).toHaveLength(0); expect(quote()).not.toBeNull(); expect(mocks.query.mock.calls.at(-1)![0]).toEqual({ previewHandlerId: 7 });
    mocks.data = { ...mocks.data, scope: own, overdue: 4 }; await render();
    expect(container.textContent).toContain('Fictional Handler · personal priorities'); expect(actions()[0].textContent).toContain('4');
    mocks.preview = null; await render(); expect(actions()).toHaveLength(0);
    mocks.data = { ...mocks.data, scope: all, overdue: 12 }; await render(); expect(actions()[0].textContent).toContain('12'); expect(mocks.refetch).toHaveBeenCalledTimes(2);
  });
  it('keeps native handlers scoped to their real profile and never displays other-handler or team counts', async () => {
    mocks.user = { id: 42, role: 'user', handlerProfileId: 7 }; await render(); expect(actions()).toHaveLength(0);
    mocks.data = { ...mocks.data, scope: own }; await render(); expect(actions()).toHaveLength(3); expect(container.textContent).toContain('Your personal priorities');
    mocks.data.scope = { ...own, handlerId: 8, sourceHandlerIds: [8] }; await render(); expect(actions()).toHaveLength(0);
    expect(mocks.query.mock.calls.at(-1)![0]).toEqual({ previewHandlerId: null });
  });
  it('does not treat an unlinked handler as team leadership and retains encouragement', async () => {
    mocks.user = { id: 42, role: 'user', handlerProfileId: null }; await render();
    expect(actions()).toHaveLength(0); expect(container.textContent).toContain('profile needs to be linked'); expect(container.textContent).toContain('No counts have been assumed'); expect(quote().textContent).not.toBe('');
  });
  it('shows loading and real errors without stale counts while always including encouragement', async () => {
    mocks.data = undefined; await render(); expect(container.textContent).toContain('Loading current priorities'); expect(quote().textContent).toBeTruthy();
    mocks.data = { scope: all, overdue: 999, dueSoon: 999, outsideHoursMissed: 999 }; mocks.error = new Error('offline'); await render();
    expect(container.textContent).toContain('Current priorities are unavailable'); expect(container.textContent).not.toContain('999');
    const retry = container.querySelector<HTMLButtonElement>('.cd-focus-state button')!; await act(async () => retry.click()); expect(mocks.refetch).toHaveBeenCalledOnce();
  });
  it('handles real zero counts without fabricated urgent tasks and retains the quote', async () => {
    mocks.data = { ...mocks.data, overdue: 0, dueSoon: 0, outsideHoursMissed: 0 }; await render();
    expect(actions().every(button => button.disabled)).toBe(true); expect(actions().map(button => button.querySelector('strong')?.textContent)).toEqual(['0', '0', '0']); expect(quote().textContent).toBeTruthy();
  });
  it('changes encouragement at exactly 6 a.m. Eastern and remains stable until the next change', async () => {
    await render(); const previous = quote().textContent; const previousKey = quote().getAttribute('data-encouragement-date');
    await act(async () => vi.advanceTimersByTime(59999)); expect(quote().textContent).toBe(previous);
    await act(async () => vi.advanceTimersByTime(1)); expect(quote().textContent).toBe(dailyEncouragement(new Date('2026-12-04T11:00:00Z')).message); expect(quote().getAttribute('data-encouragement-date')).not.toBe(previousKey); expect(quote().textContent).not.toBe(previous);
    const updated = quote().textContent; await act(async () => vi.advanceTimersByTime(3600000)); expect(quote().textContent).toBe(updated);
  });
  it('catches up after a sleeping tab regains focus and cleans up its timeout/listeners', async () => {
    await render(); vi.setSystemTime(new Date('2026-12-06T13:00:00Z'));
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(quote().textContent).toBe(dailyEncouragement(new Date()).message);
    expect(vi.getTimerCount()).toBe(1); await act(async () => root.render(null)); expect(vi.getTimerCount()).toBe(0);
  });
  it('disables protected queries after sign-out and suppresses cached priority data', async () => {
    await render(); mocks.user = null; await render(); expect(actions()).toHaveLength(0); expect(mocks.query.mock.calls.at(-1)![1].enabled).toBe(false);
  });
  it('fails closed for missing, unsigned, unlinked, wrong-handler and wrongly widened scope', () => {
    expect(focusScopeMatches(undefined, 7, false, true)).toBe(false); expect(focusScopeMatches(all, 7, false, true)).toBe(false); expect(focusScopeMatches(own, 7, false, false)).toBe(false); expect(focusScopeMatches(own, null, false, true)).toBe(false); expect(focusScopeMatches(own, 8, false, true)).toBe(false); expect(focusScopeMatches(own, 7, true, true)).toBe(false); expect(focusScopeMatches(own, 7, false, true)).toBe(true);
  });
});

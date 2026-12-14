// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NewYearBurst from './NewYearBurst';

type Props = React.ComponentProps<typeof NewYearBurst>;
const native: Props = { viewerId: 41927, verified: true, preview: false };
let root: Root;
let host: HTMLDivElement;
let media: MediaQueryList;
let digest: ReturnType<typeof vi.fn>;
let listeners: Set<() => void>;
const acknowledgementKeys = () => Object.keys(localStorage).filter(key => key.startsWith('whip:celebration:2027:'));
const greeting = () => host.querySelector('[aria-label="New Year greeting"]');
async function render(props: Props = native, strict = false) {
  await act(async () => {
    const element = <NewYearBurst {...props} />;
    root.render(strict ? <React.StrictMode>{element}</React.StrictMode> : element);
    await Promise.resolve();
  });
}
async function reload() {
  await act(async () => root.unmount());
  root = createRoot(host);
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date('2027-01-01T15:00:00Z'));
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  document.cookie = 'whip_handler_preview=; Path=/; Max-Age=0';
  delete (window as any).__whipActiveImpersonation;
  listeners = new Set();
  media = {
    matches: false, media: '(prefers-reduced-motion: reduce)',
    addEventListener: vi.fn((_type: string, listener: () => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_type: string, listener: () => void) => listeners.delete(listener)),
  } as unknown as MediaQueryList;
  vi.stubGlobal('matchMedia', vi.fn(() => media));
  digest = vi.fn(async (_algorithm: string, input: ArrayBuffer) => Uint8Array.from(createHash('sha256').update(new Uint8Array(input)).digest()).buffer);
  vi.stubGlobal('crypto', { getRandomValues: webcrypto.getRandomValues.bind(webcrypto), subtle: { digest } });
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.cookie = 'whip_handler_preview=; Path=/; Max-Age=0';
  delete (window as any).__whipActiveImpersonation;
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
});

describe('first native Claims Home New Year visit', () => {
  it('renders the exact short greeting, radial confetti and stars without interactive elements or focus stealing', async () => {
    const control = document.createElement('button'); document.body.appendChild(control); control.focus();
    try {
      await render();
      expect(greeting()?.textContent).toContain('Happy New Year 2027!');
      expect(host.querySelectorAll('.nyb__burst')).toHaveLength(2);
      expect(host.querySelectorAll('.nyb__piece')).toHaveLength(36);
      expect(host.querySelectorAll('.nyb__star')).toHaveLength(12);
      expect(host.querySelectorAll('button, a, input, audio, video, iframe, [tabindex], [role="dialog"]')).toHaveLength(0);
      expect(document.activeElement).toBe(control);
      expect(acknowledgementKeys()).toHaveLength(1);
    } finally { control.remove(); }
  });
  it('acknowledges once immediately, survives remount/reload, and does not restart on same-account rerenders', async () => {
    await render();
    const seed = localStorage.getItem('whip:celebration:browser');
    const [key] = acknowledgementKeys();
    expect(localStorage.getItem(key)).toBe('1');
    await act(async () => vi.advanceTimersByTime(3000));
    await render();
    await act(async () => vi.advanceTimersByTime(1199));
    expect(greeting()).not.toBeNull();
    await act(async () => vi.advanceTimersByTime(1));
    expect(greeting()).toBeNull();
    await reload(); await render();
    expect(greeting()).toBeNull();
    expect(localStorage.getItem('whip:celebration:browser')).toBe(seed);
    expect(acknowledgementKeys()).toEqual([key]);
  });
  it('scopes acknowledgement to the authenticated account, not a handler filter or other account', async () => {
    await render();
    const first = acknowledgementKeys()[0];
    await render({ ...native, viewerId: 52736 });
    expect(greeting()).not.toBeNull();
    expect(acknowledgementKeys()).toHaveLength(2);
    expect(acknowledgementKeys().filter(key => key !== first)).toHaveLength(1);
    await render();
    expect(greeting()).toBeNull();
  });
  it('uses browser-local opaque acknowledgement only, with no account ID, name, email or private inputs', async () => {
    await render();
    const first = acknowledgementKeys()[0];
    const stored = JSON.stringify(Object.entries(localStorage));
    expect(stored).not.toMatch(/41927|52736|Woodard|Specialist|email|@|preview|handler/i);
    expect(localStorage.getItem('whip:celebration:browser')).toMatch(/^[a-f0-9]{32}$/);
    expect(first).toMatch(/^whip:celebration:2027:[a-f0-9]{64}$/);
    await reload(); localStorage.clear(); await render();
    expect(greeting()).not.toBeNull();
    expect(acknowledgementKeys()[0]).not.toBe(first);
  });
  it('survives React Strict Mode effect cleanup without losing the first greeting', async () => {
    await render(native, true);
    expect(greeting()).not.toBeNull();
    expect(acknowledgementKeys()).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);
  });
  it.each([
    ['2026-12-31T23:59:59Z', false],
    ['2027-01-01T04:59:59.999Z', false],
    ['2027-01-01T05:00:00Z', true],
    ['2027-01-02T04:59:59.999Z', true],
    ['2027-01-02T05:00:00Z', false],
    ['2026-01-01T15:00:00Z', false],
    ['2028-01-01T15:00:00Z', false],
    ['2027-01-04T15:00:00Z', false],
  ])('uses only Jan 1 2027 Eastern at %s', async (instant, visible) => {
    vi.setSystemTime(new Date(instant)); await render();
    expect(!!greeting()).toBe(visible);
    expect(acknowledgementKeys()).toHaveLength(visible ? 1 : 0);
    if (!visible) { expect(localStorage.length).toBe(0); expect(digest).not.toHaveBeenCalled(); }
  });
  it.each([
    { viewerId: null, verified: true, preview: false },
    { viewerId: 0, verified: true, preview: false },
    { viewerId: -1, verified: true, preview: false },
    { viewerId: 1.5, verified: true, preview: false },
    { ...native, verified: false },
    { ...native, preview: true },
  ])('does not consume a loading, unverified, signed-out or View As visit (%j)', async props => {
    await render(props);
    expect(greeting()).toBeNull(); expect(localStorage.length).toBe(0);
    await render();
    expect(greeting()).not.toBeNull(); expect(acknowledgementKeys()).toHaveLength(1);
  });
  it.each(['marker', 'cookie'])('suppresses native iframe/header preview marker %s without consuming', async kind => {
    if (kind === 'marker') (window as any).__whipActiveImpersonation = '7';
    else document.cookie = 'whip_handler_preview=1; Path=/';
    await render(); expect(greeting()).toBeNull(); expect(localStorage.length).toBe(0);
    delete (window as any).__whipActiveImpersonation;
    document.cookie = 'whip_handler_preview=; Path=/; Max-Age=0';
    await render({ ...native, verified: false }); await render();
    expect(greeting()).not.toBeNull();
  });
  it('hides immediately and clears timers/listeners when the active account becomes preview or loading', async () => {
    await render(); expect(greeting()).not.toBeNull();
    await render({ ...native, preview: true });
    expect(greeting()).toBeNull(); expect(vi.getTimerCount()).toBe(0); expect(listeners.size).toBe(0);
    await render({ ...native, verified: false });
    expect(greeting()).toBeNull(); expect(acknowledgementKeys()).toHaveLength(1);
  });
  it.each(['read', 'write', 'silent-write'])('fails closed if browser storage is blocked (%s)', async mode => {
    const store = localStorage;
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => { if (mode === 'read') throw new Error('blocked'); return store.getItem(key); },
      setItem: (key: string, value: string) => { if (mode === 'write') throw new Error('blocked'); if (mode !== 'silent-write') store.setItem(key, value); },
    });
    await render(); expect(greeting()).toBeNull(); expect(vi.getTimerCount()).toBe(0);
    await reload(); await render(); expect(greeting()).toBeNull();
    expect(Object.keys(store).filter(key => key.startsWith('whip:celebration:2027:'))).toHaveLength(0);
  });
  it('fails closed when Web Crypto is unavailable without affecting Home', async () => {
    vi.stubGlobal('crypto', undefined);
    await render(); expect(greeting()).toBeNull(); expect(vi.getTimerCount()).toBe(0);
  });
  it('shows a static celebration for reduced motion and ends it within 4.2 seconds', async () => {
    (media as any).matches = true;
    await render();
    expect(host.querySelector('.nyb--static')).not.toBeNull();
    expect(host.querySelectorAll('.nyb__piece, .nyb__burst')).toHaveLength(0);
    expect(greeting()?.textContent).toContain('Happy New Year 2027!');
    await act(async () => vi.advanceTimersByTime(4200));
    expect(greeting()).toBeNull();
    expect(listeners.size).toBe(0);
  });
  it('caps the greeting at Eastern midnight rather than spilling into Jan 2', async () => {
    vi.setSystemTime(new Date('2027-01-02T04:59:59.000Z'));
    await render(); expect(greeting()).not.toBeNull();
    await act(async () => vi.advanceTimersByTime(999)); expect(greeting()).not.toBeNull();
    await act(async () => vi.advanceTimersByTime(1)); expect(greeting()).toBeNull();
    expect(listeners.size).toBe(0); expect(vi.getTimerCount()).toBe(0);
  });
  it('stops bursts if the viewer enables reduced motion during the greeting', async () => {
    await render(); (media as any).matches = true;
    await act(async () => listeners.forEach(listener => listener()));
    expect(host.querySelector('.nyb--static')).not.toBeNull();
    expect(host.querySelectorAll('.nyb__piece')).toHaveLength(0);
  });
  it('clears timers and media listeners on unmount with no delayed update', async () => {
    await render(); expect(vi.getTimerCount()).toBe(1); expect(listeners.size).toBe(1);
    await reload();
    expect(vi.getTimerCount()).toBe(0); expect(listeners.size).toBe(0);
    expect(media.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    await act(async () => vi.advanceTimersByTime(5000)); expect(greeting()).toBeNull();
  });
  it.each(['unmount', 'preview', 'midnight', 'account'])('does not consume a stale async hashing result after %s', async change => {
    let resolve!: (value: ArrayBuffer) => void;
    digest.mockReturnValueOnce(new Promise<ArrayBuffer>(done => { resolve = done; }));
    await render(); expect(greeting()).toBeNull(); expect(acknowledgementKeys()).toHaveLength(0);
    if (change === 'unmount') await reload();
    if (change === 'preview') await render({ ...native, preview: true });
    if (change === 'midnight') vi.setSystemTime(new Date('2027-01-02T05:00:00Z'));
    if (change === 'account') await render({ ...native, viewerId: 52736 });
    const before = acknowledgementKeys();
    await act(async () => resolve(new Uint8Array(32).buffer));
    expect(acknowledgementKeys()).toEqual(before);
    if (change !== 'account') expect(greeting()).toBeNull();
  });
  it('mounts only the actual Claims Home and keeps the component plus styles under 8 KB with no new API/dependency', () => {
    const app = readFileSync('client/src/App.tsx', 'utf8');
    const home = readFileSync('client/src/pages/ClaimsDeskHome.tsx', 'utf8');
    const source = readFileSync('client/src/components/NewYearBurst.tsx', 'utf8');
    const css = readFileSync('client/src/components/NewYearBurst.css', 'utf8');
    expect(app).toContain('<Route path="/" component={ClaimsDeskHome} />');
    expect(home).toContain('import NewYearBurst from'); expect(home).toContain('<NewYearBurst viewerId={user?.id ?? null}');
    expect(home).toContain('isAuthenticated === true && authLoading === false && !authError');
    expect(home).toContain('preview={isImpersonating || impersonating !== null}');
    expect(Buffer.byteLength(source + css)).toBeLessThan(8192);
    expect(source).not.toMatch(/fetch\(|axios|trpc|framer-motion|Audio|\.focus\(|location\.|setInterval/);
    expect(css).toContain('pointer-events: none'); expect(css).toContain('overflow: hidden');
    expect(css).toContain('max-width: calc(100% - 2rem)'); expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('animation: none'); expect(css).not.toMatch(/infinite|100vw|(?:^|\n)(?:body|:root|\.dark)\s*\{/);
  });
});

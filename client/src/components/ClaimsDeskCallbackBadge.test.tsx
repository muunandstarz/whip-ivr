// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('wouter', () => ({ Link: ({ children, ...props }: any) => React.createElement('a', props, children) }));
import ClaimsDeskCallbackBadge from './ClaimsDeskCallbackBadge';
vi.stubGlobal('React', React);
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
function badge(props: React.ComponentProps<typeof ClaimsDeskCallbackBadge>) { const node = document.createElement('div'); node.innerHTML = renderToStaticMarkup(<ClaimsDeskCallbackBadge {...props} />); return node.querySelector('a')!; }
describe('persistent callback overdue badge', () => {
  it.each([0, 1, 12, 1200])('links actual count %s to the canonical complete callback queue', count => {
    const link = badge({ count }); expect(link.getAttribute('href')).toBe('/?callbacks=1');
    expect(link.getAttribute('aria-label')).toBe(`${count.toLocaleString()} overdue callbacks`);
    expect(link.textContent).toBe(`Callbacks${count.toLocaleString()} overdue`);
    expect(link.className).toContain('focus-visible:ring-2'); expect(link.getAttribute('title')).toContain('four business hours');
  });
  it.each([undefined, null, -1, NaN, 1.5, Infinity])('does not fabricate a count for %s', count => {
    const link = badge({ count }); expect(link.getAttribute('aria-label')).toBe('Overdue callback count unavailable'); expect(link.textContent).toContain('Unavailable'); expect(link.textContent).not.toContain('0 overdue');
  });
  it('uses a distinct loading state and compact mobile badge without hiding the count label', () => {
    expect(badge({ loading: true }).getAttribute('aria-label')).toBe('Loading overdue callbacks');
    const compact = badge({ compact: true, count: 12 }); expect(compact.textContent).toBe('12 overdue'); expect(compact.getAttribute('aria-label')).toBe('12 overdue callbacks');
  });
  it('performs only normal navigation activation, never logging or dialing', async () => {
    const holder = document.createElement('div'); document.body.append(holder); const root = createRoot(holder); const onNavigate = vi.fn();
    await act(async () => root.render(<ClaimsDeskCallbackBadge count={3} onNavigate={onNavigate} />));
    const link = holder.querySelector('a')!; link.focus(); expect(document.activeElement).toBe(link);
    await act(async () => link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
    expect(onNavigate).toHaveBeenCalledTimes(1); await act(async () => root.unmount()); holder.remove();
  });
});

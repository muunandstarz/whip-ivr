import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Clock3, Moon, Sparkles } from 'lucide-react';
import { useAuth } from '@/_core/hooks/useAuth';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import { trpc } from '@/lib/trpc';
import { dailyEncouragement } from '@shared/dailyEncouragement';
import type { ClaimsDeskScope } from '@shared/claimsDeskMetrics';
import './claimsDeskFocus.css';

export type FocusSelection = 'focus_overdue' | 'focus_due_soon' | 'focus_outside_hours';
export function focusScopeMatches(scope: ClaimsDeskScope | undefined, handlerId: number | null | undefined, nativeAdmin: boolean, signedIn: boolean) {
  if (!signedIn || !scope) return false;
  return nativeAdmin ? scope.kind === 'all' : !!handlerId && scope.kind === 'handler' && scope.sourceHandlerIds.includes(handlerId);
}

/** A date-derived quote needs no background job or database write. The browser
 * re-arms one timeout at the next Eastern 6am, including DST and tab wake-up. */
export function useDailyEncouragement() {
  const [quote, setQuote] = useState(() => dailyEncouragement(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const next = dailyEncouragement(new Date());
      setQuote(previous => previous.key === next.key ? previous : next);
      timer = setTimeout(refresh, Math.max(100, next.changesAt - Date.now()));
    };
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    refresh();
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', refresh);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', visible); window.removeEventListener('focus', refresh); };
  }, []);
  return quote;
}

export default function ClaimsDeskFocus({ onSelect }: { onSelect: (selection: FocusSelection) => void }) {
  const { user } = useAuth();
  const { isImpersonating, impersonating } = useImpersonation();
  const nativeAdmin = user?.role === 'admin' && !isImpersonating;
  const ownHandler = isImpersonating ? impersonating?.id : user?.handlerProfileId;
  const input = useMemo(() => ({ previewHandlerId: isImpersonating ? impersonating?.id ?? null : null }), [isImpersonating, impersonating?.id]);
  const query = trpc.claimsDesk.focus.useQuery(input, { enabled: !!user, retry: false, staleTime: 15000, refetchInterval: 60000, refetchOnWindowFocus: true, refetchOnMount: 'always' });
  const viewerKey = `${user?.id ?? 'signed-out'}:${nativeAdmin ? 'admin' : ownHandler ?? 'unlinked'}:${isImpersonating ? 'preview' : 'native'}`;
  const previousViewer = useRef(viewerKey);
  useEffect(() => {
    if (previousViewer.current === viewerKey) return;
    previousViewer.current = viewerKey;
    if (user) void query.refetch();
  }, [viewerKey]);
  const data = !query.error && focusScopeMatches(query.data?.scope, ownHandler, nativeAdmin, !!user) ? query.data : undefined;
  const quote = useDailyEncouragement();
  const priorities = data ? [
    { selection: 'focus_overdue' as const, count: data.overdue, label: 'Past the callback window', note: 'Return these first', tone: 'urgent', Icon: Clock3 },
    { selection: 'focus_due_soon' as const, count: data.dueSoon, label: 'Due within 1 business hour', note: 'Get ahead of the deadline', tone: 'soon', Icon: Clock3 },
    { selection: 'focus_outside_hours' as const, count: data.outsideHoursMissed, label: 'Outside-hours calls to review', note: 'Missed inbound · past 24 hours', tone: 'review', Icon: Moon },
  ] : [];
  const missingProfile = !!user && !nativeAdmin && !ownHandler;
  return <section className="cd-card cd-today-focus" aria-labelledby="desk-focus-title">
    <header><span className="cd-icon-tile cd-violet"><Sparkles size={18} aria-hidden="true" /></span><div><h2 id="desk-focus-title">Today’s focus</h2><p>{nativeAdmin ? 'Claims team priorities' : isImpersonating ? `${impersonating?.name ?? 'Handler'} · personal priorities` : 'Your personal priorities'} · independent of the filters below</p></div></header>
    {data ? <div className="cd-focus-priorities" aria-label="Current callback priorities">
      {priorities.map(({ selection, count, label, note, tone, Icon }) => <button key={selection} type="button" className={`cd-focus-priority cd-focus-${count > 0 ? tone : 'clear'}`} data-focus-selection={selection} disabled={count === 0} aria-controls="metric-records" aria-label={`${count} ${label.toLowerCase()}`} onClick={() => onSelect(selection)}><span className="cd-focus-count"><Icon size={15} aria-hidden="true" /><strong>{count.toLocaleString()}</strong>{count > 0 && <ArrowUpRight size={14} aria-hidden="true" />}</span><span className="cd-focus-label">{label}</span><small>{note}</small></button>)}
    </div> : <p className="cd-focus-state" role="status">{query.error || missingProfile ? <>Current priorities are unavailable{missingProfile ? ': your handler profile needs to be linked' : ''}. No counts have been assumed. <button type="button" onClick={() => void query.refetch()}>Try again</button></> : 'Loading current priorities…'}</p>}
    <div className="cd-focus-encouragement"><span>A little encouragement</span><blockquote data-encouragement-date={quote.key}>{quote.message}</blockquote><small>Refreshes daily at 6:00 a.m. Eastern.</small></div>
    <details className="cd-focus-definitions"><summary>How these priorities work</summary><p>The callback clock runs Monday–Friday, 9 a.m.–6 p.m. Eastern. Due soon means the final 60 business minutes of the four-hour window; older open callbacks remain included regardless of Home filters.</p><p>Outside-hours review covers retained missed inbound calls in the past 24 elapsed hours, excluding linked calls already returned or closed. Unlinked calls have an unknown return state; this is a review prompt, not proof that you missed an offered call.</p></details>
  </section>;
}

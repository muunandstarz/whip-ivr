import { useEffect, useState, type ReactNode } from 'react';
import { Trophy } from 'lucide-react';
import { teamMvpEffectiveEnd, type TeamMvpAnnouncement, type TeamMvpWinner } from '@shared/teamMvp';
import './claimsDeskMvp.css';

/** One native timeout at the next source boundary; no background job or polling.
 * Focus/visibility rechecks cover sleeping tabs and a changed device clock.
 */
export function useAnnouncementClock(items: readonly TeamMvpAnnouncement[]) {
  const [, tick] = useState(0);
  const now = Date.now();
  const next = Math.min(...items.flatMap(item => [
    new Date(item.startsAt ?? item.createdAt).getTime(),
    item.category === 'mvp' ? teamMvpEffectiveEnd(item) : item.endsAt ? new Date(item.endsAt).getTime() + 1 : NaN,
  ]).filter(value => Number.isFinite(value) && value > now));
  useEffect(() => {
    const refresh = () => tick(value => value + 1);
    const timeout = Number.isFinite(next) ? window.setTimeout(refresh, Math.min(Math.max(1, next - Date.now()), 2_147_483_647)) : undefined;
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [next]);
  return new Date(now);
}

export function TeamMvpList({ winners, actions }: { winners: TeamMvpWinner[]; actions?: ReactNode }) {
  return <div className="cd-mvp-recognition">
    <ul className="cd-mvp-list" aria-label="Weekly team MVPs">
      {winners.map(winner => <li key={`${winner.announcementId}:${winner.team}`} data-mvp-name={winner.name}>
        <span className="cd-mvp-crown" aria-hidden="true">👑</span>
        <div><span className="cd-mvp-team">{winner.team} team</span><strong>{winner.name}</strong></div>
      </li>)}
    </ul>
    {actions && <details className="cd-mvp-management"><summary>Manage recognition</summary>{actions}</details>}
  </div>;
}

export function TeamMvpHeaderBadge({ winner }: { winner: TeamMvpWinner }) {
  return <div className="cd-mvp-header-badge" aria-label="Your weekly MVP recognition">
    <span className="cd-mvp-trophy" aria-hidden="true"><Trophy size={23} strokeWidth={1.8} /><span>👑</span></span>
    <span><strong>Weekly MVP</strong><small>{winner.team} team</small></span>
  </div>;
}

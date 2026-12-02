import type { ReactNode } from 'react';
import { Trophy } from 'lucide-react';
import type { TeamMvpWinner } from '@shared/teamMvp';
import './claimsDeskMvp.css';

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

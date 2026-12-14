import { useEffect, useState, type CSSProperties } from 'react';
import { companyDateAtTime, companyDateKey } from '@shared/companyCalendar';
import './NewYearBurst.css';

const YEAR = 2027;
const DURATION_MS = 4200;
const SEED_KEY = 'whip:celebration:browser';

type Props = { viewerId: number | null; verified: boolean; preview: boolean };
type Celebration = { viewerId: number; reduced: boolean };

function nativeVisit({ viewerId, verified, preview }: Props) {
  return verified && !preview && Number.isSafeInteger(viewerId) && viewerId! > 0
    && companyDateKey(new Date()) === `${YEAR}-01-01`
    && !(window as typeof window & { __whipActiveImpersonation?: string }).__whipActiveImpersonation
    && !document.cookie.split(';').some(cookie => cookie.trim() === 'whip_handler_preview=1');
}

/** Only opaque browser randomness and a salted acknowledgement digest are stored.
 * Storage unavailable: fail closed, rather than repeat on every reload. */
async function acknowledgementKey(viewerId: number) {
  let seed = localStorage.getItem(SEED_KEY);
  if (!seed) {
    seed = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(SEED_KEY, seed);
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${seed}:${YEAR}:${viewerId}`));
  const opaque = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return `whip:celebration:${YEAR}:${opaque}`;
}

export default function NewYearBurst({ viewerId, verified, preview }: Props) {
  const [celebration, setCelebration] = useState<Celebration | null>(null);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let media: MediaQueryList | undefined;
    const reduce = () => {
      if (active && media?.matches) setCelebration(current => current && { ...current, reduced: true });
    };
    setCelebration(null);
    const props = { viewerId, verified, preview };
    if (nativeVisit(props)) {
      void (async () => {
        try {
          const key = await acknowledgementKey(viewerId!);
          // Recheck after asynchronous hashing: unmount, midnight, or View As
          // must never consume this viewer's first native Home visit.
          if (!active || !nativeVisit(props) || localStorage.getItem(key) === '1') return;
          localStorage.setItem(key, '1');
          if (localStorage.getItem(key) !== '1') return;
          media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
          media?.addEventListener('change', reduce);
          setCelebration({ viewerId: viewerId!, reduced: media?.matches ?? true });
          const remainingDay = companyDateAtTime(`${YEAR}-01-02`, 0).getTime() - Date.now();
          timer = setTimeout(() => {
            if (active) setCelebration(null);
            media?.removeEventListener('change', reduce);
            timer = undefined;
          }, Math.min(DURATION_MS, Math.max(0, remainingDay)));
        } catch {
          // Private/blocked storage or unavailable Web Crypto must not affect Home.
        }
      })();
    }
    return () => {
      active = false;
      if (timer !== undefined) clearTimeout(timer);
      media?.removeEventListener('change', reduce);
    };
  }, [viewerId, verified, preview]);

  if (!celebration || celebration.viewerId !== viewerId || !nativeVisit({ viewerId, verified, preview })) return null;
  return <aside className={`nyb ${celebration.reduced ? 'nyb--static' : ''}`} aria-label="New Year greeting">
    {!celebration.reduced && [0, 1].map(burst => <div key={burst} className={`nyb__burst nyb__burst--${burst}`} aria-hidden="true">
      {Array.from({ length: 18 }, (_, index) => {
        const angle = index * Math.PI * 2 / 18;
        const radius = 90 + index % 3 * 32;
        return <i key={index} className={`nyb__piece ${index % 3 === 0 ? 'nyb__star' : ''}`} style={{
          '--x': `${Math.cos(angle) * radius}px`, '--y': `${Math.sin(angle) * radius}px`,
          '--turn': `${index * 37}deg`, '--delay': `${burst * 650}ms`,
          '--color': ['#14b8a6', '#fb806f', '#e9b949'][index % 3],
        } as CSSProperties} />;
      })}
    </div>)}
    <div className="nyb__card"><span className="nyb__spark" aria-hidden="true">✦</span><div><strong>Happy New Year 2027!</strong><p>Here’s to a bright year, team.</p></div><span className="nyb__spark nyb__spark--coral" aria-hidden="true">✦</span></div>
  </aside>;
}

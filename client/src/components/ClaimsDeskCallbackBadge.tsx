import { Link } from 'wouter';
import { Clock3 } from 'lucide-react';

/** A separate callback-SLA count; never replaces the broader intake backlog. */
export default function ClaimsDeskCallbackBadge({ count = null, loading = false, compact = false, onNavigate }: { count?: number | null; loading?: boolean; compact?: boolean; onNavigate?: () => void }) {
  const known = count !== null && Number.isSafeInteger(count) && count >= 0;
  const label = known ? `${count.toLocaleString()} overdue callbacks` : loading ? 'Loading overdue callbacks' : 'Overdue callback count unavailable';
  return <Link href="/?callbacks=1" onClick={onNavigate} aria-label={label} title="Open the full callback queue · four business hours, Monday–Friday, 9 a.m.–6 p.m. Eastern"
    className={compact
      ? `inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${known && count > 0 ? 'border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-200' : 'border-border text-foreground'}`
      : `flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1330] ${known && count > 0 ? 'border-red-300/50 bg-red-950/60 hover:bg-red-900/60' : 'border-white/25 bg-white/5 hover:bg-white/10'}`}>
    <span className="flex items-center gap-2"><Clock3 className="h-4 w-4 shrink-0" aria-hidden="true" />{!compact && 'Callbacks'}</span>
    <span className="min-w-0 tabular-nums">{known ? `${count.toLocaleString()} overdue` : loading ? 'Loading…' : 'Unavailable'}</span>
  </Link>;
}

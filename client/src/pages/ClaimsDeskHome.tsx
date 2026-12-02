import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, BookOpen, CheckCircle2, CircleAlert, FileText, GraduationCap, Inbox, Phone, RefreshCw } from 'lucide-react';
import { BarChart, Bar, CartesianGrid, XAxis, YAxis, ResponsiveContainer, Tooltip, ReferenceLine } from 'recharts';
import { trpc } from '@/lib/trpc';
import { useAuth } from '@/_core/hooks/useAuth';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import { useSoftphone } from '@/contexts/SoftphoneContext';
import WhipLayout from '@/components/WhipLayout';
import ClaimsDeskAnnouncements from '@/components/ClaimsDeskAnnouncements';
import ClaimsDeskRecordsTable, { deskWait } from '@/components/ClaimsDeskRecordsTable';
import { CLAIMS_PULSE_URL, softphoneStatus } from '@shared/claimsDeskNavigation';
import type { ClaimsDeskCard, ClaimsDeskCardKey, ClaimsDeskSnapshotInput } from '@shared/claimsDeskMetrics';
import '../claimsDesk.css';

// The owner supplied the main Pulse URL for both buttons on December 1, 2026.
// Open that exact destination; do not invent section-specific artifact hashes.
export const CLAIMS_QUALITY_URL: string = CLAIMS_PULSE_URL;
export const CLAIMS_REPORTS_URL: string = CLAIMS_PULSE_URL;
const CARD_KEYS: ClaimsDeskCardKey[] = ['answered', 'voicemails', 'overdue', 'no_note'];
const cardTitles = { answered: 'Inbound answered', voicemails: 'Voicemails to return', overdue: 'Callbacks past 4 hr', no_note: 'Calls with no claim note' };
const icons = { answered: Phone, voicemails: Inbox, overdue: CircleAlert, no_note: FileText };
const selectionTitles: Record<string, string> = { ...cardTitles, inbound: 'Inbound calls received', inbound_missed: 'Inbound calls not answered', callbacks: 'Callbacks in the SLA denominator', callbacks_on_time: 'Callbacks returned on time', intake_to_return: 'Intake records to return', voicemail_received: 'Voicemails received', intake_received: 'Intake records received', business_inbound: 'Business-hours inbound calls', business_answered: 'Business-hours answered calls' };
export function deskGreeting(date: Date) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(date));
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}
function Trend({ card }: { card: ClaimsDeskCard }) {
  const max = Math.max(1, ...card.trend.map(p => p.count));
  // A sparkline is context, not a second clickable count inside the card button.
  return <div className="cd-spark" aria-label={card.trendMeaning} title={card.trendMeaning}>{card.trend.map(p => <span key={p.day} title={p.day} style={{ height: p.count ? `${Math.max(7, p.count / max * 100)}%` : '2px' }} />)}</div>;
}
function Change({ card }: { card: ClaimsDeskCard }) {
  const comparison = card.comparison;
  if (!comparison.available) return <p className="cd-change">{comparison.reason || 'Not enough data yet'}</p>;
  // The API cannot select a prior day truncated to today's elapsed time. Do not
  // display non-drillable comparison counts or imply these are period changes.
  return <p className="cd-change">{comparison.change === null ? 'Comparison unavailable' : comparison.change > 0 ? 'Higher today' : comparison.change < 0 ? 'Lower today' : 'Unchanged today'} · {comparison.label}<small>Same weekday, equal elapsed time · daily volume, not selected-period change</small></p>;
}
function PulseLink({ href, children, primary = false }: { href: string | null; children: React.ReactNode; primary?: boolean }) {
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" className={`cd-pulse-link ${primary ? 'cd-pulse-primary' : ''}`}>{children}</a> : <button type="button" className="cd-pulse-link" disabled title="Exact Claims Pulse destination has not been provided">{children}</button>;
}

export default function ClaimsDeskHome() {
  const { user } = useAuth();
  const { impersonating, isImpersonating } = useImpersonation();
  const { sdkReady, sdkError, callState } = useSoftphone();
  const [period, setPeriod] = useState<NonNullable<ClaimsDeskSnapshotInput['period']>>('month');
  const [selection, setSelection] = useState<Pick<ClaimsDeskSnapshotInput, 'selection' | 'day' | 'week' | 'assignment'>>({ selection: 'overdue' });
  const [recordPeriod, setRecordPeriod] = useState<ClaimsDeskSnapshotInput['period']>();
  const [oldestOnly, setOldestOnly] = useState(false);
  const handlerId = isImpersonating ? impersonating?.id : user?.role !== 'admin' ? user?.handlerProfileId ?? undefined : undefined;
  const scopeKey = `${user?.id ?? 'signed-out'}:${user?.role ?? ''}:${isImpersonating ? 'preview' : 'native'}:${handlerId ?? 'all'}`;
  const [page, setPage] = useState({ scopeKey, offset: 0 });
  // A scope change immediately starts at page one, not after a stale-page render.
  const offset = page.scopeKey === scopeKey ? page.offset : 0;
  const viewerInput = useMemo(() => ({ previewHandlerId: isImpersonating ? impersonating?.id ?? null : null }), [isImpersonating, impersonating?.id]);
  const input = useMemo<ClaimsDeskSnapshotInput>(() => ({ period: recordPeriod ?? period, ...selection, ...(handlerId ? { handlerId } : {}), offset: oldestOnly ? 0 : offset, limit: oldestOnly ? 1 : 5 }), [period, recordPeriod, selection, handlerId, offset, oldestOnly]);
  const query = trpc.claimsDesk.snapshot.useQuery(input, { enabled: !!user, staleTime: 15000, refetchInterval: 60000, refetchOnWindowFocus: true, refetchOnMount: 'always' });
  // Keep the two existing query meanings: selected-period summary, independently
  // selected/paginated exact record cohort. Chart drills never replace the cards.
  const summaryInput = useMemo<ClaimsDeskSnapshotInput>(() => ({ period, ...(handlerId ? { handlerId } : {}) }), [period, handlerId]);
  const summary = trpc.claimsDesk.snapshot.useQuery(summaryInput, { enabled: !!user, staleTime: 15000, refetchInterval: 60000, refetchOnMount: 'always' });
  const training = trpc.training.getSummary.useQuery(viewerInput, { enabled: !!user, staleTime: 30000, refetchOnMount: 'always' });
  const announcements = trpc.announcements.getDashboardMessage.useQuery(viewerInput, { enabled: !!user, staleTime: 15000, refetchOnMount: 'always' });
  const previousScope = useRef(scopeKey);
  useEffect(() => {
    if (previousScope.current === scopeKey) return;
    previousScope.current = scopeKey;
    setPage({ scopeKey, offset: 0 });
    if (!user) return;
    // Returning to Admin View must refresh even if its cache is still "fresh".
    void query.refetch(); void summary.refetch(); void training.refetch(); void announcements.refetch();
  }, [scopeKey]);
  const data = summary.error ? undefined : summary.data;
  const now = data?.now ?? new Date();
  const firstName = (isImpersonating ? impersonating?.name : announcements.data?.viewer.name || user?.name)?.split(' ')[0] || 'team';
  const status = softphoneStatus({ sdkReady, sdkError, callState });
  const select = (next: typeof selection, overridePeriod?: ClaimsDeskSnapshotInput['period'], oldest = false) => {
    setSelection(next); setRecordPeriod(overridePeriod); setOldestOnly(oldest); setPage({ scopeKey, offset: 0 });
  };
  const displayTitle = oldestOnly ? 'Oldest overdue callback · earliest received' : `${selectionTitles[selection.selection ?? 'overdue'] ?? 'Selected records'}${selection.day ? ` · ${selection.day}` : selection.week ? ` · week of ${selection.week}` : recordPeriod === 'today' ? ' · today' : ''}`;
  // The server orders overdue work oldest first. Limit one is a genuine ordered
  // cohort, not a fake row ID or a date filter that could include other records.
  const tableRecords = oldestOnly && query.data ? { ...query.data.records, total: query.data.records.rows.length, offset: 0 } : query.data?.records;
  const overdue = data?.today.overdueCallbacks;
  const handlerScope = data?.scope.kind === 'handler';
  const tools = [
    { label: 'Softphone', href: '/softphone', icon: Phone, color: 'green', description: 'Make and receive calls', status: status.label },
    { label: 'Intake Records', href: '/intake', icon: Inbox, color: 'indigo', description: 'Return calls and review intake', status: data ? `${data.intakeToReturn.toLocaleString()} to return` : 'Count unavailable' },
    { label: 'Document Generator', href: '/doc-generator', icon: FileText, color: 'amber', description: 'Create claim documents', status: 'Your existing document tools' },
    { label: 'Training', href: '/training', icon: GraduationCap, color: 'pink', description: 'Build your claims skills', status: training.error ? 'Progress unavailable' : training.data?.viewer.accountLinked === false ? 'No linked training account' : training.data ? `${training.data.completed} of ${training.data.total} complete` : 'Loading progress…' },
    { label: 'Reference Hub', href: '/reference-hub', icon: BookOpen, color: 'teal', description: 'Find guidance and resources', status: 'Knowledge and workspaces' },
  ];
  return <WhipLayout intakeToReturn={data?.intakeToReturn}><div className="claims-desk cd-home" data-viewer={isImpersonating ? 'preview' : user?.role}>
    <header className="cd-greeting"><div><time dateTime={now.toISOString()}>{new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/New_York' }).format(now)}</time><h1>{deskGreeting(now)}, {firstName}</h1>
      {data ? <p>{handlerScope || data.today.answerRate === null ? <span>{handlerScope ? 'Your answer rate is unavailable: handler ringing/queue evidence is not retained.' : 'Inbound answer rate unavailable: no inbound calls received today.'}</span> : <button type="button" onClick={() => select({ selection: 'inbound' }, 'today')} title="Open today’s inbound calls; answer rate is answered divided by received">{data.today.answerRate}% of inbound calls were answered today.</button>}{' '}<button type="button" onClick={() => select({ selection: 'overdue' })}>{overdue?.toLocaleString()} callbacks are past the 4-hour window</button>{overdue ? <>, and <button type="button" onClick={() => select({ selection: 'overdue' }, undefined, true)} title="Open only the oldest overdue callback, ordered by received time">the oldest has waited {deskWait(data.today.oldestWaitingBusinessMinutes)}</button>.</> : '.'}</p> : <p>{summary.error ? 'Live metrics are unavailable. Please retry.' : 'Loading live call and callback metrics…'}</p>}
      {isImpersonating && <span className="cd-preview">Handler preview · {impersonating?.name}</span>}
    </div><div className="cd-pulse-actions"><PulseLink href={CLAIMS_PULSE_URL} primary><Activity size={14} />Claims Pulse</PulseLink><PulseLink href={CLAIMS_QUALITY_URL}>Claims Quality</PulseLink><PulseLink href={CLAIMS_REPORTS_URL}>Reports</PulseLink></div></header>
    <div className="cd-workspace"><div className="cd-main-column">
      <section aria-label="Your tools"><div className="cd-section-header"><h2>Your tools</h2></div><div className="cd-tool-grid">{tools.map(({ label, href, icon: Icon, color, description, status: toolStatus }) => <article key={label} className={`cd-card cd-tool cd-edge-${color}`}><a href={href}><span className={`cd-icon-tile cd-${color}`}><Icon size={20} /></span><h3>{label}</h3><p>{description}</p></a>{label === 'Intake Records' ? <button type="button" className="cd-tool-status" disabled={!data} onClick={() => select({ selection: 'intake_to_return' })}>{toolStatus}</button> : <a href={href} className="cd-tool-status">{label === 'Softphone' && <i className={`cd-status-dot ${sdkReady && !sdkError ? 'ready' : ''}`} />}{toolStatus}</a>}</article>)}</div></section>
      <section aria-label="Calls at a glance"><div className="cd-section-header"><div><h2>Calls at a glance</h2><p>{handlerScope ? 'Your recorded calls and assigned work' : 'Claims team · live captured records'}</p></div><div className="cd-period"><label htmlFor="desk-period" className="sr-only">Metric period</label><select id="desk-period" value={period} onChange={e => { setPeriod(e.target.value as typeof period); select({ selection: 'overdue' }); }}><option value="month">Month to date</option><option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="all">All time</option></select><button type="button" className="cd-icon-button" aria-label="Refresh metrics" onClick={() => { void query.refetch(); void summary.refetch(); }}><RefreshCw size={16} /></button></div></div>
        {summary.error && <div className="cd-card cd-notice" role="alert">Metrics could not load. <button type="button" onClick={() => summary.refetch()}>Try again</button></div>}
        <div className="cd-metric-grid">{CARD_KEYS.map(key => { const card = data?.cards[key]; const Icon = icons[key]; const chosen = selection.selection === key && !selection.day && !selection.week && !recordPeriod && !oldestOnly; return <button type="button" key={key} className={`cd-card cd-metric ${chosen ? 'selected' : ''}`} aria-pressed={chosen} data-metric={key} onClick={() => select({ selection: card?.selection ?? key })}><span className="cd-metric-title">{cardTitles[key]}<Icon size={16} /></span><div className="cd-metric-value"><strong>{card ? card.count.toLocaleString() : '—'}</strong>{card && <Trend card={card} />}</div>{card && <><span className={`cd-status cd-status-${card.status.kind}`} title={key === 'answered' ? handlerScope ? 'Actual handler ring/queue denominator unavailable' : 'No approved answer-rate target configured; see the inbound definition below' : card.status.reason}>{card.status.kind === 'on_target' ? <CheckCircle2 size={13} /> : <CircleAlert size={13} />}{handlerScope && key === 'answered' ? 'Unavailable' : card.status.label}</span><Change card={card} /><small className="cd-cohort">{key === 'overdue' ? 'All-time current backlog' : key === 'no_note' ? 'Local intake notes only · Snapsheet unverified' : data?.period.label}</small>{key !== 'answered' && <small className="cd-cohort">Current state by received day · historical trend unavailable</small>}</>}</button>; })}</div>
        {data && <p className="cd-definition">{handlerScope ? 'Attributed inbound volume (not a handler answer rate): ' : 'Inbound answer rate: '}<button onClick={() => select({ selection: 'answered' }, 'today')}>{data.today.inboundAnswered} answered</button> / <button onClick={() => select({ selection: 'inbound' }, 'today')}>{data.today.inboundReceived} received today</button>. Business hours: {handlerScope || data.today.businessHoursAnswerRate === null ? 'Unavailable' : <button onClick={() => select({ selection: 'business_inbound' }, 'today')}>{data.today.businessHoursAnswerRate}%</button>} (<button onClick={() => select({ selection: 'business_answered' }, 'today')}>{data.today.businessHoursAnswered} answered</button> / <button onClick={() => select({ selection: 'business_inbound' }, 'today')}>{data.today.businessHoursReceived} received</button>). {handlerScope && 'The personal offered-call denominator is unavailable; answering-agent attribution is not a substitute.'}</p>}
      </section>
      <div className="cd-chart-grid"><section className="cd-card cd-chart" aria-label="Inbound calls this week"><header><h2>Inbound calls this week</h2><p>Eastern received day · click a segment for its calls</p></header><div className="cd-chart-canvas"><ResponsiveContainer width="100%" height={225}><BarChart data={data?.inboundWeek ?? []} margin={{ top: 10, right: 10, left: -15, bottom: 8 }}><CartesianGrid strokeDasharray="3 3" stroke="var(--cd-grid)" vertical={false} /><XAxis dataKey="label" tick={{ fill: 'var(--cd-muted)', fontSize: 11 }} /><YAxis allowDecimals={false} tick={{ fill: 'var(--cd-muted)', fontSize: 11 }} label={{ value: 'Calls', angle: -90, position: 'insideLeft', fill: 'var(--cd-muted)', fontSize: 10 }} /><Tooltip contentStyle={{ background: 'var(--cd-card)', color: 'var(--cd-text)', border: '1px solid var(--cd-border)', borderRadius: 8 }} /><Bar dataKey="answered" name="Answered" stackId="calls" fill="#5c56cd" onClick={(bar: any) => select(bar.payload.answeredSelection)} cursor="pointer" /><Bar dataKey="missed" name="Not answered" stackId="calls" fill="#c57998" radius={[4, 4, 0, 0]} onClick={(bar: any) => select(bar.payload.missedSelection)} cursor="pointer" /></BarChart></ResponsiveContainer></div><div className="cd-chart-legend"><span><i className="cd-legend-answered" />Answered</span><span><i className="cd-legend-missed" />Not answered (including voicemail)</span></div><div className="cd-chart-record-links">{data?.inboundWeek.map(day => <span key={day.day}><button type="button" aria-label={`${day.day}: ${day.answered} answered calls`} onClick={() => select(day.answeredSelection)}>{day.label} · {day.answered} answered</button><button type="button" aria-label={`${day.day}: ${day.missed} unanswered calls`} onClick={() => select(day.missedSelection)}>{day.missed} not answered</button></span>)}</div></section>
        <section className="cd-card cd-chart" aria-label="Callbacks returned within four business hours"><header><h2>Callbacks returned within 4 business hours</h2><p>Monday–Friday, 9am–6pm Eastern · first telephone attempt</p></header><div className="cd-chart-canvas"><ResponsiveContainer width="100%" height={225}><BarChart data={data?.callbackWeeks ?? []} margin={{ top: 10, right: 25, left: -15, bottom: 8 }}><CartesianGrid strokeDasharray="3 3" stroke="var(--cd-grid)" vertical={false} /><XAxis dataKey="label" tick={{ fill: 'var(--cd-muted)', fontSize: 11 }} /><YAxis domain={[0, 100]} tick={{ fill: 'var(--cd-muted)', fontSize: 11 }} tickFormatter={n => `${n}%`} /><Tooltip formatter={(value: any) => value === null ? 'No eligible callbacks' : `${value}%`} contentStyle={{ background: 'var(--cd-card)', color: 'var(--cd-text)', border: '1px solid var(--cd-border)', borderRadius: 8 }} /><ReferenceLine y={90} stroke="#bd607d" strokeDasharray="5 4" label={{ value: '90% target', position: 'insideTopRight', fill: 'var(--cd-muted)', fontSize: 10 }} /><Bar dataKey="rate" name="Returned on time" fill="#409b8b" radius={[4, 4, 0, 0]} onClick={(bar: any) => select(bar.payload.selection)} cursor="pointer" /></BarChart></ResponsiveContainer></div><div className="cd-chart-record-links cd-callback-links">{data?.callbackWeeks.map(week => <span key={week.week}><button type="button" onClick={() => select(week.selection)}>{week.label} · {week.rate === null ? 'No eligible callbacks' : `${week.rate}%`}</button><button type="button" onClick={() => select(week.onTimeSelection)}>{week.onTime} on time</button></span>)}</div><p className="cd-small">Current received-date cohort outcome, not a historical weekly snapshot. On time ÷ on time + late + currently overdue. Pending and closed without a telephone callback are not counted as successes.</p></section></div>
      {query.error ? <div className="cd-card cd-notice" role="alert">Records could not load. <button onClick={() => query.refetch()}>Try again</button></div> : <ClaimsDeskRecordsTable records={tableRecords} title={displayTitle} onPage={nextOffset => setPage({ scopeKey, offset: nextOffset })} loading={query.isFetching} />}
      {oldestOnly && <button type="button" className="cd-text-button" onClick={() => select({ selection: 'overdue' })}>View all overdue callbacks · oldest first</button>}
      {data && <details className="cd-card cd-metric-notes"><summary>Metric definitions and data checks</summary><p>Received voicemails use deduplicated call-history and voicemail-intake evidence. Unmatched calls have unknown return state; they are not manufactured intake records.</p><p>Voicemails received: <button onClick={() => select({ selection: 'voicemail_received' })}>{data.reconciliation.voicemailReceived}</button>. Intake records received: <button onClick={() => select({ selection: 'intake_received' })}>{data.reconciliation.intakeReceived}</button>. The selected-period voicemail backlog is not the all-time intake backlog.</p>{data.limitations.map(l => <p key={l.code}>{l.code === 'invalid_callback_timestamps' ? 'Invalid, future-dated or pre-receipt callback timestamps were excluded; the exact excluded collection is unavailable.' : l.message}</p>)}<p>Charts show received-date cohorts. Current-backlog trends group today’s open work by received date; historical backlog snapshots and changes are unavailable. A blank local note is not proof that a Snapsheet note is absent.</p></details>}
    </div><ClaimsDeskAnnouncements /></div>
  </div></WhipLayout>;
}

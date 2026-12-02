import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/_core/hooks/useAuth';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import { trpc } from '@/lib/trpc';
import type { ClaimsDeskSnapshotInput } from '@shared/claimsDeskMetrics';
import ClaimsDeskRecordsTable from './ClaimsDeskRecordsTable';
import '../claimsDesk.css';

const easternMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);

export default function ClaimsDeskCallMetrics() {
  const { user } = useAuth();
  const { impersonating } = useImpersonation();
  return <ScopedCallMetrics key={`${user?.id ?? 'signed-out'}:${impersonating?.id ?? 'native'}`} />;
}

function ScopedCallMetrics() {
  const { user } = useAuth();
  const { impersonating } = useImpersonation();
  const [month, setMonth] = useState(easternMonth);
  const [filter, setFilter] = useState<ClaimsDeskSnapshotInput>({ selection: 'inbound_missed' });
  const [title, setTitle] = useState('All unanswered inbound calls');
  const [offset, setOffset] = useState(0);
  const scopeHandlerId = impersonating?.id ?? (user?.role !== 'admin' ? user?.handlerProfileId : undefined);
  const base = useMemo(() => ({ period: 'month' as const, month, ...(scopeHandlerId ? { handlerId: scopeHandlerId } : {}) }), [month, scopeHandlerId]);
  const summary = trpc.claimsDesk.snapshot.useQuery(base, { enabled: !!user, staleTime: 30_000, refetchInterval: 60_000 });
  const detailInput = useMemo(() => ({ ...base, ...filter, offset, limit: 5 }), [base, filter, offset]);
  const detail = trpc.claimsDesk.snapshot.useQuery(detailInput, { enabled: !!user, staleTime: 30_000, refetchInterval: 60_000 });
  useEffect(() => { setFilter({ selection: 'inbound_missed' }); setTitle('All unanswered inbound calls'); setOffset(0); }, [month, impersonating?.id]);
  const choose = (next: ClaimsDeskSnapshotInput, label: string) => { setFilter(next); setTitle(label); setOffset(0); };
  const missed = summary.data?.missedBreakdown;
  const maxHour = Math.max(1, ...((missed?.byHour ?? []).map(row => row.missed)));
  return <div className="claims-desk cd-call-metrics" aria-label="Missed-call and backlog evidence">
    <section className="cd-card">
      <header className="cd-section-header"><div><h2>Missed Call Breakdown</h2><p>Unanswered inbound calls, including voicemail · Eastern time</p></div><label className="cd-period">Month<input aria-label="Missed-call month" type="month" value={month} onChange={event => event.target.value && setMonth(event.target.value)} /></label></header>
      <p className="cd-definition">{summary.data?.scope.kind === 'handler' ? 'Your recorded call attribution only; it does not identify every call that rang for you. ' : 'All locally captured inbound calls, including unassigned and other captured agents. '}An unanswered call belongs to its number or queue. Recorded agent attribution is not proof that a specific person rang or missed it.</p>
      {summary.isError ? <p role="alert">Missed-call evidence could not load. <button className="cd-button" onClick={() => summary.refetch()}>Retry</button></p> : <>
        <div className="cd-filter-chips"><button className="cd-button" disabled={!missed} onClick={() => choose({ selection: 'inbound_missed' }, 'All unanswered inbound calls')}>All unanswered: {missed?.total ?? '—'}</button>{missed?.byTimeWindow.map(row => <button key={row.timeWindow} className="cd-button" onClick={() => choose({ selection: 'inbound_missed', timeWindow: row.timeWindow }, `Unanswered · ${row.label}`)}>{row.label}: {row.missed}</button>)}</div>
        <h3>By received hour · 24-hour Eastern clock</h3><div className="cd-hour-grid" aria-label="Unanswered calls by hour">{missed?.byHour.map(row => <button key={row.hour} className="cd-hour-bar" aria-label={`${row.hour}:00 Eastern, ${row.missed} unanswered calls`} onClick={() => choose({ selection: 'inbound_missed', hour: row.hour }, `Unanswered · ${row.hour}:00 Eastern`)}><span className="cd-hour-value">{row.missed}</span><span className="cd-hour-track"><span style={{ height: `${row.missed / maxHour * 100}%` }} /></span><span>{row.hour}</span></button>)}</div>
        <div className="cd-filter-chips" aria-label="Unanswered calls by weekday">{missed?.byDayOfWeek.map(row => <button key={row.dayOfWeek} className="cd-button" onClick={() => choose({ selection: 'inbound_missed', dayOfWeek: row.dayOfWeek }, `Unanswered · ${row.label}`)}>{row.label}: {row.missed}</button>)}</div>
        <div className="cd-filter-chips" aria-label="Unanswered outcomes">{missed?.byStatus.map(row => <button key={row.status} className="cd-button" onClick={() => choose({ selection: 'inbound_missed', callStatus: row.status }, `Unanswered · ${row.status}`)}>{row.status.replace(/_/g, ' ')}: {row.missed}</button>)}</div>
      </>}
    </section>
    <section className="cd-card">
      <header className="cd-section-header"><div><h2>Handler attribution and records to return</h2><p>Call volume for selected month · current open records to return, all dates</p></div></header>
      <p className="cd-definition">Individual answer rate: unavailable. Actual ringing attempts or routed-queue membership are not stored. Automatic requires corroborated routing evidence; manual requires an explicit assignment; bare default IVR metadata stays unknown. Giovanni and Geovanni Cabrera have combined reporting history; D'emily and Demily Flores remain separate pending confirmation.</p>
      <div className="cd-table-scroll"><table className="cd-table"><thead><tr><th>Handler</th><th>Inbound answered</th><th>Attributed unanswered</th><th>Answer rate</th><th>To return</th><th>Automatic</th><th>Manual</th><th>Unknown</th></tr></thead><tbody>{summary.data?.handlerMetrics.map(row => <tr key={row.handlerId}><td>{row.name}</td><td><button className="cd-number-link" onClick={() => choose(row.answeredSelection, `${row.name} · attributed answered calls`)}>{row.inboundAnswered}</button></td><td><button className="cd-number-link" onClick={() => choose({ selection: 'inbound_missed', handlerId: row.handlerId }, `${row.name} · attributed unanswered calls`)}>{row.inboundUnanswered ?? '—'}</button></td><td><span title={row.denominatorReason}>Unavailable</span></td><td><button className="cd-number-link" onClick={() => choose(row.backlogSelection, `${row.name} · records to return`)}>{row.backlog.total}</button></td>{(['automatic', 'manual', 'unknown'] as const).map(assignment => <td key={assignment}><button className="cd-number-link" onClick={() => choose({ ...row.backlogSelection, assignment }, `${row.name} · ${assignment} records to return`)}>{row.backlog[assignment]}</button></td>)}</tr>)}</tbody></table></div>
    </section>
    {detail.isError ? <p role="alert">Exact records could not load. <button className="cd-button" onClick={() => detail.refetch()}>Retry</button></p> : <ClaimsDeskRecordsTable records={detail.data?.records} title={title} loading={detail.isFetching} onPage={setOffset} />}
  </div>;
}

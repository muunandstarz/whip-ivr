import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ClaimsDeskSnapshot, ClaimsDeskSnapshotInput } from '@shared/claimsDeskMetrics';

type Drill = (selection: ClaimsDeskSnapshotInput, period?: ClaimsDeskSnapshotInput['period']) => void;

/** Content is unmounted while closed: no hidden tab stops or permanent link lists. */
export function HomeDisclosure({ title, label, summary, children, className = '' }: {
  title: string; label?: string; summary?: string; children: ReactNode; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <div className={`cd-home-disclosure ${className}`}>
    <button type="button" className="cd-home-disclosure-toggle" aria-label={label ?? title} aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
      <span className="cd-home-disclosure-title">{title}<ChevronDown size={14} aria-hidden="true" /></span>
      {summary && <span className="cd-home-disclosure-summary">{summary}</span>}
    </button>
    {open && <div id={id} className="cd-home-disclosure-content">{children}</div>}
  </div>;
}

function BreakdownBars({ label, rows, total, onSelect }: {
  label: string; rows: { key: string; label: string; count: number; selection: ClaimsDeskSnapshotInput }[];
  total: number; onSelect: Drill;
}) {
  return <div className="cd-home-breakdown-bars" role="group" aria-label={label}>{rows.map(row => <button type="button" key={row.key} aria-controls="metric-records" aria-label={`${row.label}: ${row.count.toLocaleString()} missed`} title={`${row.label}: ${row.count.toLocaleString()} of ${total.toLocaleString()} captured unanswered calls; open exact records`} onClick={() => onSelect(row.selection)}>
    <span className="cd-home-breakdown-label">{row.label}</span>
    <span className="cd-home-breakdown-track" aria-hidden="true"><span style={{ width: `${total ? row.count / total * 100 : 0}%` }} /></span>
    <strong>{row.count.toLocaleString()}</strong>
  </button>)}</div>;
}

export function HomeInboundBreakdown({ data, receiptLabel, onSelect }: { data: ClaimsDeskSnapshot; receiptLabel: string; onSelect: Drill }) {
  const missed = data.missedBreakdown;
  const handlerScope = data.scope.kind === 'handler';
  return <HomeDisclosure title="Inbound breakdown" label="View inbound breakdown" className="cd-home-breakdown">
    <p className="cd-small">{data.period.label === 'All time' ? 'Selected receipt window' : data.period.label} · {receiptLabel}{handlerScope ? ` · ${data.scope.handlerName} · captured attribution only, not an offered-call denominator` : ' · captured claims-team inbound'}</p>
    {missed ? <div className="cd-home-breakdown-grid">
      <section><h3>Missed by received time</h3><p className="cd-small">Monday–Friday, 9am–6pm Eastern; weekends separate. These time windows are not missed-call reasons or holiday-adjusted coverage.</p>
        <BreakdownBars label="Missed inbound by received time" total={missed.total} onSelect={onSelect} rows={missed.byTimeWindow.map(row => ({ key: row.timeWindow, label: row.label, count: row.missed, selection: { selection: 'inbound_missed', timeWindow: row.timeWindow } }))} />
      </section>
      <section><h3>Captured unanswered outcomes</h3><p className="cd-small">Includes voicemail · not causal missed reasons</p>
        <BreakdownBars label="Captured unanswered outcomes" total={missed.total} onSelect={onSelect} rows={missed.byStatus.map(row => ({ key: row.status, label: row.status.replace(/_/g, ' '), count: row.missed, selection: { selection: 'inbound_missed', callStatus: row.status } }))} />
        {!missed.byStatus.length && <p className="cd-small">No captured unanswered outcomes in this cohort.</p>}
      </section>
    </div> : <p className="cd-small">Received-time and captured-outcome breakdowns are unavailable.</p>}
    <p className="cd-small">Causal missed-reason fields are unavailable in this snapshot. A receipt time or voicemail/abandoned outcome does not prove why a call was missed. Do not infer wait duration, away/lunch status, or which handler was offered a call from these counts.{handlerScope && ' Personal answer rate remains unavailable; recorded agent attribution is not proof that you rang or missed it.'}</p>
    <div className="cd-home-today-detail"><h3>Today only · separate from the selected cohort</h3><p className="cd-definition">{handlerScope ? 'Attributed inbound volume (not a handler answer rate): ' : 'Inbound answer rate: '}<button type="button" onClick={() => onSelect({ selection: 'answered' }, 'today')}>{data.today.inboundAnswered} answered</button> / <button type="button" onClick={() => onSelect({ selection: 'inbound' }, 'today')}>{data.today.inboundReceived} received today</button>. <button type="button" onClick={() => onSelect({ selection: 'inbound_missed' }, 'today')}>{(data.today.inboundReceived - data.today.inboundAnswered).toLocaleString()} missed today</button>. Business hours: {handlerScope || data.today.businessHoursAnswerRate === null ? 'Unavailable' : <button type="button" onClick={() => onSelect({ selection: 'business_inbound' }, 'today')}>{data.today.businessHoursAnswerRate}%</button>} (<button type="button" onClick={() => onSelect({ selection: 'business_answered' }, 'today')}>{data.today.businessHoursAnswered} answered</button> / <button type="button" onClick={() => onSelect({ selection: 'business_inbound' }, 'today')}>{data.today.businessHoursReceived} received</button>). {handlerScope && 'The personal offered-call denominator is unavailable; answering-agent attribution is not a substitute.'}</p></div>
  </HomeDisclosure>;
}

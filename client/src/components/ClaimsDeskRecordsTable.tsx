import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import type { ClaimsDeskSnapshot } from '@shared/claimsDeskMetrics';
import { userInitials } from '@shared/claimsDeskNavigation';
import ReassignIntakeButton from './ReassignIntakeButton';

export const deskDate = (value: Date | string) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));
export function deskWait(value: number | null) {
  if (value === null) return '—';
  const minutes = Math.floor(value);
  return `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
}

export default function ClaimsDeskRecordsTable({ records, title, onPage, loading = false, now }: {
  records: ClaimsDeskSnapshot['records'] | undefined;
  title: string;
  onPage: (offset: number) => void;
  loading?: boolean;
  now?: Date;
}) {
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const rows = records?.rows ?? [];
  // Resolve from the current scoped rows, never retain a prior handler's detail
  // object when the query changes scope, page, or selected cohort.
  const detail = !loading ? rows.find(row => row.key === detailKey) : undefined;
  const offset = records?.offset ?? 0;
  const limit = records?.limit ?? 5;
  const total = records?.total ?? 0;
  return <section className="cd-card cd-records" aria-label="Records behind the selected metric" id="metric-records" aria-busy={loading}>
    <header className="cd-section-header"><div><h2>{title}</h2><p>Exact records counted · received times in Eastern</p></div><span className="cd-showing">{records ? `Showing ${rows.length} of ${total.toLocaleString()}` : 'Loading records…'}</span></header>
    <div className="cd-table-scroll"><table className="cd-table"><thead><tr><th>Received</th><th>Caller</th><th>Category</th><th>What it is</th><th>Waiting</th><th>Handler</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.key} data-record-key={row.key}>
        <td><time dateTime={new Date(row.receivedAt).toISOString()}>{deskDate(row.receivedAt)}</time>{now && <small>Received {deskWait(Math.max(0, (new Date(now).getTime() - new Date(row.receivedAt).getTime()) / 60_000))} ago · elapsed</small>}</td>
        <td><div className="cd-caller">{row.intakeId ? <a href={`/intake/${row.intakeId}`}>{row.callerName || row.callerOrg || row.callerPhone || 'Unknown caller'}</a> : row.callHistoryId ? <button type="button" className="cd-text-button" aria-label={`Open call ${row.aircallCallId || row.callHistoryId}`} onClick={() => setDetailKey(row.key)}>{row.callerName || row.callerOrg || row.callerPhone || 'Unknown caller'}</button> : <span>{row.callerName || row.callerOrg || 'Unknown caller'}</span>}<small>{row.callerPhone || (row.aircallCallId ? `Call ${row.aircallCallId}` : 'No phone recorded')}</small></div></td>
        <td><span className={`cd-tag cd-category-${row.category}`}>{row.category.replace(/_/g, ' ')}</span></td>
        <td className="cd-summary">{row.summary || 'No stored summary available.'}{records?.selection === 'no_note' && <small>Local intake note missing · Snapsheet notes unverified</small>}</td>
        <td><span className={`cd-tag ${!row.callbackAt && (row.waitingBusinessMinutes ?? 0) >= 240 ? 'cd-danger' : 'cd-neutral'}`}>{row.callbackAt ? 'Returned · ' : ''}{row.waitingBusinessMinutes === null ? 'Not applicable' : `${deskWait(row.waitingBusinessMinutes)} business wait`}</span>{row.slaState !== 'not_applicable' && <small>{row.slaState.replace(/_/g, ' ')}</small>}</td>
        <td><div className="flex flex-col items-start gap-2"><span className="cd-handler"><span className="cd-initials" aria-hidden="true">{userInitials(row.handlerName || 'Unassigned')}</span><span>{row.handlerName || 'Unassigned'}</span></span>{row.intakeId && <ReassignIntakeButton intakeId={row.intakeId} handlerId={row.handlerId} handlerName={row.handlerName} voicemail={row.source === 'voicemail' || row.callStatus === 'voicemail'} disabled={loading} />}</div></td>
      </tr>)}
      {!rows.length && <tr><td colSpan={6} className="cd-empty">{loading ? 'Loading the exact records…' : 'No records match this metric and scope.'}</td></tr>}
    </tbody></table></div>
    <footer className="cd-table-footer"><span>{!records ? 'Loading records…' : total ? `${offset + 1}–${offset + rows.length} of ${total.toLocaleString()}` : loading ? 'Refreshing records…' : 'No matching records'}</span><div><button type="button" className="cd-button" aria-label="Previous records" disabled={!records || offset === 0 || loading} onClick={() => onPage(Math.max(0, offset - limit))}><ChevronLeft size={15} />Previous</button><button type="button" className="cd-button" aria-label="Next records" disabled={!records || offset + rows.length >= total || loading} onClick={() => onPage(offset + limit)}>Next<ChevronRight size={15} /></button></div></footer>
    <Dialog open={!!detail} onOpenChange={open => { if (!open) setDetailKey(null); }}><DialogContent><DialogHeader><DialogTitle>Retained call {detail?.aircallCallId || detail?.callHistoryId}</DialogTitle><DialogDescription>Exact captured record behind the selected metric. Read-only; no call or customer action is initiated.</DialogDescription></DialogHeader>{detail && <dl className="space-y-3"><div><dt>Received (Eastern)</dt><dd>{deskDate(detail.receivedAt)}</dd></div><div><dt>Caller</dt><dd>{detail.callerName || 'Name not recorded'} · {detail.callerPhone || 'Phone not recorded'}</dd></div><div><dt>Recorded outcome / direction</dt><dd>{detail.callStatus || detail.status} · {detail.direction || 'Unknown direction'}</dd></div><div><dt>Attributed handler</dt><dd>{detail.handlerName || 'Unassigned / unknown'}</dd></div><div><dt>Stored summary</dt><dd>{detail.summary || 'No stored summary available.'}</dd></div><div><dt>Evidence limits</dt><dd>No linked intake: callback state and local intake note are unavailable. Handler offered/ringing denominator and Snapsheet notes are not inferred.</dd></div></dl>}</DialogContent></Dialog>
  </section>;
}

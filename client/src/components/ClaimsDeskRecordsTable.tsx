import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import type { ClaimsDeskSnapshot } from '@shared/claimsDeskMetrics';
import { userInitials } from '@shared/claimsDeskNavigation';

export const deskDate = (value: Date | string) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));
export function deskWait(value: number | null) {
  if (value === null) return '—';
  const minutes = Math.floor(value);
  return `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
}

export default function ClaimsDeskRecordsTable({ records, title, onPage, loading = false }: {
  records: ClaimsDeskSnapshot['records'] | undefined;
  title: string;
  onPage: (offset: number) => void;
  loading?: boolean;
}) {
  const rows = records?.rows ?? [];
  const offset = records?.offset ?? 0;
  const limit = records?.limit ?? 5;
  const total = records?.total ?? 0;
  return <section className="cd-card cd-records" aria-label="Records behind the selected metric" id="metric-records" aria-busy={loading}>
    <header className="cd-section-header"><div><h2>{title}</h2><p>Exact records counted · received times in Eastern</p></div><span className="cd-showing">{records ? `Showing ${rows.length} of ${total.toLocaleString()}` : 'Loading records…'}</span></header>
    <div className="cd-table-scroll"><table className="cd-table"><thead><tr><th>Received</th><th>Caller</th><th>Category</th><th>What it is</th><th>Waiting</th><th>Handler</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.key} data-record-key={row.key}>
        <td><time dateTime={new Date(row.receivedAt).toISOString()}>{deskDate(row.receivedAt)}</time></td>
        <td><div className="cd-caller">{row.intakeId ? <a href={`/intake/${row.intakeId}`}>{row.callerName || row.callerOrg || row.callerPhone || 'Unknown caller'}</a> : row.callerPhone ? <a href={`/call-tracking?caller=${encodeURIComponent(row.callerPhone)}`}>{row.callerName || row.callerOrg || row.callerPhone}</a> : <span>{row.callerName || row.callerOrg || 'Unknown caller'}</span>}<small>{row.callerPhone || (row.aircallCallId ? `Call ${row.aircallCallId}` : 'No phone recorded')}</small></div></td>
        <td><span className={`cd-tag cd-category-${row.category}`}>{row.category.replace(/_/g, ' ')}</span></td>
        <td className="cd-summary">{row.summary || 'No stored summary available.'}{records?.selection === 'no_note' && <small>Local intake note missing · Snapsheet notes unverified</small>}</td>
        <td><span className={`cd-tag ${!row.callbackAt && (row.waitingBusinessMinutes ?? 0) >= 240 ? 'cd-danger' : 'cd-neutral'}`}>{row.callbackAt ? 'Returned · ' : ''}{deskWait(row.waitingBusinessMinutes)}</span>{row.slaState !== 'not_applicable' && <small>{row.slaState.replace(/_/g, ' ')}</small>}</td>
        <td><span className="cd-handler"><span className="cd-initials" aria-hidden="true">{userInitials(row.handlerName || 'Unassigned')}</span><span>{row.handlerName || 'Unassigned'}</span></span></td>
      </tr>)}
      {!rows.length && <tr><td colSpan={6} className="cd-empty">{loading ? 'Loading the exact records…' : 'No records match this metric and scope.'}</td></tr>}
    </tbody></table></div>
    <footer className="cd-table-footer"><span>{total ? `${offset + 1}–${offset + rows.length} of ${total.toLocaleString()}` : 'No matching records'}</span><div><button type="button" className="cd-button" aria-label="Previous records" disabled={!records || offset === 0 || loading} onClick={() => onPage(Math.max(0, offset - limit))}><ChevronLeft size={15} />Previous</button><button type="button" className="cd-button" aria-label="Next records" disabled={!records || offset + rows.length >= total || loading} onClick={() => onPage(offset + limit)}>Next<ChevronRight size={15} /></button></div></footer>
  </section>;
}

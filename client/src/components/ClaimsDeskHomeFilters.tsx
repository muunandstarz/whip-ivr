import type { ClaimsDeskSnapshotInput } from '@shared/claimsDeskMetrics';
import { HomeDisclosure } from './ClaimsDeskHomeDetails';

type Period = NonNullable<ClaimsDeskSnapshotInput['period']>;
type Age = ClaimsDeskSnapshotInput['receivedAgeBucket'];
export default function ClaimsDeskHomeFilters({ summary, receiptLabel, receivedWindow, ageBucket, sort, period, nativeAdmin, selectedHandlerId, handlerChoices, onWindow, onAge, onSort, onPeriod, onHandler, onReset }: {
  summary: string; receiptLabel: string; receivedWindow: string; ageBucket: Age; sort: 'oldest' | 'newest'; period: Period;
  nativeAdmin: boolean; selectedHandlerId?: number; handlerChoices: { handlerId: number; name: string }[];
  onWindow: (value: string) => void; onAge: (value: Age) => void; onSort: (value: 'oldest' | 'newest') => void;
  onPeriod: (value: Period) => void; onHandler: (value?: number) => void; onReset: () => void;
}) {
  return <section className="cd-home-filters" aria-label="Live metric cohort">
    <HomeDisclosure title="Filters" summary={summary}>
      <div className="cd-home-filter-fields">
        <div className="cd-home-filter-field"><label htmlFor="desk-received">Received window</label>
          <select id="desk-received" aria-describedby="desk-filter-context" value={receivedWindow} onChange={event => onWindow(event.target.value)}><option value="24">Past 24 hours</option><option value="48">Past 48 hours</option><option value="168">Past 7 days</option><option value="all">All received history / older backlog</option></select>
        </div>
        {nativeAdmin && <div className="cd-home-filter-field"><label htmlFor="desk-handler">Handler</label>
          <select id="desk-handler" value={selectedHandlerId ?? 'all'} onChange={event => onHandler(event.target.value === 'all' ? undefined : Number(event.target.value))}><option value="all">Overall claims team</option>{handlerChoices.map(handler => <option key={handler.handlerId} value={handler.handlerId}>{handler.name}</option>)}</select>
        </div>}
        <div className="cd-home-filter-field"><label htmlFor="desk-age">Time since received</label>
          <select id="desk-age" aria-describedby="desk-filter-context" value={ageBucket ?? 'all'} onChange={event => onAge(event.target.value === 'all' ? undefined : event.target.value as Age)}><option value="all">All ages in window</option><option value="under_4h">Under 4 elapsed hours</option><option value="4_24h">4–under 24 elapsed hours</option><option value="24_48h">24–under 48 elapsed hours</option><option value="48h_plus">48+ elapsed hours</option></select>
        </div>
        <div className="cd-home-filter-field"><label htmlFor="desk-sort">Record order</label>
          <select id="desk-sort" value={sort} onChange={event => onSort(event.target.value as typeof sort)}><option value="oldest">Oldest received first</option><option value="newest">Newest received first</option></select>
        </div>
        <div className="cd-home-filter-field"><label htmlFor="desk-period">Metric period</label>
          <select id="desk-period" value={period} onChange={event => onPeriod(event.target.value as Period)}><option value="month">Month to date</option><option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="all">Received window only (no calendar cutoff)</option></select>
        </div>
      </div>
      <p id="desk-filter-context" className="cd-home-filter-context">All counts and chart drills: {receiptLabel}. Elapsed receipt age is separate from the four Eastern business-hour callback SLA. Older work is retained under all received history.</p>
      <div className="cd-home-filter-actions"><button type="button" className="cd-button" onClick={onReset}>Reset filters</button></div>
    </HomeDisclosure>
  </section>;
}

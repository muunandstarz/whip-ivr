import { BarChart, Bar, CartesianGrid, XAxis, YAxis, ResponsiveContainer, Tooltip, ReferenceLine } from 'recharts';
import type { ClaimsDeskSnapshot, ClaimsDeskSnapshotInput } from '@shared/claimsDeskMetrics';
import { HomeDisclosure } from './ClaimsDeskHomeDetails';

type Drill = (selection: ClaimsDeskSnapshotInput) => void;
type BarProps = { x?: number; y?: number; width?: number; height?: number; fill?: string; payload?: any };

/** Recharts' mouse-only path is supplemented by a real keyboard-operable SVG bar. */
export function HomeChartBar({ x = 0, y = 0, width = 0, height = 0, fill, payload, label, onSelect }: BarProps & { label: (row: any) => string; onSelect: (row: any) => void }) {
  if (!payload || !height || !width) return <g />; // Zero cohorts remain available in the chart-data table.
  return <rect x={x} y={y} width={width} height={height} rx={2} fill={fill} className="cd-home-chart-bar" tabIndex={0} role="button" aria-label={label(payload)} aria-controls="metric-records" onClick={event => { event.stopPropagation(); onSelect(payload); }} onKeyDown={event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onSelect(payload); }
  }}><title>{label(payload)}</title></rect>;
}

export function HomeChartTooltip({ active, payload, callback = false }: { active?: boolean; payload?: { payload?: any }[]; callback?: boolean }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return <div className="cd-home-chart-tooltip">{callback ? <>
    <strong>Week of {row.week}</strong>
    <p>{row.rate === null ? 'No eligible callbacks' : `${row.rate}% returned on time`}</p>
    <p>{row.onTime.toLocaleString()} on time / {row.total.toLocaleString()} eligible</p>
    <p>{row.late.toLocaleString()} late · {row.overdue.toLocaleString()} currently overdue</p>
    <p>{row.pending.toLocaleString()} pending · {row.excludedClosedWithoutCallback.toLocaleString()} closed without contact attempt (excluded)</p>
    <small>Open the bar for all eligible records; use chart data for on-time records.</small>
  </> : <>
    <strong>{row.day} · Eastern received day</strong>
    <p>{row.answered.toLocaleString()} answered / {row.received.toLocaleString()} total inbound</p>
    <p>{row.missed.toLocaleString()} not answered (including voicemail)</p>
    <small>Open a segment for its exact supporting records.</small>
  </>}</div>;
}

export default function ClaimsDeskHomeCharts({ data, receiptLabel, failed, onSelect }: { data?: ClaimsDeskSnapshot; receiptLabel: string; failed: boolean; onSelect: Drill }) {
  const callbackTarget = data?.callbackWeeks[0]?.target;
  return <div className="cd-chart-grid" aria-busy={!data}>
    <section className="cd-card cd-chart" aria-label="Inbound calls this week">
      <header><h2>Inbound calls this week</h2><p>Eastern received day · {receiptLabel} · select a bar segment</p>
        {!data && <p role="status">{failed ? 'Chart unavailable: the data request failed. Retry metrics above.' : 'Loading actual inbound call records…'}</p>}
        {data && !data.inboundWeek.some(day => day.received) && <p>No retained inbound calls in this received window and scope.</p>}
      </header>
      <div className="cd-chart-canvas"><ResponsiveContainer width="100%" height={225}><BarChart data={data?.inboundWeek ?? []} margin={{ top: 10, right: 10, left: -15, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--cd-grid)" vertical={false} /><XAxis dataKey="label" tick={{ fill: 'var(--cd-muted)', fontSize: 11 }} /><YAxis allowDecimals={false} tick={{ fill: 'var(--cd-muted)', fontSize: 11 }} label={{ value: 'Calls', angle: -90, position: 'insideLeft', fill: 'var(--cd-muted)', fontSize: 10 }} />
        <Tooltip content={<HomeChartTooltip />} />
        <Bar dataKey="answered" name="Answered" stackId="calls" fill="#5c56cd" onClick={(bar: any) => onSelect(bar.payload.answeredSelection)} cursor="pointer" shape={(props: BarProps) => <HomeChartBar {...props} label={row => `${row.day}: ${row.answered} answered of ${row.received} inbound calls; open answered records`} onSelect={row => onSelect(row.answeredSelection)} />} />
        <Bar dataKey="missed" name="Not answered" stackId="calls" fill="#c57998" onClick={(bar: any) => onSelect(bar.payload.missedSelection)} cursor="pointer" shape={(props: BarProps) => <HomeChartBar {...props} label={row => `${row.day}: ${row.missed} not answered of ${row.received} inbound calls, including voicemail; open missed records`} onSelect={row => onSelect(row.missedSelection)} />} />
      </BarChart></ResponsiveContainer></div>
      <div className="cd-chart-legend"><span><i className="cd-legend-answered" />Answered</span><span><i className="cd-legend-missed" />Not answered · includes voicemail</span></div>
      {data && <HomeDisclosure title="View chart data" label="View inbound chart data" className="cd-home-chart-data"><div className="cd-home-chart-table-scroll"><table className="cd-home-chart-table"><caption>Exact inbound counts by Eastern received day · {receiptLabel}</caption><thead><tr><th scope="col">Day</th><th scope="col">Inbound</th><th scope="col">Answered</th><th scope="col">Missed</th></tr></thead><tbody>{data.inboundWeek.map(day => <tr key={day.day}><th scope="row"><time dateTime={day.day}>{day.label}<small>{day.day}</small></time></th>
        <td><button type="button" aria-controls="metric-records" aria-label={`${day.day}: ${day.received} inbound calls`} onClick={() => onSelect({ selection: 'inbound', day: day.day })}>{day.received.toLocaleString()}</button></td>
        <td><button type="button" aria-controls="metric-records" aria-label={`${day.day}: ${day.answered} answered calls`} onClick={() => onSelect(day.answeredSelection)}>{day.answered.toLocaleString()}</button></td>
        <td><button type="button" aria-controls="metric-records" aria-label={`${day.day}: ${day.missed} unanswered calls`} onClick={() => onSelect(day.missedSelection)}>{day.missed.toLocaleString()}</button></td>
      </tr>)}</tbody></table></div></HomeDisclosure>}
    </section>
    <section className="cd-card cd-chart" aria-label="Callbacks returned within four business hours">
      <header><h2>Callbacks returned within 4 business hours</h2><p>Monday–Friday, 9am–6pm Eastern · first logged phone, email, or text attempt · {receiptLabel}</p>
        {!data && <p role="status">{failed ? 'Chart unavailable: the data request failed. Retry metrics above.' : 'Loading actual callback records…'}</p>}
        {data && !data.callbackWeeks.some(week => week.total) && <p>No eligible callback records in this received window and scope.</p>}
      </header>
      <div className="cd-chart-canvas"><ResponsiveContainer width="100%" height={225}><BarChart data={data?.callbackWeeks ?? []} margin={{ top: 10, right: 25, left: -15, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--cd-grid)" vertical={false} /><XAxis dataKey="label" tick={{ fill: 'var(--cd-muted)', fontSize: 11 }} /><YAxis domain={[0, 100]} tick={{ fill: 'var(--cd-muted)', fontSize: 11 }} tickFormatter={n => `${n}%`} />
        <Tooltip content={<HomeChartTooltip callback />} />
        {callbackTarget !== undefined && <ReferenceLine y={callbackTarget} stroke="#bd607d" strokeDasharray="5 4" label={{ value: `${callbackTarget}% target`, position: 'insideTopRight', fill: 'var(--cd-muted)', fontSize: 10 }} />}
        <Bar dataKey="rate" name="Returned on time" fill="#409b8b" onClick={(bar: any) => onSelect(bar.payload.selection)} cursor="pointer" shape={(props: BarProps) => <HomeChartBar {...props} label={row => `Week of ${row.week}: ${row.onTime} on time of ${row.total} eligible callbacks (${row.rate}%); open eligible records`} onSelect={row => onSelect(row.selection)} />} />
      </BarChart></ResponsiveContainer></div>
      <div className="cd-chart-legend"><span><i className="cd-legend-callback" />Returned on time / eligible callbacks</span></div>
      {data && <HomeDisclosure title="View chart data" label="View callback chart data" className="cd-home-chart-data"><p className="cd-small">Current received-date cohort outcome, not a historical weekly snapshot. On time ÷ on time + late + currently overdue. Pending and closed without a contact attempt are not counted as successes.</p><div className="cd-home-chart-table-scroll"><table className="cd-home-chart-table"><caption>Exact callback counts by received week · {receiptLabel}</caption><thead><tr><th scope="col">Week</th><th scope="col">Eligible</th><th scope="col">On time</th><th scope="col">Late / overdue</th><th scope="col">Rate</th></tr></thead><tbody>{data.callbackWeeks.map(week => <tr key={week.week}><th scope="row">{week.label}<small>{week.week}</small></th>
        <td><button type="button" aria-controls="metric-records" aria-label={`Week of ${week.week}: ${week.total} eligible callbacks`} onClick={() => onSelect(week.selection)}>{week.total.toLocaleString()}</button></td>
        <td><button type="button" aria-controls="metric-records" aria-label={`Week of ${week.week}: ${week.onTime} on time callbacks`} onClick={() => onSelect(week.onTimeSelection)}>{week.onTime.toLocaleString()}</button></td>
        <td>{week.late.toLocaleString()} / {week.overdue.toLocaleString()}</td><td>{week.rate === null ? 'No eligible callbacks' : `${week.rate}%`}</td>
      </tr>)}</tbody></table></div><p className="cd-small">Excluded: {data.callbackWeeks.map(week => `${week.label}: ${week.pending} pending, ${week.excludedClosedWithoutCallback} closed without contact attempt`).join('; ')}.</p></HomeDisclosure>}
      <p className="cd-small">Received-date cohorts · on time ÷ eligible callbacks</p>
    </section>
  </div>;
}

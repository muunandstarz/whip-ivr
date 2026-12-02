import { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, BarChart3, CheckCircle2, Clock3, PhoneCall, PhoneMissed, RefreshCw, Users } from 'lucide-react';
import { format } from 'date-fns';
import { trpc } from '@/lib/trpc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CLAIMS_DESK_TIME_ZONE } from '@shared/claimsDeskMetrics';
import type { CallPerformanceDashboard } from '../../../server/callPerformance';

type Period = '30d' | '90d' | 'all' | 'month';
type Agent = CallPerformanceDashboard['agents'][number];
function easternMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: CLAIMS_DESK_TIME_ZONE, year: 'numeric', month: '2-digit' }).formatToParts(now);
  return `${parts.find(part => part.type === 'year')!.value}-${parts.find(part => part.type === 'month')!.value}`;
}
function formatSeconds(seconds: number) {
  if (!seconds) return '—';
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes > 0 ? `${minutes}m ${String(remainder).padStart(2, '0')}s` : `${remainder}s`;
}
function rateLabel(rate: number | null) { return rate === null ? 'Unavailable' : `${rate}%`; }
function Change({ value, suffix = '', label, reason }: { value: number | null; suffix?: string; label?: string; reason?: string | null }) {
  if (value === null) return <span className="text-xs text-muted-foreground">{reason ?? 'Comparison unavailable'}</span>;
  if (value === 0) return <span className="text-xs text-muted-foreground">No change{label ? ` vs ${label}` : ''}</span>;
  const positive = value > 0;
  return <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${positive ? 'text-emerald-600' : 'text-rose-600'}`}>
    {positive ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
    {positive ? '+' : ''}{value}{suffix}{label ? ` vs ${label}` : ' vs prior'}
  </span>;
}
function monthLabel(month: string) { return format(new Date(`${month}-01T12:00:00`), 'MMMM yyyy'); }

export default function CallPerformanceBoard() {
  const [period, setPeriod] = useState<Period>('month');
  const [selectedMonth, setSelectedMonth] = useState(easternMonth);
  const [teamFilter, setTeamFilter] = useState('all');
  const [agentFilter, setAgentFilter] = useState('all');
  const queryInput = useMemo(() => ({ period, ...(period === 'month' ? { month: selectedMonth } : {}) }), [period, selectedMonth]);
  const { data, isLoading, isFetching, error, refetch } = trpc.calls.performanceDashboard.useQuery(queryInput, { staleTime: 60_000, refetchInterval: 60_000 });
  const monthChoices = useMemo(() => Array.from(new Set([...(data?.availableMonths ?? []), easternMonth()])).sort(), [data?.availableMonths]);
  useEffect(() => {
    if (period === 'month' && data && !monthChoices.includes(selectedMonth)) setSelectedMonth(monthChoices.at(-1)!);
  }, [data, monthChoices, period, selectedMonth]);

  const isOverall = teamFilter === 'all' && agentFilter === 'all';
  const matchingAgents = useMemo(() => (data?.agents ?? []).filter(agent => (teamFilter === 'all' || agent.team === teamFilter) && (agentFilter === 'all' || agent.agent === agentFilter)), [data?.agents, teamFilter, agentFilter]);
  const matchingTotals = useMemo(() => {
    if (!data) return null;
    if (isOverall) return data.totals;
    const total = matchingAgents.reduce((sum, agent) => sum + agent.total, 0);
    return {
      total,
      inbound: matchingAgents.reduce((sum, agent) => sum + agent.inbound, 0),
      outbound: matchingAgents.reduce((sum, agent) => sum + agent.outbound, 0),
      answered: matchingAgents.reduce((sum, agent) => sum + agent.answered, 0),
      missed: matchingAgents.reduce((sum, agent) => sum + agent.missed, 0),
      voicemail: matchingAgents.reduce((sum, agent) => sum + agent.voicemail, 0),
      nonAnsweredInbound: matchingAgents.reduce((sum, agent) => sum + agent.nonAnsweredInbound, 0),
      averageDurationSeconds: total ? Math.round(matchingAgents.reduce((sum, agent) => sum + agent.averageDurationSeconds * agent.total, 0) / total) : 0,
      answerRate: null, businessHoursAnswerRate: null,
      businessHoursReceived: matchingAgents.reduce((sum, agent) => sum + agent.businessHoursReceived, 0),
      businessHoursAnswered: matchingAgents.reduce((sum, agent) => sum + agent.businessHoursAnswered, 0),
      volumeChange: data.comparison.available ? matchingAgents.reduce((sum, agent) => sum + (agent.totalChange ?? 0), 0) : null,
    };
  }, [data, isOverall, matchingAgents]);
  const trendForScope = useMemo(() => (data?.monthlyTrend ?? []).map(row => {
    if (isOverall) return row;
    const scoped = row.agentTotals.filter(agent => (teamFilter === 'all' || agent.team === teamFilter) && (agentFilter === 'all' || agent.agent === agentFilter));
    return { ...row, total: scoped.reduce((sum, agent) => sum + agent.total, 0), answered: scoped.reduce((sum, agent) => sum + agent.answered, 0), answerRate: null };
  }), [data?.monthlyTrend, isOverall, teamFilter, agentFilter]);
  const maxVolume = useMemo(() => Math.max(...trendForScope.map(row => row.total), 1), [trendForScope]);
  const currentScope = agentFilter !== 'all' ? agentFilter : teamFilter !== 'all' ? teamFilter : 'All captured calls';

  if (isLoading) return <Card><CardContent className="p-6 text-sm text-muted-foreground">Loading call performance…</CardContent></Card>;
  if (error) return <Card><CardContent className="p-6 text-sm"><p role="alert">Could not load call performance.</p><Button variant="outline" onClick={() => refetch()}>Retry</Button></CardContent></Card>;
  if (!data || !matchingTotals) return <Card><CardContent className="p-6 text-sm"><p role="status">Call performance is unavailable. No substitute counts are shown.</p><Button variant="outline" onClick={() => refetch()}>Retry performance</Button></CardContent></Card>;
  const comparisonReason = data.comparison.reason;
  return <section className="space-y-4" aria-label="Call performance">
    <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-end">
      <div>
        <div className="flex items-center gap-2"><BarChart3 className="h-5 w-5 text-[#ff6221]" /><h2 className="text-lg font-semibold text-foreground">Performance overview</h2></div>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Overall captured inbound performance, with the existing named Claims roster below. Choose an Eastern calendar month, team, or handler; historical trend begins {data.earliestMonth ? monthLabel(data.earliestMonth) : 'when tracking began'}.</p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
        <Select value={period} onValueChange={value => setPeriod(value as Period)}><SelectTrigger className="w-full sm:w-44"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="month">Calendar month</SelectItem><SelectItem value="30d">Last 30 days</SelectItem><SelectItem value="90d">Last 90 days</SelectItem><SelectItem value="all">Since tracking began</SelectItem></SelectContent></Select>
        {period === 'month' && <Select value={selectedMonth} onValueChange={setSelectedMonth}><SelectTrigger className="w-full sm:w-44"><SelectValue placeholder="Select a month" /></SelectTrigger><SelectContent>{[...monthChoices].reverse().map(month => <SelectItem key={month} value={month}>{monthLabel(month)}</SelectItem>)}</SelectContent></Select>}
        <Button variant="outline" size="icon" onClick={() => refetch()} disabled={isFetching} aria-label="Refresh call performance"><RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} /></Button>
      </div>
    </div>

    <Card className="border-[#171b31]/15 bg-muted/20"><CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-end">
      <div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Working view</p><p className="mt-1 text-base font-semibold text-foreground">{currentScope} · {data.periodLabel}</p><p className="mt-0.5 text-xs text-muted-foreground">{data.comparison.available ? `Volume changes compare equal elapsed time with ${data.previousPeriodLabel.toLowerCase()}; full period counts are retained.` : comparisonReason}{!isOverall && ' Inbound counts are attributed volume, not calls offered to this handler or team.'}</p></div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Select value={teamFilter} onValueChange={value => { setTeamFilter(value); setAgentFilter('all'); }}><SelectTrigger className="w-full sm:w-48"><SelectValue placeholder="All captured calls" /></SelectTrigger><SelectContent><SelectItem value="all">All captured calls</SelectItem>{data.teams.map(team => <SelectItem key={team.name} value={team.name}>{team.name}</SelectItem>)}</SelectContent></Select>
        <Select value={agentFilter} onValueChange={setAgentFilter}><SelectTrigger className="w-full sm:w-52"><SelectValue placeholder="All handlers" /></SelectTrigger><SelectContent><SelectItem value="all">All handlers</SelectItem>{data.agents.filter(agent => teamFilter === 'all' || agent.team === teamFilter).map(agent => <SelectItem key={agent.agent} value={agent.agent}>{agent.agent}</SelectItem>)}</SelectContent></Select>
      </div>
    </CardContent></Card>

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card className="border-[#ff6221]/30"><CardContent className="p-4"><div className="flex items-center justify-between"><span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Recorded calls</span><PhoneCall className="h-4 w-4 text-[#ff6221]" /></div><p className="mt-2 text-2xl font-semibold">{matchingTotals.total.toLocaleString()}</p><p className="text-xs text-muted-foreground">{matchingTotals.inbound.toLocaleString()} inbound · {matchingTotals.outbound.toLocaleString()} outbound</p><Change value={matchingTotals.volumeChange} suffix=" calls" label={data.previousPeriodLabel} reason={comparisonReason} /></CardContent></Card>
      <Card><CardContent className="p-4"><div className="flex items-center justify-between"><span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{isOverall ? 'Inbound answer rate' : 'Handler / team answer rate'}</span><Users className="h-4 w-4 text-emerald-600" /></div><p className="mt-2 text-2xl font-semibold">{rateLabel(matchingTotals.answerRate)}</p><p className="text-xs text-muted-foreground">{isOverall ? `${matchingTotals.answered.toLocaleString()} inbound answered / ${matchingTotals.inbound.toLocaleString()} received` : `${matchingTotals.answered.toLocaleString()} inbound answered attributed; offered/rang denominator unavailable`}</p><p className="mt-1 text-xs text-muted-foreground">{isOverall ? `Business-hours rate: ${rateLabel(matchingTotals.businessHoursAnswerRate)} (${matchingTotals.businessHoursAnswered} / ${matchingTotals.businessHoursReceived}); Mon–Fri 9am–6pm Eastern` : 'No individual or team rate can be inferred from answering-user history.'}</p></CardContent></Card>
      <Card><CardContent className="p-4"><div className="flex items-center justify-between"><span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Inbound not answered</span><PhoneMissed className="h-4 w-4 text-rose-600" /></div><p className="mt-2 text-2xl font-semibold text-rose-700">{matchingTotals.nonAnsweredInbound.toLocaleString()}</p><p className="text-xs text-muted-foreground">{matchingTotals.missed.toLocaleString()} missed · {matchingTotals.voicemail.toLocaleString()} voicemail · {(matchingTotals.nonAnsweredInbound - matchingTotals.missed - matchingTotals.voicemail).toLocaleString()} other outcomes</p></CardContent></Card>
      <Card><CardContent className="p-4"><div className="flex items-center justify-between"><span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Average handle</span><Clock3 className="h-4 w-4 text-sky-600" /></div><p className="mt-2 text-2xl font-semibold text-sky-700">{formatSeconds(matchingTotals.averageDurationSeconds)}</p><p className="text-xs text-muted-foreground">Recorded duration for the current view</p></CardContent></Card>
    </div>

    <div className="grid gap-4 xl:grid-cols-[1.45fr_1fr]">
      <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Progress since tracking began</CardTitle><p className="text-xs font-normal text-muted-foreground">{currentScope} monthly recorded call volume{isOverall ? ' and inbound answer rate' : '; offered-call answer rate unavailable'}</p></CardHeader><CardContent className="pt-1"><div className="flex h-44 items-end gap-2 border-b px-1 pb-5">{trendForScope.map(row => <div key={row.month} className="group flex h-full min-w-0 flex-1 flex-col justify-end" title={`${monthLabel(row.month)}: ${row.total} calls, ${isOverall ? `${rateLabel(row.answerRate)} inbound answer rate` : `${row.answered} attributed inbound answered; offered-call rate unavailable`}`}><div className="relative flex flex-1 items-end justify-center"><div className={`w-full max-w-10 rounded-t transition-opacity ${period === 'month' && row.month === selectedMonth ? 'bg-[#171b31]' : 'bg-[#ff6221]/80 group-hover:bg-[#ff6221]'}`} style={{ height: `${row.total ? Math.max(6, (row.total / maxVolume) * 100) : 0}%` }} /><span className="absolute bottom-1 rounded bg-foreground px-1.5 py-0.5 text-[10px] font-medium text-background opacity-0 shadow transition-opacity group-hover:opacity-100">{rateLabel(row.answerRate)}</span></div><span className="mt-1 text-center text-[10px] text-muted-foreground">{format(new Date(`${row.month}-01T12:00:00`), 'MMM')}</span></div>)}</div><div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#ff6221]" />Call volume</span><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#171b31]" />Selected month</span><span>{isOverall ? 'Hover a month for its inbound answer rate.' : 'Hover for attributed inbound answered volume; rate unavailable.'}</span></div></CardContent></Card>
      <Card className="border-amber-200 bg-amber-50/40"><CardHeader className="pb-2"><CardTitle className="text-sm text-amber-900">Explainable attribution</CardTitle></CardHeader><CardContent className="space-y-3 text-sm text-amber-950/80"><p><strong>{data.unassigned.total.toLocaleString()} unassigned calls</strong> ({data.unassigned.inbound.toLocaleString()} inbound, {data.unassigned.answered.toLocaleString()} answered) are included in overall totals, not credited to a named handler. No unidentified queue calls are excluded.</p><p>Overall inbound reconciles: <strong>{data.reconciliation.namedRoster.inbound.toLocaleString()} named roster + {data.unassigned.inbound.toLocaleString()} unassigned + {data.other.inbound.toLocaleString()} other captured agents = {data.totals.inbound.toLocaleString()} received</strong>. Answered: {data.reconciliation.namedRoster.answered} + {data.unassigned.answered} + {data.other.answered} = {data.totals.answered}.</p><p><strong>Only the configured Claims roster appears below.</strong> Other departments’ captured calls remain in overall totals and historical data; they are not added to this operational roster. Geovanni/Giovanni Cabrera is one reporting identity.</p><p className="text-xs leading-relaxed text-amber-900/70">{data.methodology}</p>{data.limitations.filter(item => item.code === 'identity_confirmation_required').map(item => <p key={item.code} className="text-xs">{item.message}</p>)}</CardContent></Card>
    </div>

    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">{data.teams.map(team => <button key={team.name} type="button" onClick={() => { setTeamFilter(team.name); setAgentFilter('all'); }} className="text-left"><Card className={`h-full transition-shadow hover:shadow-md ${teamFilter === team.name ? 'border-[#ff6221] ring-1 ring-[#ff6221]/25' : team.name === 'Processors' ? 'border-[#ff6221]/40 shadow-sm' : ''}`}><CardContent className="p-4"><div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-foreground">{team.name}</h3>{team.name === 'Processors' && <Badge className="border-0 bg-[#ff6221]/15 text-[#c74614]">Priority focus</Badge>}</div><p className="mt-1 min-h-8 text-xs text-muted-foreground">{team.members.join(' · ')}</p><div className="mt-3 grid grid-cols-2 gap-3"><div><p className="text-xl font-semibold">{team.total.toLocaleString()}</p><p className="text-[11px] uppercase tracking-wide text-muted-foreground">Recorded calls</p></div><div><p className="text-sm font-medium" title={team.denominatorReason}>{rateLabel(team.answerRate)}</p><p className="text-[11px] uppercase tracking-wide text-muted-foreground">Answered / offered</p></div></div><p className="mt-2 text-xs text-muted-foreground">{team.answered.toLocaleString()} attributed inbound answered; offered/rang unavailable</p><div className="mt-3 flex items-center justify-between border-t pt-3"><Change value={team.volumeChange} suffix=" calls" label={data.previousPeriodLabel} reason={comparisonReason} /><span className="text-xs text-muted-foreground">{team.inbound} in · {team.outbound} out</span></div></CardContent></Card></button>)}</div>

    <Card><CardHeader className="pb-2"><CardTitle className="text-sm">{agentFilter !== 'all' ? `${agentFilter} — performance` : teamFilter !== 'all' ? `${teamFilter} — handler performance` : 'Individual call performance'}</CardTitle><p className="text-xs font-normal text-muted-foreground">{matchingAgents.length === 1 ? 'Single-handler view for the selected period.' : 'Roster-scoped handlers only; select a team card or handler above to narrow this table.'} Inbound answered is attributed volume. Individual answered / offered rate is unavailable, not 100%.</p></CardHeader><CardContent className="p-0"><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-y bg-muted/30 text-left text-xs text-muted-foreground"><th className="px-4 py-2.5 font-medium">Handler</th><th className="px-3 py-2.5 font-medium">Team</th><th className="px-3 py-2.5 text-right font-medium">Calls</th><th className="px-3 py-2.5 text-right font-medium">In / Out</th><th className="px-3 py-2.5 text-right font-medium">Attributed inbound answered</th><th className="px-3 py-2.5 text-right font-medium">Answered / offered</th><th className="px-3 py-2.5 text-right font-medium">Avg handle</th><th className="px-4 py-2.5 text-right font-medium">Change</th></tr></thead><tbody className="divide-y">{matchingAgents.map((agent: Agent) => <tr key={agent.agent} className="hover:bg-muted/20"><td className="px-4 py-3 font-medium">{agent.agent}</td><td className="px-3 py-3"><Badge variant="outline" className="font-normal">{agent.team}</Badge></td><td className="px-3 py-3 text-right tabular-nums">{agent.total.toLocaleString()}</td><td className="px-3 py-3 text-right text-muted-foreground tabular-nums">{agent.inbound} / {agent.outbound}</td><td className="px-3 py-3 text-right tabular-nums">{agent.answered.toLocaleString()}</td><td className="px-3 py-3 text-right font-medium" title={agent.denominatorReason}>{rateLabel(agent.answerRate)}</td><td className="px-3 py-3 text-right text-muted-foreground">{formatSeconds(agent.averageDurationSeconds)}</td><td className="px-4 py-3 text-right"><Change value={agent.totalChange} suffix=" calls" label={data.previousPeriodLabel} reason={comparisonReason} /></td></tr>)}{matchingAgents.length === 0 && <tr><td colSpan={8} className="px-4 py-9 text-center text-sm text-muted-foreground"><CheckCircle2 className="mx-auto mb-2 h-5 w-5 text-muted-foreground/60" />No calls recorded for the selected roster view.</td></tr>}</tbody></table></div></CardContent></Card>
  </section>;
}

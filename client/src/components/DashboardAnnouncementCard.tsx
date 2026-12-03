import { useMemo, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronUp, Link2, Megaphone, PartyPopper, Save, Settings2, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/_core/hooks/useAuth';
import { trpc } from '@/lib/trpc';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import { safeDashboardUpdateHref, type TeamUpdate } from '@shared/teamUpdates';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const updateDate = (value: number) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' }).format(new Date(value));

/** Shared team briefing on both dashboards; editing is restricted to Settings. */
export default function DashboardAnnouncementCard({ management = false }: { management?: boolean }) {
  const { user } = useAuth();
  const { impersonating, isImpersonating } = useImpersonation();
  const canManage = user?.role === 'admin' && !isImpersonating;
  const previewInput = { previewHandlerId: impersonating?.id ?? null };
  const utils = trpc.useUtils();
  const { data, isLoading, error } = trpc.announcements.getDashboardMessage.useQuery(previewInput, {
    enabled: !management || canManage, staleTime: 15_000, refetchInterval: 60_000, refetchOnWindowFocus: true,
  });
  const { data: birthdayData } = trpc.announcements.getBirthdayPreference.useQuery(previewInput, { enabled: !management, staleTime: 60_000 });
  const { data: announcements } = trpc.announcements.list.useQuery(undefined, { enabled: management && canManage, staleTime: 15_000 });
  const [editOpen, setEditOpen] = useState(false);
  const [birthdayOpen, setBirthdayOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [kind, setKind] = useState<'feature' | 'message'>('feature');
  const [actionLabel, setActionLabel] = useState('');
  const [actionHref, setActionHref] = useState('');
  const [month, setMonth] = useState(String(new Date().getMonth() + 1));
  const [day, setDay] = useState(String(new Date().getDate()));
  const [optedIn, setOptedIn] = useState(false);

  const refresh = () => { void utils.announcements.getDashboardMessage.invalidate(); void utils.announcements.list.invalidate(); };
  const saveAnnouncement = trpc.announcements.save.useMutation({
    onSuccess: (result) => {
      refresh();
      toast.success(result.endsAt ? 'Team update published for two business days' : 'Dashboard message saved');
      setEditOpen(false);
    },
    onError: (cause) => toast.error(cause.message),
  });
  const archiveAnnouncement = trpc.announcements.archive.useMutation({
    onSuccess: () => { refresh(); toast.success('Announcement archived'); },
    onError: (cause) => toast.error(cause.message),
  });
  const saveBirthday = trpc.announcements.setBirthdayPreference.useMutation({
    onSuccess: () => { void utils.announcements.getBirthdayPreference.invalidate(); void utils.announcements.getDashboardMessage.invalidate(); toast.success('Birthday preference saved'); setBirthdayOpen(false); },
    onError: (cause) => toast.error(cause.message),
  });

  const birthday = birthdayData?.preference ?? null;
  const current = data?.announcement ?? null;
  const fallback = data?.fallback ?? { title: 'Good morning, team', message: 'Start with the facts, document the decision, and keep the next step clear.' };
  const updates = useMemo(() => data?.teamUpdates?.items ?? [], [data?.teamUpdates]);
  const latest = data?.teamUpdates?.latest ?? null;
  const visible = latest ?? current ?? fallback;
  const visibleHref = safeDashboardUpdateHref(latest?.actionHref ?? current?.actionHref);
  const visibleLabel = latest?.actionLabel ?? current?.actionLabel;
  const recap = updates.filter(item => item.id !== latest?.id);
  const recapShown = expanded ? recap : recap.slice(0, 3);
  const birthdayNames = data?.birthdayNames ?? [];
  const upcomingBirthdays = data?.upcomingBirthdays ?? [];
  const greetingName = data?.viewer?.name?.split(' ')[0] || user?.name?.split(' ')[0] || 'team';

  const beginEdit = () => {
    setTitle(''); setMessage(''); setKind('feature'); setActionLabel('Open updated page'); setActionHref(''); setEditOpen(true);
  };
  const submitAnnouncement = () => {
    if (!canManage || !management) return;
    if (!title.trim() || !message.trim()) { toast.error('Add a title and message first'); return; }
    const href = actionHref.trim();
    if (kind === 'feature' && (!safeDashboardUpdateHref(href) || !actionLabel.trim())) { toast.error('Add a page link beginning with / and a button label'); return; }
    if (href && !safeDashboardUpdateHref(href)) { toast.error('Use a dashboard page link beginning with /'); return; }
    saveAnnouncement.mutate({ title: title.trim(), message: message.trim(), kind, actionLabel: actionLabel.trim() || null, actionHref: href || null, isActive: true });
  };
  const openBirthdayPreference = () => {
    setMonth(String(birthday?.birthMonth ?? new Date().getMonth() + 1)); setDay(String(birthday?.birthDay ?? new Date().getDate())); setOptedIn(Boolean(birthday?.isOptedIn)); setBirthdayOpen(true);
  };

  function updateCard(update: TeamUpdate) {
    const href = safeDashboardUpdateHref(update.actionHref);
    return <article key={update.id} data-team-update={update.id} className="min-w-0 rounded-lg border border-white/10 bg-white/[0.06] px-3 py-3">
      <time dateTime={new Date(update.publishedAt).toISOString()} className="text-[11px] font-medium text-slate-300">{updateDate(update.publishedAt)}</time>
      <h3 className="mt-1 text-sm font-semibold leading-5 text-white">{update.title}</h3>
      <p className="mt-1 text-xs leading-5 text-slate-200">{update.message}</p>
      {href && update.actionLabel && <a href={href} className="mt-2 inline-flex min-h-8 items-center gap-1.5 text-xs font-semibold text-[#ffb18e] underline underline-offset-2 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"><Link2 className="h-3.5 w-3.5 shrink-0" />{update.actionLabel}</a>}
    </article>;
  }

  if (management && !canManage) return <p className="text-sm text-muted-foreground">Team update publishing is available in Admin View only.</p>;

  return <Card aria-label={management ? 'Team update management' : 'Team updates and morning briefing'} className="overflow-hidden border-[#ff6221]/25 bg-gradient-to-r from-[#171b31] via-[#20284a] to-[#171b31] text-white shadow-md">
    <CardContent className="p-0">
      <div className="flex flex-col gap-3 px-5 py-4 md:flex-row md:items-start">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#ff6221] text-white shadow-sm">{latest || current?.kind === 'feature' ? <Megaphone className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}</div>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#ffb18e]">{isLoading ? 'Loading team updates…' : `Good morning, ${greetingName}`}</span>
            {isImpersonating && <Badge className="border-0 bg-sky-300/15 px-2 py-0 text-[10px] text-sky-100">Handler preview · {data?.viewer?.name ?? impersonating?.name}</Badge>}
            {latest && <Badge className="border-0 bg-[#ff6221]/20 px-2 py-0 text-[10px] text-[#ffd7c5]">Team update · {updateDate(latest.publishedAt)}</Badge>}
          </div>
          <h2 className="text-base font-semibold leading-6 text-white">{visible.title}</h2>
          <p className="mt-1 max-w-4xl text-sm leading-6 text-slate-200">{visible.message}</p>
          {error && <p role="status" className="mt-2 text-xs text-slate-300">Team updates are temporarily unavailable. Refresh to try again.</p>}
          {!management && <div className="mt-2 flex flex-wrap gap-2">
            {birthdayNames.length > 0 && <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-amber-100"><PartyPopper className="h-3.5 w-3.5 text-[#ffb18e]" />Happy birthday, {birthdayNames.join(' and ')}!</div>}
            {upcomingBirthdays.map(person => <div key={`${person.name}-${person.dateLabel}`} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-slate-100"><CalendarDays className="h-3.5 w-3.5 text-[#ffb18e]" />{person.name}'s birthday is {person.daysAway === 1 ? 'tomorrow' : `in ${person.daysAway} days`} ({person.dateLabel})</div>)}
          </div>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {visibleHref && visibleLabel && <a href={visibleHref} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-[#ff6221] px-3 text-xs font-semibold text-white hover:bg-[#e5541a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"><Link2 className="h-3.5 w-3.5" />{visibleLabel}</a>}
          {canManage && !management && <a href="/settings?tab=team-updates" className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-white/25 px-3 text-xs text-white hover:bg-white/10"><Settings2 className="h-3.5 w-3.5" />Manage updates</a>}
        </div>
      </div>

      {recap.length > 0 && <section aria-label="Current dashboard updates" className="border-t border-white/10 bg-black/10 px-5 py-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="text-sm font-semibold text-white">What’s new · Two business days</h2><p className="mt-0.5 text-xs text-slate-300">High-level improvements and direct links to the affected pages. Existing page permissions still apply.</p></div>
          <span className="text-xs text-slate-300">{updates.length} updates</span>
        </div>
        <div id={management ? 'managed-team-update-recap' : 'team-update-recap'} className="grid gap-3 lg:grid-cols-3">{recapShown.map(updateCard)}</div>
        {recap.length > 3 && <button type="button" aria-expanded={expanded} aria-controls={management ? 'managed-team-update-recap' : 'team-update-recap'} onClick={() => setExpanded(value => !value)} className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-md border border-white/20 px-3 text-xs font-semibold text-[#ffb18e] hover:bg-white/10">{expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}{expanded ? 'Show fewer updates' : `View all ${updates.length} updates`}</button>}
      </section>}

      {!management && <div className="flex flex-col gap-2 border-t border-white/10 bg-black/10 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        {!isImpersonating && birthdayData && !birthday?.isOptedIn && <p className="text-xs text-slate-300">Want a birthday shout-out? <button type="button" onClick={openBirthdayPreference} className="font-semibold text-[#ffb18e] underline underline-offset-2 hover:text-white">Share your month and day</button> — no birth year collected.</p>}
        <p className="text-xs leading-5 text-slate-300">{latest ? fallback.message : 'Highlights disappear after two company business days.'}</p>
      </div>}

      {birthdayOpen && !isImpersonating && !management && <div className="border-t border-white/10 bg-[#11182e] px-5 py-4">
        <div className="mb-3 flex items-center justify-between"><div><h3 className="text-sm font-semibold">Birthday recognition</h3><p className="text-xs text-slate-300">Only your month and day are stored. You can turn this off at any time.</p></div><Button aria-label="Close birthday preferences" type="button" variant="ghost" size="icon" className="h-7 w-7 text-slate-300 hover:text-white" onClick={() => setBirthdayOpen(false)}><X className="h-4 w-4" /></Button></div>
        <div className="flex flex-wrap items-end gap-3"><div className="flex items-center gap-2"><Switch checked={optedIn} onCheckedChange={setOptedIn} id="birthday-opt" /><Label htmlFor="birthday-opt" className="text-xs text-slate-100">Include me in birthday recognition</Label></div>
          {optedIn && <><label className="text-xs text-slate-200">Month<select value={month} onChange={event => setMonth(event.target.value)} className="ml-1 h-8 rounded border border-white/20 bg-white/10 px-2 text-xs text-white">{MONTHS.map((label, index) => <option key={label} value={index + 1} className="text-black">{label}</option>)}</select></label><label className="text-xs text-slate-200">Day<select value={day} onChange={event => setDay(event.target.value)} className="ml-1 h-8 rounded border border-white/20 bg-white/10 px-2 text-xs text-white">{Array.from({ length: 31 }, (_, index) => index + 1).map(value => <option key={value} value={value} className="text-black">{value}</option>)}</select></label></>}
          <Button type="button" size="sm" className="h-8 bg-[#ff6221] text-xs hover:bg-[#e5541a]" onClick={() => saveBirthday.mutate({ isOptedIn: optedIn, birthMonth: optedIn ? Number(month) : null, birthDay: optedIn ? Number(day) : null })} disabled={saveBirthday.isPending}>{saveBirthday.isPending ? 'Saving…' : 'Save preference'}</Button>
        </div>
      </div>}

      {management && canManage && <section aria-label="Publish a team update" className="border-t border-white/10 bg-[#11182e] px-5 py-4">
        <h2 className="text-base font-semibold text-white">Publish team updates</h2><p className="mt-1 text-xs leading-5 text-slate-300">Published product improvements appear with their release. Keep summaries to one or two sentences; feature highlights disappear after two company business days. Weekends and confirmed full-day company holidays are excluded.</p>
        {!editOpen && <Button type="button" size="sm" onClick={beginEdit} className="mt-3 bg-[#ff6221] text-xs hover:bg-[#e5541a]">Add team update</Button>}
        {editOpen && <form onSubmit={event => { event.preventDefault(); submitAnnouncement(); }} className="mt-4 space-y-3">
          <div className="grid gap-3 md:grid-cols-2"><div><Label htmlFor="announcement-title" className="text-xs text-slate-200">Title</Label><Input id="announcement-title" required maxLength={180} value={title} onChange={event => setTitle(event.target.value)} className="mt-1 h-9 border-white/20 bg-white/5 text-sm text-white" /></div>
            <div><Label htmlFor="announcement-kind" className="text-xs text-slate-200">Message type</Label><select id="announcement-kind" value={kind} onChange={event => setKind(event.target.value as 'feature' | 'message')} className="mt-1 h-9 w-full rounded-md border border-white/20 bg-white/5 px-2 text-sm text-white"><option value="feature" className="text-black">Team update · Two business days</option><option value="message" className="text-black">Morning message</option></select></div>
            <div className="md:col-span-2"><Label htmlFor="announcement-message" className="text-xs text-slate-200">Team-facing summary</Label><Textarea id="announcement-message" required maxLength={4000} value={message} onChange={event => setMessage(event.target.value)} placeholder="What changed, and what should the team do differently?" className="mt-1 min-h-20 border-white/20 bg-white/5 text-sm text-white" /></div>
            {kind === 'feature' && <><div><Label htmlFor="announcement-label" className="text-xs text-slate-200">Button label</Label><Input id="announcement-label" required maxLength={80} value={actionLabel} onChange={event => setActionLabel(event.target.value)} className="mt-1 h-9 border-white/20 bg-white/5 text-sm text-white" /></div><div><Label htmlFor="announcement-href" className="text-xs text-slate-200">Updated page link</Label><Input id="announcement-href" required maxLength={512} value={actionHref} onChange={event => setActionHref(event.target.value)} placeholder="/kb/metrocars-coi" className="mt-1 h-9 border-white/20 bg-white/5 text-sm text-white" /></div></>}
          </div>
          <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" size="sm" onClick={() => setEditOpen(false)} className="border-white/20 text-white">Cancel</Button><Button type="submit" size="sm" className="bg-[#ff6221] hover:bg-[#e5541a]" disabled={saveAnnouncement.isPending}><Save className="mr-1 h-3.5 w-3.5" />{saveAnnouncement.isPending ? 'Publishing…' : 'Publish team update'}</Button></div>
        </form>}
        {announcements && announcements.filter(item => item.kind === 'feature' && item.isActive).length > 0 && <div className="mt-5 space-y-2"><h3 className="text-xs font-semibold text-slate-200">Your active team announcements</h3>{announcements.filter(item => item.kind === 'feature' && item.isActive).map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/10 p-2 text-xs"><span className="min-w-0 break-words">{item.title}</span><Button type="button" size="sm" variant="outline" className="h-8 border-white/20 text-xs text-white" disabled={archiveAnnouncement.isPending} onClick={() => archiveAnnouncement.mutate({ id: item.id })}>Archive</Button></div>)}</div>}
      </section>}
    </CardContent>
  </Card>;
}

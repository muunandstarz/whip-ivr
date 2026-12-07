import { Fragment, useId, useState, type ReactNode } from 'react';
import { CalendarDays, Cake, ChevronDown, Megaphone, Pencil, Plus, Star, Trophy, UserPlus, X } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { useAuth } from '@/_core/hooks/useAuth';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import { safeDashboardUpdateHref } from '@shared/teamUpdates';
import { companyDateKey, companyDateLabel } from '@shared/companyCalendar';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import ClaimsDeskTimeOff from './ClaimsDeskTimeOff';
import { TeamMvpList, useAnnouncementClock } from './ClaimsDeskMvp';
import { isTeamMvpCurrent, teamMvpWinners } from '@shared/teamMvp';
import { toast } from 'sonner';
import type { DashboardAnnouncement } from '../../../drizzle/schema';
import './claimsDeskAnnouncements.css';

type Category = 'whats_new' | 'birthday' | 'holiday' | 'new_hire' | 'mvp' | 'daily';
const sections = [
  { key: 'whats_new' as Category, label: 'What’s new', icon: Megaphone, color: 'indigo' },
  { key: 'birthday' as Category, label: 'Birthdays', icon: Cake, color: 'pink' },
  { key: 'holiday' as Category, label: 'Company Holidays', icon: CalendarDays, color: 'amber' },
  { key: 'new_hire' as Category, label: 'New hire welcomes', icon: UserPlus, color: 'teal' },
  { key: 'mvp' as Category, label: 'Team MVP', icon: Trophy, color: 'violet' },
];
const updateDate = (ms: number) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' }).format(new Date(ms));

/** No CSS-only clipping: shortened copy always has an explicit full-source disclosure. */
function AnnouncementMessage({ message, title }: { message: string; title: string }) {
  const text = message.trim().replace(/\s+/g, ' ');
  const sentences = Array.from(new Intl.Segmenter('en-US', { granularity: 'sentence' }).segment(text), part => part.segment);
  let summary = sentences.slice(0, 2).join('').trim();
  if (summary.length > 240) {
    const bounded = summary.slice(0, 239);
    const wordEnd = bounded.lastIndexOf(' ');
    summary = `${bounded.slice(0, wordEnd > 160 ? wordEnd : 239).trimEnd()}…`;
  }
  const truncated = summary !== text;
  return <>
    <p className="cd-announcement-summary">{summary}</p>
    {truncated && <details className="cd-announcement-details"><summary aria-label={`Full announcement: ${title}`}>Read full announcement</summary><p className="cd-announcement-source">{message}</p></details>}
  </>;
}

function AnnouncementGroup({ section, count, defaultOpen, actions, children, highlighted = false, footer }: {
  section: typeof sections[number]; count: number; defaultOpen: boolean; actions?: ReactNode; children: ReactNode; highlighted?: boolean; footer?: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  const Icon = section.icon;
  return <section className={`cd-card cd-announcement-section cd-announcement-${section.key}${highlighted ? ' cd-mvp-section' : ''}${section.key === 'new_hire' && count > 0 ? ' cd-welcome-section' : ''}`} aria-label={section.label}>
    <header><span className={`cd-icon-tile cd-${section.color}`}><Icon size={17} aria-hidden="true" /></span>
      <h3><button type="button" className="cd-announcement-toggle" aria-expanded={open} aria-controls={contentId} onClick={() => setOpen(value => !value)}><span>{section.label}</span><span className="cd-announcement-count">{count}<span className="sr-only"> items</span></span><ChevronDown size={14} aria-hidden="true" /></button></h3>{actions}
    </header>
    <div id={contentId} hidden={!open} className="cd-announcement-group-content">{children}</div>
    {footer}
  </section>;
}

export default function ClaimsDeskAnnouncements() {
  const { user } = useAuth();
  const { impersonating, isImpersonating } = useImpersonation();
  // Never mount the protected list hook in Handler View or for ordinary users.
  // Remounting on viewer changes also discards an open native-admin editor.
  const key = `${user?.id ?? 'signed-out'}:${isImpersonating ? impersonating?.id : 'native'}`;
  return user?.role === 'admin' && !isImpersonating ? <NativeAdminAnnouncements key={key} /> : <AnnouncementsFeed key={key} />;
}

function NativeAdminAnnouncements() {
  const list = trpc.announcements.list.useQuery(undefined, { staleTime: 15000, refetchOnMount: 'always', retry: false });
  return <AnnouncementsFeed adminList={list.error ? undefined : list.data} listUnavailable={!!list.error} />;
}

function AnnouncementsFeed({ adminList, listUnavailable = false }: { adminList?: DashboardAnnouncement[]; listUnavailable?: boolean }) {
  const { user } = useAuth();
  const { impersonating, isImpersonating } = useImpersonation();
  const canManage = user?.role === 'admin' && !isImpersonating;
  const input = { previewHandlerId: isImpersonating ? impersonating?.id ?? null : null };
  const utils = trpc.useUtils();
  const query = trpc.announcements.getDashboardMessage.useQuery(input, { enabled: !!user, staleTime: 15000, refetchInterval: 60000, refetchOnWindowFocus: true, refetchOnMount: 'always' });
  const prefs = trpc.announcements.getBirthdayPreference.useQuery(input, { enabled: !!user, staleTime: 60000, refetchOnMount: 'always' });
  const [expanded, setExpanded] = useState(false);
  const [editor, setEditor] = useState(false);
  const [id, setId] = useState<number>();
  const [category, setCategory] = useState<Category>('whats_new');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [href, setHref] = useState('');
  const [actionLabel, setActionLabel] = useState('');
  const [publicationWindow, setPublicationWindow] = useState<{ startsAt: Date | null; endsAt: Date | null }>();
  const [birthdayEditor, setBirthdayEditor] = useState(false);
  const [month, setMonth] = useState('1');
  const [day, setDay] = useState('1');
  const [optedIn, setOptedIn] = useState(false);
  const updatesId = useId();
  const refresh = () => { void utils.announcements.getDashboardMessage.invalidate(); void utils.announcements.list.invalidate(); };
  const save = trpc.announcements.save.useMutation({ onSuccess: () => { refresh(); setEditor(false); toast.success('Announcement saved'); }, onError: e => toast.error(e.message) });
  const archive = trpc.announcements.archive.useMutation({ onSuccess: () => { refresh(); toast.success('Announcement removed from the feed'); }, onError: e => toast.error(e.message) });
  const birthdaySave = trpc.announcements.setBirthdayPreference.useMutation({ onSuccess: () => { void utils.announcements.getBirthdayPreference.invalidate(); refresh(); setBirthdayEditor(false); }, onError: e => toast.error(e.message) });
  const data = query.error || !user ? undefined : query.data;
  const now = useAnnouncementClock(data?.activeAnnouncements ?? []);
  const active = (data?.activeAnnouncements ?? []).filter(item => item.category === 'mvp'
    ? isTeamMvpCurrent(item, now)
    : item.category !== 'birthday' || item.isActive && new Date(item.startsAt ?? item.createdAt) <= now && (!item.endsAt || new Date(item.endsAt) >= now));
  // The feed owns the two-business-day eligibility window; there is no old recap.
  const updates = data?.teamUpdates?.items ?? [];
  const hasMvp = active.some(item => teamMvpWinners(item, now).length > 0);
  const priorityWelcome = data?.newHireWelcomes.some(item => item.priority === true) ?? false;
  const orderedSections = [
    ...(priorityWelcome ? sections.filter(section => section.key === 'new_hire') : []),
    ...(hasMvp ? sections.filter(section => section.key === 'mvp') : []),
    ...sections.filter(section => !(priorityWelcome && section.key === 'new_hire') && !(hasMvp && section.key === 'mvp')),
  ];
  // Only the native-admin list supplies genuine editable IDs for manual updates.
  const manualByUpdateId = new Map((adminList ?? []).filter(a => a.isActive && !a.isAutomated).map(a => [`announcement:${a.id}`, a]));
  const openEditor = (key: Category, item?: typeof active[number]) => {
    setPublicationWindow(item ? { startsAt: item.startsAt ?? item.createdAt, endsAt: item.endsAt } : undefined);
    setId(item?.id); setCategory(key); setTitle(item?.title ?? ''); setMessage(item?.message ?? ''); setHref(item?.actionHref ?? ''); setActionLabel(item?.actionLabel ?? 'Open updated page'); setEditor(true);
  };
  const editActions = (item: typeof active[number]) => canManage && <div className="cd-announcement-actions"><button type="button" aria-label={`Edit ${item.title}`} onClick={() => openEditor(item.category ?? 'whats_new', item)}><Pencil size={13} />Edit</button><button type="button" aria-label={`Remove ${item.title}`} disabled={archive.isPending} onClick={() => archive.mutate({ id: item.id })}><X size={13} />Remove</button></div>;
  const itemContent = (item: typeof active[number]) => <article key={item.id} className="cd-announcement-item"><time>{updateDate(new Date(item.startsAt ?? item.createdAt).getTime())}</time><h3>{item.title}</h3><AnnouncementMessage message={item.message} title={item.title} />{safeDashboardUpdateHref(item.actionHref) && <a href={safeDashboardUpdateHref(item.actionHref)!}>{item.actionLabel || 'Open page'}</a>}{editActions(item)}</article>;
  const preference = prefs.data?.preference;
  const holidays = data?.companyHolidays;
  const today = holidays?.today ?? companyDateKey(new Date());
  const futureHolidays = holidays?.all.filter(item => item.date >= today) ?? [];
  const upcomingHolidays = holidays?.upcoming.filter(item => item.date >= today) ?? [];
  const birthdayPreferences = !isImpersonating && prefs.data && <button type="button" className="cd-text-button cd-birthday-preferences" onClick={() => { setMonth(String(preference?.birthMonth ?? 1)); setDay(String(preference?.birthDay ?? 1)); setOptedIn(Boolean(preference?.isOptedIn)); setBirthdayEditor(true); }}>{preference?.isOptedIn ? 'Birthday preferences' : 'Share your birthday (optional)'}</button>;
  // Reuse genuine one-day notices and opted-in names; no inserts or inferred consent.
  const todayBirthdayNotices = active.filter(item => item.category === 'birthday' && companyDateKey(new Date(item.startsAt ?? item.createdAt)) === companyDateKey(now));
  const todayBirthdayIds = new Set(todayBirthdayNotices.map(item => item.id));
  return <aside className="cd-announcements cd-compact-announcements" aria-label="Announcements">
    <div className="cd-section-header"><h2>Announcements</h2>{canManage && <button type="button" className="cd-icon-button" aria-label="Add announcement" onClick={() => openEditor('whats_new')}><Plus size={18} /></button>}</div>
    {(todayBirthdayNotices.length > 0 || !!data?.birthdayNames.length) && <section className="cd-today-birthdays" aria-label="Today’s birthdays"><div className="cd-celebration-label"><Cake size={16} aria-hidden="true" /><strong>Celebrating today</strong><Star size={12} aria-hidden="true" /></div>{data?.birthdayNames.map((name, index) => <p className="cd-birthday-chip" key={`${name}-${index}`}>Happy birthday, {name}!</p>)}{todayBirthdayNotices.map(itemContent)}</section>}
    {query.error && <div className="cd-card cd-notice" role="status">Announcements could not load. <button onClick={() => query.refetch()}>Try again</button></div>}
    {listUnavailable && <p className="cd-small" role="status">Update editing is unavailable until the admin announcement list loads.</p>}
    {orderedSections.map(section => {
      const { key, label } = section;
      const items = active.filter(a => (a.category ?? 'whats_new') === key && (key !== 'whats_new' || a.kind !== 'feature'));
      const birthdayCount = (data?.birthdayNames.length ?? 0) + (data?.upcomingBirthdays.length ?? 0);
      const count = items.reduce((total, item) => total + (key === 'mvp' ? teamMvpWinners(item, now).length || 1 : 1), 0) + (key === 'whats_new' ? updates.length : key === 'birthday' ? birthdayCount : key === 'holiday' ? futureHolidays.length : key === 'new_hire' ? data?.newHireWelcomes.length ?? 0 : 0);
      return <Fragment key={key}><AnnouncementGroup section={section} count={count} defaultOpen={key !== 'birthday'} highlighted={key === 'mvp' && hasMvp} footer={key === 'birthday' ? birthdayPreferences : undefined} actions={canManage && <button type="button" className="cd-icon-button" aria-label={`Add ${label} announcement`} onClick={() => openEditor(key)}><Plus size={15} /></button>}>
        {key === 'whats_new' && <>
          <p className="cd-small">Feature highlights · 2 business days</p>
          <div id={updatesId}>
            {(expanded ? updates : updates.slice(0, 2)).map(update => <article key={update.id} data-team-update={update.id} className="cd-announcement-item"><time>{updateDate(update.publishedAt)}</time><h3>{update.title}</h3><AnnouncementMessage message={update.message} title={update.title} />{safeDashboardUpdateHref(update.actionHref) && <a href={safeDashboardUpdateHref(update.actionHref)!}>{update.actionLabel || 'Open updated page'}</a>}{update.source === 'announcement' && (() => { const item = manualByUpdateId.get(update.id); return item ? editActions(item) : null; })()}</article>)}
            {(expanded ? items : items.slice(0, Math.max(0, 2 - updates.length))).map(itemContent)}
          </div>
          {updates.length + items.length > 2 && <button type="button" className="cd-text-button" aria-expanded={expanded} aria-controls={updatesId} onClick={() => setExpanded(value => !value)}>{expanded ? 'Show fewer updates' : `More updates (${updates.length + items.length - 2})`}</button>}
        </>}
        {key === 'birthday' && <>{(todayBirthdayNotices.length > 0 || !!data?.birthdayNames.length) && <p className="cd-small">Today’s celebrations are shown above.</p>}{data?.upcomingBirthdays.map((p, index) => <p className="cd-small" key={`${p.name}-${p.dateLabel}-${index}`}>Remember to wish {p.name} happy birthday · {p.dateLabel}{p.daysAway === 1 ? ' · tomorrow' : ''}</p>)}</>}
        {key === 'holiday' && holidays && <>
          <div aria-label="Featured company dates in the next 14 days">
            <p className="cd-small">Today + next 14 days · company dates</p>
            {upcomingHolidays.map(item => <p key={item.date} className="cd-small"><time dateTime={item.date}>{companyDateLabel(item.date)}</time> · {item.name}{item.kind === 'early_closure' ? ' · time not supplied' : ''}</p>)}
            {!upcomingHolidays.length && <p className="cd-small">{futureHolidays[0] ? <>Next scheduled: <time dateTime={futureHolidays[0].date}>{companyDateLabel(futureHolidays[0].date)}, {holidays.year}</time> · {futureHolidays[0].name}{futureHolidays[0].kind === 'early_closure' ? ' · time not supplied' : ''}</> : 'No further dates in the supplied 2026 schedule.'}</p>}
          </div>
          <details className="cd-announcement-details cd-company-schedule"><summary>Full company schedule ({futureHolidays.length} remaining)</summary>
            <p className="cd-small">Provided 2026 dates only · today and future</p>
            <ul aria-label="Full 2026 company schedule">{futureHolidays.map(item => <li key={item.date} data-company-date={item.date}><time dateTime={item.date}>{companyDateLabel(item.date)}, {holidays.year}</time> · {item.name}{item.kind === 'early_closure' ? ' · time not supplied' : ''}</li>)}</ul>
            {!futureHolidays.length && <p className="cd-small">No remaining supplied dates.</p>}
          </details>
          <details className="cd-announcement-details"><summary>Schedule scope &amp; hours</summary><p className="cd-small">{holidays.earlyClosureNote}</p><p className="cd-small">{holidays.sourceNote}</p></details>
        </>}
        {key === 'new_hire' && <div className="cd-welcome-list">{data?.newHireWelcomes.map(item => <article className="cd-welcome-chip" key={item.name}><Star className="cd-welcome-star" size={19} aria-hidden="true" /><div><h3>{item.phase === 'upcoming' ? `Joining soon: ${item.name}` : `Welcome, ${item.name}!`}</h3><p>{item.role} · {item.phase === 'upcoming' ? 'Starts' : 'Started'} <time dateTime={item.startDate}>{companyDateLabel(item.startDate)}, {item.startDate.slice(0, 4)}</time></p></div></article>)}</div>}
        {key !== 'whats_new' && items.filter(item => !todayBirthdayIds.has(item.id)).map(item => {
          const winners = key === 'mvp' ? teamMvpWinners(item, now) : [];
          return winners.length ? <TeamMvpList key={item.id} winners={winners} actions={editActions(item)} /> : itemContent(item);
        })}
        {!query.isLoading && !count && <p className="cd-small">{key === 'birthday' ? 'No birthdays announced today.' : key === 'holiday' && holidays ? null : 'No announcements posted.'}</p>}
      </AnnouncementGroup>{key === 'holiday' && <ClaimsDeskTimeOff feed={data?.plannedTimeOff} />}</Fragment>;
    })}
    <Dialog open={editor && canManage} onOpenChange={setEditor}><DialogContent className="claims-desk"><DialogHeader><DialogTitle>{id ? 'Edit announcement' : 'Add announcement'}</DialogTitle><DialogDescription>Visible to the team. Removing archives the announcement without deleting its data. Editing keeps its original publication window. Feature highlights appear for 2 business days. Do not post medical or private absence reasons.</DialogDescription></DialogHeader><form className="cd-editor" onSubmit={e => { e.preventDefault(); if (!canManage) return; if (href && !safeDashboardUpdateHref(href)) { toast.error('Use an internal page link beginning with /.'); return; } save.mutate({ id, title, message, category, kind: category === 'whats_new' ? 'feature' : 'message', actionHref: href || null, actionLabel: actionLabel || null, isActive: true, ...publicationWindow }); }}><label>Category<select value={category} onChange={e => setCategory(e.target.value as Category)}>{sections.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label><label>Title<input required maxLength={180} value={title} onChange={e => setTitle(e.target.value)} /></label><label>Message<textarea required maxLength={4000} value={message} onChange={e => setMessage(e.target.value)} /></label><label>Page link (optional)<input value={href} maxLength={512} placeholder="/intake" onChange={e => setHref(e.target.value)} /></label>{href && <label>Link label<input value={actionLabel} maxLength={80} onChange={e => setActionLabel(e.target.value)} /></label>}<div className="cd-editor-actions"><button type="button" className="cd-button" onClick={() => setEditor(false)}>Cancel</button><button type="submit" className="cd-button cd-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save announcement'}</button></div></form></DialogContent></Dialog>
    <Dialog open={birthdayEditor && !isImpersonating} onOpenChange={setBirthdayEditor}><DialogContent className="claims-desk"><DialogHeader><DialogTitle>Birthday recognition</DialogTitle><DialogDescription>Optional month and day only; no birth year is collected.</DialogDescription></DialogHeader><form className="cd-editor" onSubmit={e => { e.preventDefault(); birthdaySave.mutate({ isOptedIn: optedIn, birthMonth: optedIn ? Number(month) : null, birthDay: optedIn ? Number(day) : null }); }}><label><input type="checkbox" checked={optedIn} onChange={e => setOptedIn(e.target.checked)} />Include me in birthday recognition</label>{optedIn && <><label>Month<input type="number" min={1} max={12} required value={month} onChange={e => setMonth(e.target.value)} /></label><label>Day<input type="number" min={1} max={31} required value={day} onChange={e => setDay(e.target.value)} /></label></>}<button className="cd-button cd-primary" disabled={birthdaySave.isPending}>Save preference</button></form></DialogContent></Dialog>
  </aside>;
}

import { Fragment, useState } from 'react';
import { CalendarDays, Cake, Megaphone, Pencil, Plus, Trophy, UserPlus, X } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { useAuth } from '@/_core/hooks/useAuth';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import { safeDashboardUpdateHref } from '@shared/teamUpdates';
import { companyDateKey, companyDateLabel } from '@shared/companyCalendar';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import ClaimsDeskTimeOff from './ClaimsDeskTimeOff';
import { TeamMvpList } from './ClaimsDeskMvp';
import { teamMvpWinners } from '@shared/teamMvp';
import { toast } from 'sonner';
import type { DashboardAnnouncement } from '../../../drizzle/schema';

type Category = 'whats_new' | 'birthday' | 'holiday' | 'new_hire' | 'mvp' | 'daily';
const sections = [
  { key: 'whats_new' as Category, label: 'What’s new', icon: Megaphone, color: 'indigo' },
  { key: 'birthday' as Category, label: 'Birthdays', icon: Cake, color: 'pink' },
  { key: 'holiday' as Category, label: 'Company Holidays', icon: CalendarDays, color: 'amber' },
  { key: 'new_hire' as Category, label: 'New hire welcomes', icon: UserPlus, color: 'teal' },
  { key: 'mvp' as Category, label: 'Team MVP', icon: Trophy, color: 'violet' },
];
const updateDate = (ms: number) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' }).format(new Date(ms));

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
  const refresh = () => { void utils.announcements.getDashboardMessage.invalidate(); void utils.announcements.list.invalidate(); };
  const save = trpc.announcements.save.useMutation({ onSuccess: () => { refresh(); setEditor(false); toast.success('Announcement saved'); }, onError: e => toast.error(e.message) });
  const archive = trpc.announcements.archive.useMutation({ onSuccess: () => { refresh(); toast.success('Announcement removed from the feed'); }, onError: e => toast.error(e.message) });
  const birthdaySave = trpc.announcements.setBirthdayPreference.useMutation({ onSuccess: () => { void utils.announcements.getBirthdayPreference.invalidate(); refresh(); setBirthdayEditor(false); }, onError: e => toast.error(e.message) });
  const data = query.error ? undefined : query.data;
  const active = data?.activeAnnouncements ?? [];
  const updates = data?.teamUpdates?.items ?? [];
  const hasMvp = active.some(item => teamMvpWinners(item).length > 0);
  const orderedSections = hasMvp ? [...sections.filter(section => section.key === 'mvp'), ...sections.filter(section => section.key !== 'mvp')] : sections;
  // Expired highlights remain in the weekly recap. The public active list does
  // not contain them; only the native-admin list supplies genuine editable IDs.
  const manualByUpdateId = new Map((adminList ?? []).filter(a => a.isActive && !a.isAutomated).map(a => [`announcement:${a.id}`, a]));
  const openEditor = (key: Category, item?: typeof active[number]) => {
    setPublicationWindow(item ? { startsAt: item.startsAt ?? item.createdAt, endsAt: item.endsAt } : undefined);
    setId(item?.id); setCategory(key); setTitle(item?.title ?? ''); setMessage(item?.message ?? ''); setHref(item?.actionHref ?? ''); setActionLabel(item?.actionLabel ?? 'Open updated page'); setEditor(true);
  };
  const editActions = (item: typeof active[number]) => canManage && <div className="cd-announcement-actions"><button type="button" aria-label={`Edit ${item.title}`} onClick={() => openEditor(item.category ?? 'whats_new', item)}><Pencil size={13} />Edit</button><button type="button" aria-label={`Remove ${item.title}`} disabled={archive.isPending} onClick={() => archive.mutate({ id: item.id })}><X size={13} />Remove</button></div>;
  const itemContent = (item: typeof active[number]) => <article key={item.id} className="cd-announcement-item"><time>{updateDate(new Date(item.startsAt ?? item.createdAt).getTime())}</time><h3>{item.title}</h3><p>{item.message}</p>{safeDashboardUpdateHref(item.actionHref) && <a href={safeDashboardUpdateHref(item.actionHref)!}>{item.actionLabel || 'Open page'}</a>}{editActions(item)}</article>;
  const preference = prefs.data?.preference;
  return <aside className="cd-announcements" aria-label="Announcements">
    <div className="cd-section-header"><h2>Announcements</h2>{canManage && <button type="button" className="cd-icon-button" aria-label="Add announcement" onClick={() => openEditor('whats_new')}><Plus size={18} /></button>}</div>
    {query.error && <div className="cd-card cd-notice" role="status">Announcements could not load. <button onClick={() => query.refetch()}>Try again</button></div>}
    {listUnavailable && <p className="cd-small" role="status">Recap editing is unavailable until the admin announcement list loads.</p>}
    {orderedSections.map(({ key, label, icon: Icon, color }) => {
      const items = active.filter(a => (a.category ?? 'whats_new') === key && (key !== 'whats_new' || a.kind !== 'feature'));
      return <Fragment key={key}><section className={`cd-card cd-announcement-section ${key === 'mvp' && hasMvp ? 'cd-mvp-section' : ''}`} aria-label={label}><header><span className={`cd-icon-tile cd-${color}`}><Icon size={17} /></span><h3>{label}</h3>{canManage && <button type="button" className="cd-icon-button" aria-label={`Add ${label} announcement`} onClick={() => openEditor(key)}><Plus size={15} /></button>}</header>
        {key === 'whats_new' && <><p className="cd-small">Weekly updates · Major launches stay 30 days</p>{(expanded ? updates : updates.slice(0, 3)).map(update => <article key={update.id} data-team-update={update.id} className="cd-announcement-item"><time>{updateDate(update.publishedAt)}</time>{data?.teamUpdates?.latest?.id === update.id && <span className="cd-tag cd-fresh">New · 48 hr highlight</span>}{update.importance === 'major' && <span className="cd-tag">Major launch · 30 days</span>}<h3>{update.title}</h3><p>{update.message}</p>{safeDashboardUpdateHref(update.actionHref) && <a href={safeDashboardUpdateHref(update.actionHref)!}>{update.actionLabel || 'Open updated page'}</a>}{update.source === 'announcement' && (() => { const item = manualByUpdateId.get(update.id); return item ? editActions(item) : null; })()}</article>)}{updates.length > 3 && <button type="button" className="cd-text-button" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>{expanded ? 'Show fewer updates' : `View all ${updates.length} updates`}</button>}</>}
        {key === 'birthday' && <>{data?.birthdayNames.map((name, index) => <p key={`${name}-${index}`}>Remember to wish {name} happy birthday · today</p>)}{data?.upcomingBirthdays.map((p, index) => <p key={`${p.name}-${p.dateLabel}-${index}`}>Remember to wish {p.name} happy birthday · {p.dateLabel}{p.daysAway === 1 ? ' · tomorrow' : ''}</p>)}{!isImpersonating && prefs.data && <button type="button" className="cd-text-button" onClick={() => { setMonth(String(preference?.birthMonth ?? 1)); setDay(String(preference?.birthDay ?? 1)); setOptedIn(Boolean(preference?.isOptedIn)); setBirthdayEditor(true); }}>{preference?.isOptedIn ? 'Birthday preferences' : 'Share your birthday (optional)'}</button>}</>}
        {key === 'holiday' && data?.companyHolidays && <>
          <div aria-label="Featured company dates in the next 14 days">
            <p className="cd-small">Today and the next 14 days · confirmed company schedule</p>
            {data.companyHolidays.upcoming.map(item => <p key={item.date} className="cd-small"><time dateTime={item.date}>{companyDateLabel(item.date)}</time> · {item.name}{item.kind === 'early_closure' ? ' · time not supplied' : ''}</p>)}
            {!data.companyHolidays.upcoming.length && <p className="cd-small">No confirmed company holidays or early closures in the next 14 days.</p>}
          </div>
          <h4 className="mt-3 text-xs font-semibold">Full 2026 company schedule</h4>
          <ul aria-label="Full 2026 company schedule" className="mt-2 space-y-2">
            {data.companyHolidays.all.map(item => {
              const past = item.date < (data.companyHolidays.today ?? companyDateKey(new Date()));
              return <li key={item.date} data-company-date={item.date} data-past={past ? 'true' : 'false'} className={`text-xs leading-relaxed ${past ? 'text-muted-foreground' : 'text-foreground'}`}>
                <span className={past ? 'line-through' : undefined}><time dateTime={item.date}>{companyDateLabel(item.date)}, 2026</time> · {item.name}{item.kind === 'early_closure' ? ' · time not supplied' : ''}</span>{past && <span className="sr-only"> · Past company date</span>}
              </li>;
            })}
          </ul>
          <p className="cd-small">{data.companyHolidays.earlyClosureNote}</p><p className="cd-small">{data.companyHolidays.sourceNote}</p>
        </>}
        {key === 'new_hire' && data?.newHireWelcomes.map(item => <article className="cd-announcement-item" key={item.name}><h3>{item.phase === 'upcoming' ? `Joining soon: ${item.name}` : `Welcome, ${item.name}!`}</h3>{item.phase === 'upcoming' && <p>Scheduled / upcoming welcome</p>}<p>{item.role} · {item.phase === 'upcoming' ? 'Starts' : 'Started'} <time dateTime={item.startDate}>{companyDateLabel(item.startDate)}, 2026</time></p>{item.phase === 'first_week' && <p>Help us welcome {item.name} during their first week.</p>}</article>)}
        {items.map(item => {
          const winners = key === 'mvp' ? teamMvpWinners(item) : [];
          return winners.length ? <TeamMvpList key={item.id} winners={winners} actions={editActions(item)} /> : itemContent(item);
        })}
        {!query.isLoading && !items.length && (key === 'whats_new' ? !updates.length : key === 'birthday' ? !data?.birthdayNames.length && !data?.upcomingBirthdays.length : key === 'holiday' ? !data?.companyHolidays : key === 'new_hire' ? !data?.newHireWelcomes.length : true) && <p className="cd-small">{key === 'birthday' ? 'No birthdays announced today.' : 'No announcements posted.'}</p>}
      </section>{key === 'holiday' && <ClaimsDeskTimeOff feed={data?.plannedTimeOff} />}</Fragment>;
    })}
    {data?.fallback.message && <section className="cd-card cd-daily"><h3>Today’s focus</h3><p>{data.fallback.message}</p></section>}
    <Dialog open={editor && canManage} onOpenChange={setEditor}><DialogContent className="claims-desk"><DialogHeader><DialogTitle>{id ? 'Edit announcement' : 'Add announcement'}</DialogTitle><DialogDescription>Visible to the team. Removing archives the announcement without deleting its data. Editing keeps its original publication window. Ordinary notices last up to 7 days; feature highlights last 48 hours with a weekly recap. Do not post medical or private absence reasons.</DialogDescription></DialogHeader><form className="cd-editor" onSubmit={e => { e.preventDefault(); if (!canManage) return; if (href && !safeDashboardUpdateHref(href)) { toast.error('Use an internal page link beginning with /.'); return; } save.mutate({ id, title, message, category, kind: category === 'whats_new' ? 'feature' : 'message', actionHref: href || null, actionLabel: actionLabel || null, isActive: true, ...publicationWindow }); }}><label>Category<select value={category} onChange={e => setCategory(e.target.value as Category)}>{sections.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label><label>Title<input required maxLength={180} value={title} onChange={e => setTitle(e.target.value)} /></label><label>Message<textarea required maxLength={4000} value={message} onChange={e => setMessage(e.target.value)} /></label><label>Page link (optional)<input value={href} maxLength={512} placeholder="/intake" onChange={e => setHref(e.target.value)} /></label>{href && <label>Link label<input value={actionLabel} maxLength={80} onChange={e => setActionLabel(e.target.value)} /></label>}<div className="cd-editor-actions"><button type="button" className="cd-button" onClick={() => setEditor(false)}>Cancel</button><button type="submit" className="cd-button cd-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save announcement'}</button></div></form></DialogContent></Dialog>
    <Dialog open={birthdayEditor && !isImpersonating} onOpenChange={setBirthdayEditor}><DialogContent className="claims-desk"><DialogHeader><DialogTitle>Birthday recognition</DialogTitle><DialogDescription>Optional month and day only; no birth year is collected.</DialogDescription></DialogHeader><form className="cd-editor" onSubmit={e => { e.preventDefault(); birthdaySave.mutate({ isOptedIn: optedIn, birthMonth: optedIn ? Number(month) : null, birthDay: optedIn ? Number(day) : null }); }}><label><input type="checkbox" checked={optedIn} onChange={e => setOptedIn(e.target.checked)} />Include me in birthday recognition</label>{optedIn && <><label>Month<input type="number" min={1} max={12} required value={month} onChange={e => setMonth(e.target.value)} /></label><label>Day<input type="number" min={1} max={31} required value={day} onChange={e => setDay(e.target.value)} /></label></>}<button className="cd-button cd-primary" disabled={birthdaySave.isPending}>Save preference</button></form></DialogContent></Dialog>
  </aside>;
}

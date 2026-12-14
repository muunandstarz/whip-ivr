import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { TEAM_RELEASE_NOTES } from '../shared/teamReleaseNotes';
import { buildTeamUpdates, safeDashboardUpdateHref } from '../shared/teamUpdates';
import { companyBusinessDaysAfter } from '../shared/companyBusinessTime';

const app = readFileSync(new URL('../client/src/App.tsx', import.meta.url), 'utf8');
const docgen = readFileSync(new URL('../client/src/pages/DocGenerator.tsx', import.meta.url), 'utf8');

describe('team-facing published release catalogue', () => {
  it.each([
    ['release-klutch-download-recovery-20261214', '2026-12-14T16:29:00Z', '/kb/klutch-policy-documents', 'persistent refresh guidance', 'check the Policy register before repeating a recorded output'],
    ['release-tl-notice-letters-20261214', '2026-12-14T16:10:00Z', '/doc-generator?tab=tl-notice-letters', 'nine state templates', 'handler notes are never included in recipient letters'],
    ['release-claims-startup-brand-20261211', '2026-12-12T00:22:00Z', '/', 'instead of briefly showing AvowPrint', 'Permissions and the separate company AvowPrint workspace remain unchanged'],
    ['release-avowprint-claims-word-20261210', '2026-12-10T23:31:00Z', '/avowprint', 'older Word .doc files as well as .docx', 'review the converted PDF before sending'],
    ['release-avowprint-fields-first-20261210', '2026-12-10T19:37:00Z', '/avowprint', 'opens Place Fields, not Review PDF', 'early previews remain available with unfinished contacts'],
    ['release-avowprint-internal-pdf-20261210', '2026-12-10T19:32:00Z', '/avowprint', 'original upload remains unchanged', 'previously signed'],
    ['release-klutch-optional-msrp-20261210', '2026-12-10T19:31:59Z', '/kb/klutch-policy-documents', 'Leave Base MSRP blank to issue', 'previously issued documents remain unchanged'],
    ['release-avowprint-static-links-20261210', '2026-12-10T16:55:00Z', '/avowprint', 'retaining the original upload', 'signed, encrypted or active'],
    ['release-claims-opening-20261210', '2026-12-10T16:58:00Z', '/', 'Private content still waits for verified access', 'without changing your files or permissions'],
  ])('dates and links the scoped Claims fix %s with normal expiry', (id, time, href, benefit, boundary) => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === id)!;
    expect(note.publishedAt).toBe(Date.parse(time)); expect(note.actionHref).toBe(href);
    expect(note.message).toContain(benefit); expect(note.message).toContain(boundary);
    expect(note.message).not.toMatch(/instant|production timing|checkpoint|vitest/i);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).items).toEqual([note]);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).items).toEqual([]);
  });
  it('dates and links the native email, Total Loss subject and in-document signing updates', () => {
    const ids = ['release-avowprint-inline-signing-20261208', 'release-tl-file-subject-20261208', 'release-avowprint-branded-emails-20261208'];
    const notes = ids.map(id => TEAM_RELEASE_NOTES.find(note => note.id === id)!);
    expect(notes.map(note => note.actionHref)).toEqual(['/avowprint', '/doc-generator?tab=tl-settlement', '/avowprint']);
    expect(notes.map(note => note.publishedAt)).toEqual(['2026-12-09T01:28:00Z', '2026-12-09T01:27:59Z', '2026-12-09T01:27:58Z'].map(Date.parse));
    expect(notes[0].message).toContain('see it in place');
    expect(notes[0].message).toContain('final review');
    expect(notes[1].message).toContain('full claim number');
    expect(notes[1].message).toContain('actual signing-email subject');
    expect(notes[2].message).toContain('final signed PDF attached');
    const feed = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-09T01:28:00Z'));
    expect(feed.items.slice(0, 3).map(note => note.id)).toEqual(ids);
    for (const note of notes) {
      const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
      expect(buildTeamUpdates([note], [], new Date(cutoff)).items).toEqual([note]);
      expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).items).toEqual([]);
    }
  });

  it('dates and links the rebuilt multi-vehicle Klutch form with the normal two-business-day cutoff', () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === 'release-klutch-multi-vehicle-model-20261208')!;
    expect(note.publishedAt).toBe(Date.parse('2026-12-08T23:24:00Z'));
    expect(note.actionHref).toBe('/kb/klutch-policy-documents');
    expect(note.message).toContain('MCL or Sunbeam'); expect(note.message).toContain('optional MSRP');
    expect(note.message).toContain('saved issued terms retain their original facts');
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).items).toEqual([note]);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).items).toEqual([]);
  });

  it('has unique stable IDs, valid dates and a concise linked summary for each change', () => {
    expect(new Set(TEAM_RELEASE_NOTES.map(note => note.id)).size).toBe(TEAM_RELEASE_NOTES.length);
    for (const note of TEAM_RELEASE_NOTES) {
      expect(note.source).toBe('release');
      expect(Number.isFinite(note.publishedAt)).toBe(true);
      expect(note.title.length).toBeGreaterThan(5);
      expect(note.title.length).toBeLessThanOrEqual(180);
      expect(note.message.length).toBeLessThan(600);
      expect(note.actionLabel).toBeTruthy();
      expect(safeDashboardUpdateHref(note.actionHref)).toBe(note.actionHref);
    }
  });
  it('points every note to a registered route, including the actual Insurance Direct tab', () => {
    for (const note of TEAM_RELEASE_NOTES) {
      const url = new URL(note.actionHref!, 'https://dashboard.invalid');
      expect(app).toContain(`path="${url.pathname}"`);
      if (url.searchParams.has('tab')) expect(docgen).toContain(`id: "${url.searchParams.get('tab')}"`);
    }
  });
  it('shows only current two-business-day highlights without development messages or unfinished integrations', () => {
    const now = new Date('2026-12-02T19:30:00Z');
    const feed = buildTeamUpdates(TEAM_RELEASE_NOTES, [], now);
    expect(feed.retentionPolicy).toBe('twoBusinessDays');
    expect(feed.windowBusinessDays).toBe(2);
    const eligible = TEAM_RELEASE_NOTES.filter(note => note.publishedAt <= now.getTime()
      && companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime() >= now.getTime());
    eligible.sort((left, right) => right.publishedAt - left.publishedAt
      || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
    expect(feed.items.map(note => note.id)).toEqual(eligible.map(note => note.id));
    expect(feed.items).not.toHaveLength(TEAM_RELEASE_NOTES.length);
    expect(feed.items.some(note => note.id === 'release-klutch-existing-poi-20261120')).toBe(false);
    const text = feed.items.map(note => `${note.title} ${note.message}`).join('\n');
    expect(text).not.toMatch(/checkpoint|pnpm|vitest|typescript|DATABASE_URL|api.key|oauth|Gmail.*connected|sms.*live|migration|real data writes|Mailgun/i);
    expect(feed.latest?.id).toBe('release-recent-callbacks-20261202');
  });
  it('does not show future-dated releases and changes the latest highlight only at publication', () => {
    const before = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-02T19:00:00Z'));
    expect(before.latest?.id).toBe('release-pip-three-document-package-20261202');
    expect(before.items.some(note => note.id === 'release-recent-callbacks-20261202')).toBe(false);
    const preceding = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-02T19:26:59.999Z'));
    expect(preceding.latest?.id).toBe('release-personal-call-performance-20261202');
    const published = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-02T19:27:00Z'));
    expect(published.latest?.id).toBe('release-recent-callbacks-20261202');
  });
  it('retains major presentation hints but not a longer retention window or hidden recap', () => {
    expect(TEAM_RELEASE_NOTES.filter(note => note.importance === 'major').map(note => note.id)).toEqual([
      'release-pip-three-document-package-20261202',
      'release-claims-desk-home-20261201',
    ]);
    const latestCutoff = Math.max(...TEAM_RELEASE_NOTES.map(note => companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime()));
    const recap = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(latestCutoff + 1));
    expect(recap.items).toEqual([]);
    expect(recap.latest).toBeNull();
  });
  it.each([
    'release-recent-callbacks-20261202',
    'release-pip-three-document-package-20261202',
    'release-claims-desk-home-20261201',
  ] as const)('retains %s through its exact two-business-day cutoff without changing the note', (id) => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === id)!;
    const snapshot = JSON.stringify(note);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).items).toEqual([note]);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).items).toEqual([]);
    expect(JSON.stringify(note)).toBe(snapshot);
  });
  it('removes both the highlight and dated recap after the business-day cutoff', () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === 'release-recent-callbacks-20261202')!;
    const cutoff = Date.parse('2026-12-04T19:27:00Z');
    expect(buildTeamUpdates([note], [], new Date(cutoff)).latest?.id).toBe(note.id);
    const after = buildTeamUpdates([note], [], new Date(cutoff + 1));
    expect(after.latest).toBeNull();
    expect(after.items).toEqual([]);
  });
  it('retires even major launches by time instead of deleting previously published notes', () => {
    expect(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2027-02-01T00:00:00Z')).items).toEqual([]);
    expect(TEAM_RELEASE_NOTES.length).toBeGreaterThan(10);
  });
  it('highlights the dated liability restoration only after its publication time', () => {
    const id = 'release-liability-restored-20261202';
    const before = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-02T19:55:59.999Z'));
    expect(before.items.some(note => note.id === id)).toBe(false);
    const after = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-02T19:56:00Z'));
    expect(after.latest?.id).toBe(id);
    expect(after.latest?.actionHref).toBe('/kb/liability-guide');
    expect(after.latest?.message).toContain('filing-date');
    expect(after.latest?.importance).not.toBe('major');
  });

  it('ships the compact Home, content search, checked calendar and Intake fixes as dated linked updates', () => {
    const ids = ['release-compact-home-20261202', 'release-resource-content-search-20261202', 'release-checked-time-off-20261202', 'release-intake-fragment-fix-20261202'];
    const before = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-02T22:28:56Z'));
    expect(before.items.some(note => ids.includes(note.id))).toBe(false);
    const after = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-02T22:30:00Z'));
    expect(after.items.slice(0, 4).map(note => note.id)).toEqual(ids);
    expect(after.latest?.actionHref).toBe('/');
    expect(after.items.find(note => note.id === ids[1])?.message).toContain('Private records');
    expect(after.items.find(note => note.id === ids[2])?.message).toContain('automatic calendar refresh is not connected');
  });

  it('includes the dated MVP presentation note only in its release window', () => {
    const id = 'release-mvp-recognition-20261202';
    const before = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-02T23:12:59Z'));
    expect(before.items.some(note => note.id === id)).toBe(false);
    const after = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-02T23:13:00Z'));
    expect(after.latest?.id).toBe(id);
    expect(after.latest?.actionHref).toBe('/');
    expect(after.latest?.message).toContain('crowned names');
    expect(after.latest?.message).toContain('while the recognition is active');
    expect(after.latest?.message).not.toMatch(/score|QA|provisional|checkpoint|build/i);
  });

  it('links the December 3 Home, Academy, Intake and urgent demand changes without deployment claims', () => {
    const feed = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-03T22:53:00Z'));
    expect(feed.items.slice(0, 4).map(note => note.id)).toEqual([
      'release-intake-table-personal-queues-20261203',
      'release-insurance-direct-five-digit-claim-20261203',
      'release-claims-academy-20261203',
      'release-personal-focus-compact-announcements-20261203',
    ]);
    expect(feed.items[0].message).toContain('closed, not deleted');
    expect(feed.items[1].actionHref).toBe('/doc-generator?tab=lou-calculator');
    expect(feed.items[2].actionHref).toBe('/training');
    expect(feed.items[2].message).toContain('70%');
    expect(feed.items[2].message).toContain('slide one');
  });

  it('links the accepted Home viewport behavior without claiming the original screenshot cause', () => {
    const id = 'release-home-viewport-containment-20261203';
    const before = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-03T23:24:59.999Z'));
    expect(before.items.some(note => note.id === id)).toBe(false);
    expect(before.latest?.id).toBe('release-intake-table-personal-queues-20261203');
    const after = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-03T23:25:00Z'));
    expect(after.latest).toMatchObject({
      id, title: 'Home stays within the window', actionLabel: 'Open Home', actionHref: '/',
    });
    expect(after.latest?.message).toContain('long content continues to scroll normally');
    expect(after.latest?.message).toContain('sidebar and phone controls remain available');
    expect(after.latest?.message).not.toMatch(/screenshot|root cause|proven|published|deployed/i);
  });

  it('links the verified December 3 follow-ups without exposing the private presenter workspace', () => {
    const ids = [
      'release-pip-editable-prepared-by-20261203',
      'release-vehicle-anatomy-compact-20261203',
      'release-academy-reviewed-lessons-20261203',
      'release-loss-dispatch-retired-20261203',
    ];
    const before = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-03T23:54:56Z'));
    expect(before.items.some(note => ids.includes(note.id))).toBe(false);
    const after = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-03T23:55:00Z'));
    expect(after.items.slice(0, 4).map(note => note.id)).toEqual(ids);
    expect(after.items.slice(0, 4).map(note => note.actionHref)).toEqual([
      '/pip-bill-review', '/kb/vehicle-anatomy', '/training', '/intake',
    ]);
    expect(after.items[0].message).toContain('name and title');
    expect(after.items[2].message).toContain('Twenty materially revised');
    expect(after.items[3].message).toContain('historical data retained');
    expect(after.items[3].message).toContain('unchanged');
    expect(TEAM_RELEASE_NOTES.some(note => note.actionHref?.includes('/training/presenter'))).toBe(false);
    expect(after.items.slice(0, 4).every(note => note.message.length <= 240)).toBe(true);
  });

  it('links the insurance model and field-source guidance only within its dated release window', () => {
    const id = 'release-academy-model-input-sources-20261203';
    const before = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-04T03:56:59.999Z'));
    expect(before.items.some(note => note.id === id)).toBe(false);
    const after = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-04T03:57:00Z'));
    expect(after.latest?.id).toBe(id);
    expect(after.latest?.actionHref).toBe('/training');
    expect(after.latest?.message).toContain('DrivePlus first, ChargeOver second');
    expect(after.latest?.message).toContain('VIN entry and Decode');
    expect(after.latest?.message).toContain('history is retained');
    expect(after.latest?.message.length).toBeLessThanOrEqual(240);
    expect(after.latest?.message).not.toMatch(/Mauricio|presenter|checkpoint|published|deployed|live profile/i);
  });

  it('links the four practical lesson clarifications only at their dated publication time', () => {
    const id = 'release-academy-four-lesson-clarifications-20261203';
    const note = TEAM_RELEASE_NOTES.find(note => note.id === id)!;
    expect(note).toMatchObject({
      source: 'release', publishedAt: Date.parse('2026-12-04T05:40:00Z'),
      title: 'Find source records and handle ended leases in Academy',
      actionLabel: 'Open Claims Academy', actionHref: '/training',
    });
    expect(note.message.length).toBeLessThanOrEqual(240);
    for (const phrase of ['Four Academy lessons', 'DrivePlus navigation', 'member address fields', 'Klutch VIN Decode', 'verified lease-end/return date', 'leave it off while the member is still renting']) expect(note.message).toContain(phrase);
    expect(note.message).not.toContain('member-address checks');
    expect(`${note.title} ${note.message}`).not.toMatch(/Mauricio|demo|private|owner|approval|presenter|checkpoint|published|deployed|policy change|live capture/i);
    const before = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(note.publishedAt - 1));
    expect(before.items.some(item => item.id === id)).toBe(false);
    expect(before.latest?.id).toBe('release-academy-model-input-sources-20261203');
    expect(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(note.publishedAt)).latest).toEqual(note);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
  });

  it('does not advertise the rejected read/listen pilot after its rollback', () => {
    expect(TEAM_RELEASE_NOTES.some(item => item.id === 'release-academy-klutch-read-listen-pilot-20261203')).toBe(false);
    expect(TEAM_RELEASE_NOTES.map(item => item.message).join('\n')).not.toMatch(/paced Read|browser read-aloud|Klutch-only pilot/);
  });

  it('announces protected Academy loading with standard lesson navigation', () => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === 'release-academy-embedded-loading-20261203')!;
    expect(note.actionHref).toBe('/training');
    expect(note.message.length).toBeLessThanOrEqual(240);
    for (const phrase of ['signed-in', 'isolated player', 'retry', 'Standard lesson navigation', 'history are unchanged']) expect(note.message).toContain(phrase);
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
    expect(note.message).not.toMatch(/published|deployed|public lesson|all lessons now read/i);
  });

  it('links the two owner-reviewed orientation lessons without claiming a wider rollout', () => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === 'release-academy-owner-orientation-20261204')!;
    expect(note.actionHref).toBe('/training');
    expect(note.publishedAt).toBe(Date.parse('2026-12-04T22:20:00Z'));
    expect(note.message.length).toBeLessThanOrEqual(240);
    for (const phrase of ['Welcome and Members', 'balanced cards', 'Protection Plan', 'Maryland self-insurance', 'permissive use', 'matching quiz feedback']) expect(note.message).toContain(phrase);
    expect(note.message).not.toMatch(/all 36|read-aloud|deductible|published|deployed|policy change/i);
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
  });

  it('announces admin user creation with pending sign-in and the corrected welcome identity', () => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === 'release-settings-add-users-20261204')!;
    expect(note.actionHref).toBe('/users');
    expect(note.message.length).toBeLessThanOrEqual(240);
    for (const phrase of ['Admins', 'handler profiles', 'three-digit extensions', 'pending until first work sign-in', 'Tanasia Hall']) expect(note.message).toContain(phrase);
    expect(note.message).not.toMatch(/invitation sent|already signed|published|deployed|password|routing restored/i);
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
  });

  it('announces only the corrected DrivePlus Tools module with document authority and a dated Academy link', () => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === 'release-academy-tools-driveplus-20261204')!;
    expect(note).toMatchObject({ actionHref: '/training', source: 'release', publishedAt: Date.parse('2026-12-05T03:56:00Z') });
    expect(note.message.length).toBeLessThanOrEqual(240);
    for (const phrase of ['corrected DrivePlus', 'captions', 'chapters', 'transcript', 'saved viewing progress', 'documents are authoritative', 'remaining walkthroughs will be added in sequence']) expect(note.message).toContain(phrase);
    expect(note.message).not.toMatch(/ask the member|reconfirm|Snapsheet.*ready|all walkthroughs.*complete|private\/|presenter|checkpoint|published|deployed|read-aloud|presence/i);
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
  });

  it('announces Snapsheet queues/details and exposures alongside retained DrivePlus and three pending walkthroughs', () => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === 'release-academy-tools-snapsheet-queues-details-20261204')!;
    expect(note).toMatchObject({ actionHref: '/training', source: 'release', publishedAt: Date.parse('2026-12-05T06:30:00Z') });
    expect(note.message.length).toBeLessThanOrEqual(240);
    for (const phrase of ['Snapsheet queues and claim details', 'vehicle and injury exposures', 'captions', 'chapters', 'transcript', 'saved viewing progress', 'DrivePlus remains available', 'three other walkthroughs remain pending']) expect(note.message).toContain(phrase);
    expect(note.message).not.toMatch(/all walkthroughs.*complete|private\/|presenter|checkpoint|published|deployed|coverage decision/i);
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
  });

  it('adds a concise dated unsaved Notes walkthrough note with the retained ready set and no live source action claims', () => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === 'release-academy-tools-snapsheet-notes-20261205')!;
    expect(note).toMatchObject({ actionHref: '/training', source: 'release', publishedAt: Date.parse('2026-12-05T07:38:00Z') });
    expect(note.message.length).toBeLessThanOrEqual(240);
    for (const phrase of ['unsaved Snapsheet notes walkthrough', 'captions', 'chapter', 'transcript', 'saved viewing progress', 'DrivePlus, queues/details and exposures remain available', 'three walkthroughs remain pending']) expect(note.message).toContain(phrase);
    expect(note.message).not.toMatch(/note saved|email sent|all walkthroughs.*complete|private\/|presenter|checkpoint|published|deployed|Mailroom|MailBot/i);
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
  });

  it('adds concise dated Financials and Email training notes without delivery, payment or automation claims', () => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === 'release-academy-tools-snapsheet-financials-email-20261205')!;
    expect(note).toMatchObject({ actionHref: '/training', source: 'release', publishedAt: Date.parse('2026-12-05T08:10:00Z') });
    expect(note.message.length).toBeLessThanOrEqual(240);
    for (const phrase of ['Snapsheet financials and email', 'Gmail forwarding', 'captions', 'chapters', 'transcripts', 'saved viewing progress', 'DrivePlus and all five Snapsheet modules are available', 'three walkthroughs remain pending']) expect(note.message).toContain(phrase);
    expect(note.message).not.toMatch(/email sent|payment issued|check cleared|all walkthroughs.*complete|private\/|Signature=|presenter|checkpoint|published|deployed|Mailroom|MailBot/i);
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
  });

});

it("adds the concise dated Slack training link for seven ready and two pending walkthroughs, without source-action claims", () => {
  const note = TEAM_RELEASE_NOTES.find(item => item.id === "release-academy-tools-slack-20261205")!;
  expect(note).toMatchObject({ source: "release", publishedAt: Date.parse("2026-12-05T09:00:00Z"), actionHref: "/training", actionLabel: "Open Claims Academy" });
  expect(note.message.length).toBeLessThan(240);
  for (const phrase of ["Slack public channels", "VIN searches and handoffs", "captions", "chapters", "full transcript", "saved viewing progress", "Seven walkthroughs are available", "Claims Desk and Claims Pulse remain pending"]) expect(note.message).toContain(phrase);
  expect(note.message).not.toMatch(/post sent|billing approved|all walkthroughs.*complete|private\/|Signature=|presenter|checkpoint|published|deployed|Mailroom|MailBot/i);
  expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
  expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
  const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
  expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
  expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
});

it("adds one concise dated Claims Desk training note for eight ready and one pending walkthrough", () => {
  const matches = TEAM_RELEASE_NOTES.filter(item => item.id === "release-academy-tools-claims-desk-20261205");
  expect(matches).toHaveLength(1);
  const note = matches[0];
  expect(note).toMatchObject({ publishedAt: Date.parse("2026-12-05T09:50:00Z"), source: "release", actionHref: "/training", actionLabel: "Open Claims Academy" });
  expect(note.message.length).toBeLessThan(300);
  for (const phrase of ["Claims Desk daily workflow", "captions", "six chapters", "full transcript", "saved viewing progress", "Eight walkthroughs are available", "Claims Pulse remains pending"]) expect(note.message).toContain(phrase);
  expect(note.message).not.toMatch(/policy issued|answer generated|callback submitted|learning certified/i);
});

it("announces the final Pulse and revised Desk walkthroughs only within their dated release window", () => {
  const id = "release-academy-tools-pulse-desk-20261206";
  const matches = TEAM_RELEASE_NOTES.filter(item => item.id === id);
  expect(matches).toHaveLength(1);
  const note = matches[0];
  expect(note).toMatchObject({
    source: "release", publishedAt: Date.parse("2026-12-06T05:00:00Z"),
    title: "Tools: Pulse metrics and a simpler Desk tour",
    actionHref: "/training", actionLabel: "Open Claims Academy",
  });
  expect(note.message.length).toBeLessThanOrEqual(240);
  for (const phrase of ["Claims Pulse", "aging, reserves, stale worklists and beta report cards", "captions and saved viewing", "brief Aircall introduction", "focused resource guidance", "all nine Tools walkthroughs are ready"]) expect(note.message).toContain(phrase);
  expect(`${note.title} ${note.message}`).not.toMatch(/claims? updated|reserves? (?:set|changed)|email sent|callback submitted|answer generated|learning certified|private\/|Signature=|X-Amz-|presenter|checkpoint|published|deployed/i);
  expect(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(note.publishedAt - 1)).items.some(item => item.id === id)).toBe(false);
  expect(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(note.publishedAt)).latest).toEqual(note);
  const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
  expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
  expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
});

it("announces the revised Pulse opening, direct CSV downloads and Members with saved viewing only at its dated release time", () => {
  const id = "release-academy-tools-pulse-downloads-members-20261206";
  const matches = TEAM_RELEASE_NOTES.filter(item => item.id === id);
  expect(matches).toHaveLength(1);
  const note = matches[0];
  expect(note).toMatchObject({
    source: "release", publishedAt: Date.parse("2026-12-06T05:40:00Z"),
    title: "Tools: Pulse downloads and Members",
    actionHref: "/training", actionLabel: "Open Claims Academy",
  });
  expect(note.message.length).toBeLessThanOrEqual(240);
  expect(note.message.split(/[.!?]+/).filter(sentence => sentence.trim())).toHaveLength(2);
  for (const phrase of ["Claims Pulse", "Snapsheet-wide productivity", "direct section CSV downloads", "Members risk and lifetime value", "Captions and saved viewing progress"]) expect(note.message).toContain(phrase);
  expect(`${note.title} ${note.message}`).not.toMatch(/claims? updated|reserves? (?:set|changed)|email sent|callback submitted|answer generated|learning certified|Members (?:offers|exports?|downloads?) CSV|private\/|Signature=|X-Amz-|presenter|checkpoint|published|deployed|\blive\b/i);
  const before = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(note.publishedAt - 1));
  expect(before.items.some(item => item.id === id)).toBe(false);
  expect(before.latest?.id).toBe("release-academy-tools-pulse-desk-20261206");
  expect(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(note.publishedAt)).latest).toEqual(note);
  const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
  expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
  expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
});

it("announces prominent Academy-only video discovery with direct collection links and unchanged progress", () => {
  const note = TEAM_RELEASE_NOTES.find(item => item.id === "release-academy-visible-walkthroughs-20261207")!;
  expect(note).toMatchObject({ source: "release", publishedAt: Date.parse("2026-12-07T16:08:00Z"), actionHref: "/training?collection=tools", actionLabel: "Explore video walkthroughs" });
  expect(note.message.length).toBeLessThanOrEqual(240);
  expect(note.message).toContain("Academy training homepage");
  expect(note.message).toContain("all nine video walkthroughs");
  expect(note.message).toContain("durations and direct links");
  expect(note.message).toContain("original lessons and saved viewing progress remain unchanged");
  expect(note.message).not.toMatch(/Claims Desk Home|published|deployed|new video|completed automatically/i);
  expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
  expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
  const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
  expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
  expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
});


it("announces compact Academy tracks, exact sidebar children and flexible viewing without deployment claims", () => {
  const note = TEAM_RELEASE_NOTES.find(item => item.id === "release-academy-compact-flexible-video-20261207")!;
  expect(note).toMatchObject({ source: "release", publishedAt: Date.parse("2026-12-07T16:56:00Z"), actionHref: "/training", actionLabel: "Open Claims Academy" });
  expect(note.message.length).toBeLessThanOrEqual(240);
  expect(note.message.split(/[.!?]+/).filter(sentence => sentence.trim())).toHaveLength(2);
  for (const phrase of ["Training and Tools", "collapsible tracks", "overlay", "side panel", "corner player", "full training page", "without restarting playback"]) expect(note.message).toContain(phrase);
  expect(note.message).not.toMatch(/published|deployed|certified|completed automatically|new videos/i);
  expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
  expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
  const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
  expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
  expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
});

it('announces the dated Home celebrations update without changing recognition history or claiming deployment', () => {
  const note = TEAM_RELEASE_NOTES.find(item => item.id === 'release-home-celebrations-cutoff-20261207')!;
  expect(note).toMatchObject({ source: 'release', publishedAt: Date.parse('2026-12-07T17:08:30Z'), actionHref: '/', actionLabel: 'Open Home' });
  expect(note.message.length).toBeLessThanOrEqual(240);
  expect(note.message.split(/[.!?]+/).filter(sentence => sentence.trim())).toHaveLength(2);
  for (const phrase of ['New-hire welcomes', 'birthdays stay visible', 'Tuesday, December 8 at 3pm Eastern', 'award history is retained']) expect(note.message).toContain(phrase);
  expect(note.message).not.toMatch(/published|deployed|deleted|recurring|new videos/i);
  expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
  expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
  const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
  expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
  expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
});

describe('approved callback-priority release notes', () => {
  it('links the exact full-history callback queue and describes foreground refresh honestly', () => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === 'release-callback-priority-dashboard-20261208')!;
    expect(note).toMatchObject({ source: 'release', publishedAt: Date.parse('2026-12-08T20:54:00Z'), actionHref: '/?callbacks=1' });
    for (const phrase of ['above tools', 'full-intake links', 'persistent overdue badge', 'daily in-app check-ins', 'full assigned backlog', 'hourly while the app is visible']) expect(note.message).toContain(phrase);
    expect(note.message).toContain('Refresh callbacks to update sooner');
    expect(note.message.split(/[.!?]+/).filter(sentence => sentence.trim())).toHaveLength(2);
    expect(note.message).not.toMatch(/15.second|push notifications|email reminder|text reminder|automatically completes|published|deployed/i);
  });

  it('tells handlers to log phone, email and text in the existing callback window', () => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === 'release-callback-email-text-dispositions-20261208')!;
    expect(note).toMatchObject({ source: 'release', publishedAt: Date.parse('2026-12-08T20:53:59Z'), actionHref: '/intake?return=1' });
    for (const phrase of ['phone, email or text', 'callback window', 'matching disposition', 'unchanged four-business-hour', 'Monday–Friday', '9 a.m.–6 p.m. Eastern']) expect(note.message).toContain(phrase);
    expect(note.message).not.toMatch(/phone.only|telephone.only|send automatically|published|deployed/i);
  });

  it.each(['release-callback-priority-dashboard-20261208', 'release-callback-email-text-dispositions-20261208'])('retains %s only through the exact two-business-day window', id => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === id)!;
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
  });
});

describe('December 8 unsent drafts and compact callback updates', () => {
  it('replaces the generated-file deletion restriction with the never-sent rule', () => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === 'release-avowprint-draft-delete-signer-resend-20261208');
    expect(notes).toHaveLength(1);
    expect(notes[0].actionHref).toBe('/doc-generator?tab=tl-settlement');
    for (const phrase of ['never-sent', 'generated previews', 'failed before sending', 'signing requests stay protected']) expect(notes[0].message).toContain(phrase);
    expect(notes[0].message).not.toMatch(/generated PDFs.*prevent|never.generated/);
  });
  it('separates administrative callback overview from handler callbacks and links the source recovery action', () => {
    const admin = TEAM_RELEASE_NOTES.find(note => note.id === 'release-home-compact-admin-callbacks-20261208')!;
    expect(admin.actionHref).toBe('/');
    for (const phrase of ['Admin Home', 'compact team callback counts', 'without a personal task list or check-ins', 'Each handler keeps their own callbacks']) expect(admin.message).toContain(phrase);
    const sources = TEAM_RELEASE_NOTES.find(note => note.id === 'release-tl-ccc-source-recovery-20261208')!;
    expect(sources.actionHref).toBe('/doc-generator?tab=tl-settlement');
    for (const phrase of ['fresh static preview', 'Review packet sources', 'without discarding your edits', 'new upload']) expect(sources.message).toContain(phrase);
  });
  it.each(['release-tl-ccc-source-recovery-20261208', 'release-home-compact-admin-callbacks-20261208', 'release-avowprint-draft-delete-signer-resend-20261208'])('keeps %s within its dated two-business-day highlight window', id => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === id)!;
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
  });
});

describe('sent-file progress and drawn-signature release notes', () => {
  it('links Total Loss status and describes email opens honestly', () => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === 'release-avowprint-sent-status-20261208')!;
    expect(note).toMatchObject({ source: 'release', publishedAt: Date.parse('2026-12-09T00:35:00Z'), actionHref: '/doc-generator?tab=tl-settlement' });
    for (const phrase of ['signer progress', 'completed copies', 'per-signer reminder controls', 'Delete draft is hidden', 'recorded times', 'email opens are not tracked']) expect(note.message).toContain(phrase);
    expect(note.message.length).toBeLessThanOrEqual(240);
    expect(note.message.split(/[.!?]+/).filter(s => s.trim())).toHaveLength(2);
    expect(note.message).not.toMatch(/published|deployed|email read|inbox delivered/i);
  });
  it('links Draw and Type to the native signing workspace', () => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === 'release-avowprint-drawn-signatures-20261208')!;
    expect(note).toMatchObject({ source: 'release', publishedAt: Date.parse('2026-12-09T00:34:59Z'), actionHref: '/avowprint' });
    for (const phrase of ['finger, pen or mouse', 'Type instead', 'actual drawing', 'digital seal']) expect(note.message).toContain(phrase);
    expect(note.message.length).toBeLessThanOrEqual(240);
    expect(note.message.split(/[.!?]+/).filter(s => s.trim())).toHaveLength(2);
    expect(note.message).not.toMatch(/published|deployed|uploaded image/i);
  });
  it.each(['release-avowprint-sent-status-20261208', 'release-avowprint-drawn-signatures-20261208'])('retains %s through the exact two-business-day window', id => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === id)!;
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).latest).toBeNull();
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
  });
});

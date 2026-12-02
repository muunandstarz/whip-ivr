import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { TEAM_RELEASE_NOTES } from '../shared/teamReleaseNotes';
import { buildTeamUpdates, safeDashboardUpdateHref } from '../shared/teamUpdates';

const app = readFileSync(new URL('../client/src/App.tsx', import.meta.url), 'utf8');
const docgen = readFileSync(new URL('../client/src/pages/DocGenerator.tsx', import.meta.url), 'utf8');

describe('team-facing published release catalogue', () => {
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
  it('shows only the published weekly recap and major launches without development messages or unfinished integrations', () => {
    const now = new Date('2026-12-02T19:30:00Z');
    const feed = buildTeamUpdates(TEAM_RELEASE_NOTES, [], now);
    expect(feed.windowDays).toBe(7);
    expect(feed.majorWindowDays).toBe(30);
    const eligible = TEAM_RELEASE_NOTES.filter(note => note.publishedAt <= now.getTime()
      && note.publishedAt >= Date.parse(note.importance === 'major' ? '2026-11-02T19:30:00Z' : '2026-11-25T19:30:00Z'));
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
  it('reserves the major retention window for the published PIP package and Claims Desk launch', () => {
    expect(TEAM_RELEASE_NOTES.filter(note => note.importance === 'major').map(note => note.id)).toEqual([
      'release-pip-three-document-package-20261202',
      'release-claims-desk-home-20261201',
    ]);
    const recap = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-10T19:30:00Z'));
    expect(recap.items.map(note => note.id)).toEqual([
      'release-pip-three-document-package-20261202',
      'release-claims-desk-home-20261201',
    ]);
    expect(recap.latest).toBeNull();
  });
  it.each([
    ['release-recent-callbacks-20261202', 7],
    ['release-pip-three-document-package-20261202', 30],
    ['release-claims-desk-home-20261201', 30],
  ] as const)('retains %s through its exact %s-day cutoff without changing the note', (id, days) => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === id)!;
    const snapshot = JSON.stringify(note);
    const cutoff = note.publishedAt + days * 24 * 60 * 60 * 1000;
    expect(buildTeamUpdates([note], [], new Date(cutoff)).items).toEqual([note]);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).items).toEqual([]);
    expect(JSON.stringify(note)).toBe(snapshot);
  });
  it('ends the fresh highlight after exactly 48 hours while leaving the dated recap available', () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === 'release-recent-callbacks-20261202')!;
    const cutoff = Date.parse('2026-12-04T19:27:00Z');
    expect(buildTeamUpdates([note], [], new Date(cutoff)).latest?.id).toBe(note.id);
    const after = buildTeamUpdates([note], [], new Date(cutoff + 1));
    expect(after.latest).toBeNull();
    expect(after.items).toEqual([note]);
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

});

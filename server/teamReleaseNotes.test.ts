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
  it('shows the recent month without copying development messages or unfinished integrations', () => {
    const feed = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-02T19:00:00Z'));
    expect(feed.items).toHaveLength(TEAM_RELEASE_NOTES.length);
    const text = feed.items.map(note => `${note.title} ${note.message}`).join('\n');
    expect(text).not.toMatch(/checkpoint|pnpm|vitest|typescript|DATABASE_URL|api.key|oauth|Gmail.*connected|sms.*live|migration|real data writes|Mailgun/i);
    expect(feed.latest?.id).toBe('release-pip-three-document-package-20261202');
  });
  it('retires the month recap by time instead of changing previously published notes', () => {
    expect(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2027-02-01T00:00:00Z')).items).toEqual([]);
    expect(TEAM_RELEASE_NOTES.length).toBeGreaterThan(10);
  });
});

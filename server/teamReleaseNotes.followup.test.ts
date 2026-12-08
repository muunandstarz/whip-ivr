import { describe, expect, it } from 'vitest';
import { TEAM_RELEASE_NOTES } from '../shared/teamReleaseNotes';
import { buildTeamUpdates, safeDashboardUpdateHref } from '../shared/teamUpdates';
import { companyBusinessDaysAfter } from '../shared/companyBusinessTime';

const notes = [
  ['release-academy-learning-dashboard-20261207', '/training'],
  ['release-klutch-issued-dec-copy-20261207', '/kb/klutch-policy-documents'],
  ['release-handler-voicemail-handoff-20261207', '/intake?return=1'],
] as const;

describe('December 7 handler, policy-copy and Academy follow-up notes', () => {
  it.each(notes)('ships %s as a compact dated page link without deployment or live-record claims', (id, href) => {
    const matches = TEAM_RELEASE_NOTES.filter(note => note.id === id);
    expect(matches).toHaveLength(1);
    const note = matches[0];
    expect(note.source).toBe('release');
    expect(note.actionHref).toBe(href);
    expect(safeDashboardUpdateHref(href)).toBe(href);
    expect(new Date(note.publishedAt).toISOString().startsWith('2026-12-07')).toBe(true);
    expect(note.message.length).toBeLessThanOrEqual(240);
    expect(note.message.split(/[.!?]+/).filter(sentence => sentence.trim())).toHaveLength(2);
    expect(note.message).not.toMatch(/published|deployed|Tracy|Bethune|private\/|checkpoint|database|live reassignment|policy issued/i);
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).items).toEqual([]);
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).latest).toEqual(note);
    const before = JSON.stringify(note);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
    expect(JSON.stringify(note)).toBe(before);
  });

  it('describes owned handoff and the DEC-only path without dropping claim-specific safeguards', () => {
    const handoff = TEAM_RELEASE_NOTES.find(note => note.id === notes[2][0])!;
    expect(handoff.message).toContain('each handler’s own voicemail records');
    expect(handoff.message).toContain('selected-handler view');
    expect(handoff.message).toContain('original SLA stay unchanged');
    const dec = TEAM_RELEASE_NOTES.find(note => note.id === notes[1][0])!;
    expect(dec.message).toContain('Copy issued DEC only');
    expect(dec.message).toContain('coverage unchanged');
    expect(dec.message).toContain('normal claim-document packets retain their checks');
    const academy = TEAM_RELEASE_NOTES.find(note => note.id === notes[0][0])!;
    expect(academy.message).toContain('All 36 lessons, nine videos, saved progress');
    const feed = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-07T23:48:00Z'));
    expect(feed.items.slice(0, 3).map(note => note.id)).toEqual(notes.map(([id]) => id));
  });
});

it('announces exact Klutch packet selection, declarations-only reset and standard restore without deployment claims', () => {
  const matches = TEAM_RELEASE_NOTES.filter(note => note.id === 'release-klutch-packet-selection-20261207');
  expect(matches).toHaveLength(1);
  const note = matches[0];
  expect(note).toMatchObject({ source: 'release', publishedAt: Date.parse('2026-12-08T00:08:00Z'), actionHref: '/kb/klutch-policy-documents' });
  expect(safeDashboardUpdateHref(note.actionHref)).toBe(note.actionHref);
  expect(note.message.length).toBeLessThanOrEqual(240);
  expect(note.message.split(/[.!?]+/).filter(sentence => sentence.trim())).toHaveLength(2);
  for (const phrase of ['exactly which forms', 'Reset extras leaves declarations only', 'Restore default packet']) expect(note.message).toContain(phrase);
  expect(note.message).not.toMatch(/published|deployed|private\/|policy issued|customer|database/i);
  expect(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(note.publishedAt - 1)).items.some(item => item.id === note.id)).toBe(false);
  expect(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(note.publishedAt)).latest).toEqual(note);
  const before = JSON.stringify(note);
  const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
  expect(buildTeamUpdates([note], [], new Date(cutoff)).latest).toEqual(note);
  expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).latest).toBeNull();
  expect(JSON.stringify(note)).toBe(before);
});

import { describe, expect, it } from 'vitest';
import { TEAM_RELEASE_NOTES } from '../shared/teamReleaseNotes';
import { buildTeamUpdates, safeDashboardUpdateHref } from '../shared/teamUpdates';
import { companyBusinessDaysAfter } from '../shared/companyBusinessTime';

const ids = [
  'release-pulse-lesson-images-20261207',
  'release-academy-color-polish-20261207',
  'release-docgen-local-pdf-preview-20261207',
];

describe('dated December 7 UI repairs', () => {
  it('ships concise page-linked summaries without private asset or development details', () => {
    const notes = ids.map(id => TEAM_RELEASE_NOTES.find(note => note.id === id)!);
    expect(notes.every(Boolean)).toBe(true);
    expect(notes.map(note => note.actionHref)).toEqual(['/training', '/training', '/doc-generator?tab=storage-mitigation']);
    for (const note of notes) {
      expect(note.message.length).toBeLessThan(240);
      expect(safeDashboardUpdateHref(note.actionHref)).toBe(note.actionHref);
      expect(note.message).not.toMatch(/private\/|cloudfront|base64|signed.url|checkpoint|vitest|DATABASE_URL/i);
      expect(new Date(note.publishedAt).toISOString().startsWith('2026-12-07')).toBe(true);
    }
    expect(notes[0].message).toContain('Existing lesson progress and knowledge checks are unchanged');
    expect(notes[1].message).toContain('module layout');
    expect(notes[2].message).toContain('Original PDF downloads');
  });

  it('introduces each repair only at its own dated release time', () => {
    for (const id of ids) {
      const note = TEAM_RELEASE_NOTES.find(note => note.id === id)!;
      expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).items).toEqual([]);
      expect(buildTeamUpdates([note], [], new Date(note.publishedAt)).items).toEqual([note]);
    }
    const current = buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date('2026-12-07T18:47:00Z'));
    expect(current.items.slice(0, 3).map(note => note.id)).toEqual(ids);
  });

  it('uses the existing two-business-day retirement and does not mutate history', () => {
    for (const id of ids) {
      const note = TEAM_RELEASE_NOTES.find(note => note.id === id)!;
      const before = JSON.stringify(note);
      const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
      expect(buildTeamUpdates([note], [], new Date(cutoff)).items).toEqual([note]);
      expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).items).toEqual([]);
      expect(JSON.stringify(note)).toBe(before);
    }
  });
});

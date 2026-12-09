import { describe, expect, it } from 'vitest';
import { TEAM_RELEASE_NOTES } from '../shared/teamReleaseNotes';
import { buildTeamUpdates, safeDashboardUpdateHref } from '../shared/teamUpdates';
import { companyBusinessDaysAfter } from '../shared/companyBusinessTime';

const id = 'release-avowprint-top-submit-20261209';
describe('top-only native signature submission team update', () => {
  it('ships one concise dated note linked to the signing workspace', () => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === id);
    expect(notes).toHaveLength(1);
    const note = notes[0];
    expect(note).toMatchObject({ source: 'release', publishedAt: Date.parse('2026-12-09T05:34:00Z'), actionHref: '/avowprint' });
    expect(safeDashboardUpdateHref(note.actionHref)).toBe('/avowprint');
    expect(note.message.length).toBeLessThanOrEqual(240);
    expect(note.message.split(/[.!?]+/).filter(value => value.trim())).toHaveLength(2);
    for (const phrase of ['Consent and signature adoption', 'Submit signature above the PDF', 'no bottom reaffirmation', 'full name, ink and certification stamp']) expect(note.message).toContain(phrase);
    expect(note.message).not.toMatch(/identity verified|ownership|one.time code|already signed|published|deployed|perfect/i);
  });
  it('uses normal two-business-day expiry and retains earlier release history', () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === id)!;
    expect(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(note.publishedAt - 1)).items.some(item => item.id === id)).toBe(false);
    expect(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(note.publishedAt)).latest).toEqual(note);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).items).toEqual([note]);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).items).toEqual([]);
    expect(TEAM_RELEASE_NOTES.some(note => note.id === 'release-avowprint-compact-signature-toolbar-20261208')).toBe(true);
  });
});

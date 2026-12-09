import { describe, expect, it } from 'vitest';
import { TEAM_RELEASE_NOTES } from '../shared/teamReleaseNotes';
import { buildTeamUpdates, safeDashboardUpdateHref } from '../shared/teamUpdates';
import { companyBusinessDaysAfter } from '../shared/companyBusinessTime';

const id = 'release-avowprint-signature-reuse-20261208';
describe('native signature-reuse team update', () => {
  it('includes one concise dated note linked to the actual signing workspace', () => {
    const matches = TEAM_RELEASE_NOTES.filter(note => note.id === id);
    expect(matches).toHaveLength(1);
    const note = matches[0];
    expect(note).toMatchObject({ source: 'release', publishedAt: Date.parse('2026-12-09T02:37:00Z'), actionHref: '/avowprint', actionLabel: 'Open AvowPrint' });
    expect(safeDashboardUpdateHref(note.actionHref)).toBe('/avowprint');
    expect(note.message.length).toBeLessThanOrEqual(240);
    expect(note.message.split(/[.!?]+/).filter(sentence => sentence.trim())).toHaveLength(2);
    for (const phrase of ['Create your signature once', 'all of your signature fields', 'one field at a time', 'Name and date fill automatically', 'PDF for final review']) expect(note.message).toContain(phrase);
    expect(note.message).not.toMatch(/verification|one.time code|ownership verified|already signed|published|deployed|database/i);
  });
  it('appears only in the normal two-business-day window without changing earlier releases', () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === id)!;
    expect(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(note.publishedAt - 1)).items.some(item => item.id === id)).toBe(false);
    expect(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date(note.publishedAt)).latest).toEqual(note);
    const snapshot = JSON.stringify(note);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).items).toEqual([note]);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).items).toEqual([]);
    expect(JSON.stringify(note)).toBe(snapshot);
    expect(TEAM_RELEASE_NOTES.some(note => note.id === 'release-avowprint-inline-signing-20261208')).toBe(true);
  });
});

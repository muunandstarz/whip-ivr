import { describe, expect, it } from 'vitest';
import { TEAM_RELEASE_NOTES } from '../shared/teamReleaseNotes';
import { buildTeamUpdates } from '../shared/teamUpdates';
import { companyBusinessDaysAfter } from '../shared/companyBusinessTime';

describe('Header Swap customer-details release note', () => {
  it('dates and links the concise reviewed customer-field and fallback behavior', () => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === 'release-header-customer-details-20261217');
    expect(notes).toHaveLength(1);
    const note = notes[0];
    expect(note.publishedAt).toBe(Date.parse('2026-12-18T00:50:00Z'));
    expect(note.actionHref).toBe('/doc-generator?tab=estimate-header-swap');
    expect(note.message).toContain('last-name/VIN8');
    expect(note.message).toContain('Customer & Insurance Details page');
    expect(note.message).toContain('originals and protected estimate content remain unchanged');
    expect(note.message.length).toBeLessThan(600);
  });
  it('expires normally after two business days without changing historical notes', () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === 'release-header-customer-details-20261217')!;
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).items).toEqual([note]);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).items).toEqual([]);
    expect(TEAM_RELEASE_NOTES.some(note => note.id === 'release-flexible-pdf-header-swap-20261217')).toBe(true);
  });
});

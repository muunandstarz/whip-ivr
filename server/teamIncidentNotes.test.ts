import { describe, expect, it } from 'vitest';
import { TEAM_RELEASE_NOTES } from '../shared/teamReleaseNotes';
import { buildTeamUpdates } from '../shared/teamUpdates';

const ids = ['release-aircall-status-recovery-20261218', 'release-dv-source-labels-20261218'];
const notes = TEAM_RELEASE_NOTES.filter(note => ids.includes(note.id));

describe('December 18 DV and Aircall release notes', () => {
  it('links two concise dated notes to their affected tools', () => {
    expect(notes).toHaveLength(2);
    expect(notes.map(note => note.actionHref)).toEqual(['/softphone', '/doc-generator?tab=lou-calculator']);
    for (const note of notes) {
      expect(note.publishedAt).toBe(Date.parse('2026-12-18T17:35:00Z'));
      expect(note.message.match(/[.!?](?:\s|$)/g)).toHaveLength(2);
      expect(note.source).toBe('release');
      expect(note.importance).toBeUndefined();
    }
  });

  it('does not advertise provider availability or silently choose a DV appraisal', () => {
    expect(notes[0].message).toContain('provider availability still apply');
    expect(notes[0].message).toContain('without restarting');
    expect(notes[1].message).toContain('choose the authoritative report');
    expect(notes[1].message).toContain('Genuine conflict checks');
  });

  it('uses the normal inclusive two-business-day highlight and expires both notes together', () => {
    const boundary = new Date('2026-12-22T17:35:00Z');
    expect(buildTeamUpdates(notes, [], boundary).items).toHaveLength(2);
    expect(buildTeamUpdates(notes, [], new Date(boundary.getTime() + 1)).items).toHaveLength(0);
    expect(buildTeamUpdates(notes, [], new Date('2026-12-18T17:34:59Z')).items).toHaveLength(0);
  });
});

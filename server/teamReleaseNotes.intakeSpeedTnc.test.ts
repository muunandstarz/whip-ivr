import { describe, expect, it } from "vitest";
import { TEAM_RELEASE_NOTES } from "../shared/teamReleaseNotes";
import { buildTeamUpdates } from "../shared/teamUpdates";
import { companyBusinessDaysAfter } from "../shared/companyBusinessTime";

describe("December 9 Intake and Other TNC updates", () => {
  it.each([
    ["release-intake-speed-transfer-20261209", "/intake", ["downloads pages as you open them", "every active handler", "record history and callback deadlines"]],
    ["release-klutch-other-tnc-20261209", "/kb/klutch-policy-documents", ["Uber, Lyft and Other", "platform name", "saves with your draft", "preview and printout"]],
  ] as const)("dates and links %s without extending the highlight window", (id, actionHref, phrases) => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === id);
    expect(notes).toHaveLength(1);
    const note = notes[0];
    expect(note).toMatchObject({ source: "release", publishedAt: Date.parse("2026-12-09T19:57:00Z"), actionHref });
    for (const phrase of phrases) expect(note.message).toContain(phrase);
    expect(note.message.length).toBeLessThanOrEqual(240);
    expect(note.message.split(/[.!?]+/).filter(x => x.trim())).toHaveLength(2);
    expect(buildTeamUpdates([note], [], new Date(note.publishedAt - 1)).items).toEqual([]);
    const cutoff = companyBusinessDaysAfter(new Date(note.publishedAt), 2).getTime();
    expect(buildTeamUpdates([note], [], new Date(cutoff)).items).toEqual([note]);
    expect(buildTeamUpdates([note], [], new Date(cutoff + 1)).items).toEqual([]);
  });
});

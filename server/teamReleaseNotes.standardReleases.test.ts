import { describe, expect, it } from "vitest";
import { TEAM_RELEASE_NOTES } from "../shared/teamReleaseNotes";
import { buildTeamUpdates, safeDashboardUpdateHref } from "../shared/teamUpdates";
import { companyBusinessDaysAfter } from "../shared/companyBusinessTime";

const id = "release-standard-settlement-releases-20261216";
describe("standard-release team update", () => {
  it("is concise, dated, linked and limited to the verified standard-release scope", () => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === id);
    expect(notes).toHaveLength(1);
    const note = notes[0];
    expect(note.source).toBe("release");
    expect(new Date(note.publishedAt).toISOString().slice(0, 10)).toBe("2026-12-17");
    expect(note.title).toContain("PD, BI and Limited Liability");
    expect(note.message).toContain("blank signing fields");
    expect(note.message).toContain("roomier optional attorney signing space");
    expect(note.message).toContain("aligned labels");
    expect(note.message).toContain("Total Loss packets are unchanged");
    expect(note.message.length).toBeLessThan(400);
    expect(note.message.split(/(?<=[.!?])\s+/)).toHaveLength(2);
    expect(safeDashboardUpdateHref(note.actionHref)).toBe("/doc-generator?tab=release-pd");
    expect(note.message).not.toMatch(/published now|live now|guaranteed|all claims|certification seal/i);
  });
  it("inherits the existing two-business-day highlight expiry without a persistent announcement", () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === id)!;
    const published = new Date(note.publishedAt);
    const expiry = companyBusinessDaysAfter(published, 2);
    expect(buildTeamUpdates([note], [], published).items).toHaveLength(1);
    expect(buildTeamUpdates([note], [], expiry).items).toHaveLength(1);
    expect(buildTeamUpdates([note], [], new Date(expiry.getTime() + 1)).items).toHaveLength(0);
  });
});

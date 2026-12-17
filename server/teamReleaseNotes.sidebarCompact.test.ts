import { describe, expect, it } from "vitest";
import { TEAM_RELEASE_NOTES } from "../shared/teamReleaseNotes";
import { buildTeamUpdates, safeDashboardUpdateHref } from "../shared/teamUpdates";
import { companyBusinessDaysAfter } from "../shared/companyBusinessTime";

const id = "release-claims-sidebar-compact-20261217";
describe("compact-sidebar team update", () => {
  it("is concise, dated and linked without advertising the concept-only light sidebar", () => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === id);
    expect(notes).toHaveLength(1);
    const note = notes[0];
    expect(note.source).toBe("release");
    expect(new Date(note.publishedAt).toISOString().slice(0, 10)).toBe("2026-12-17");
    expect(note.message).toContain("C/logo");
    expect(note.message).toContain("icon-only rail");
    expect(note.message).toContain("without leaving your work");
    expect(note.message).toContain("dark background");
    expect(note.message.length).toBeLessThan(400);
    expect(note.message.split(/(?<=[.!?])\s+/)).toHaveLength(2);
    expect(safeDashboardUpdateHref(note.actionHref)).toBe("/");
    expect(note.message).not.toMatch(/light sidebar|published now|live now|automatic publication/i);
  });
  it("uses the existing two-business-day highlight expiry", () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === id)!;
    const published = new Date(note.publishedAt);
    const expiry = companyBusinessDaysAfter(published, 2);
    expect(buildTeamUpdates([note], [], published).items).toHaveLength(1);
    expect(buildTeamUpdates([note], [], expiry).items).toHaveLength(1);
    expect(buildTeamUpdates([note], [], new Date(expiry.getTime() + 1)).items).toHaveLength(0);
  });
});

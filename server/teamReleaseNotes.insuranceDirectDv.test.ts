import { describe, expect, it } from "vitest";
import { TEAM_RELEASE_NOTES } from "../shared/teamReleaseNotes";

describe("Insurance Direct DV reader team update", () => {
  it("links one concise dated note to the affected native tool without promising every report succeeds", () => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === "release-insurance-direct-dv-reader-20261215");
    expect(notes).toHaveLength(1);
    const note = notes[0];
    expect(note.source).toBe("release");
    expect(new Date(note.publishedAt).toISOString().slice(0, 10)).toBe("2026-12-15");
    expect(note.actionHref).toBe("/doc-generator?tab=lou-calculator");
    expect(note.message).toContain("corrected scanned-PDF reading format");
    expect(note.message).toContain("Conflicting report identities stay blocked");
    expect(note.message).toContain("original appraisal attached");
    expect(note.message.length).toBeLessThan(500);
    expect(note.message).not.toMatch(/every report|all reports|guarantee|live now/i);
  });
  it("links a concise bounded-reading and same-source retry note", () => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === "release-insurance-direct-dv-recovery-20261215");
    expect(notes).toHaveLength(1);
    const note = notes[0];
    expect(new Date(note.publishedAt).toISOString().slice(0, 10)).toBe("2026-12-15");
    expect(note.actionHref).toBe("/doc-generator?tab=lou-calculator");
    expect(note.message).toContain("same attached report");
    expect(note.message).toContain("incomplete or conflicting results are never applied");
    expect(note.message.length).toBeLessThan(500);
    expect(note.message).not.toMatch(/every report|guarantee|live now/i);
  });
});

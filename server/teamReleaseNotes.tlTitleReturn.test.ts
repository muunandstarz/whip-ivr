import { describe, expect, it } from "vitest";
import { TEAM_RELEASE_NOTES } from "../shared/teamReleaseNotes";

describe("Total Loss title-return release note", () => {
  it("provides one concise dated affected-page link without promising an unattached label", () => {
    const matches = TEAM_RELEASE_NOTES.filter(note => note.id === "release-tl-title-return-20261214");
    expect(matches).toHaveLength(1);
    const note = matches[0];
    expect(note.source).toBe("release");
    expect(new Date(note.publishedAt).toISOString().slice(0, 10)).toBe("2026-12-14");
    expect(note.actionHref).toBe("/doc-generator?tab=tl-settlement");
    expect(note.message).toContain("Whip-takes-the-vehicle");
    expect(note.message).toContain("actual return-label PDF");
    expect(note.message).toContain("only when that selected PDF is appended");
    expect(note.message).toContain("completed versions stay unchanged");
    expect(note.message.length).toBeLessThan(500);
  });
});

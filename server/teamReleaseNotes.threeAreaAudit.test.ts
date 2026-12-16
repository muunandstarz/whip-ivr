import { describe, expect, it } from "vitest";
import { TEAM_RELEASE_NOTES } from "../shared/teamReleaseNotes";

const cases = [
  ["release-header-swap-preservation-20261216", "/doc-generator?tab=estimate-header-swap", "unrelated notes or artwork", "Originals remain unchanged"],
  ["release-lou-repair-reading-recovery-20261216", "/doc-generator?tab=lou-calculator", "retry the same attached source", "Entered demand facts remain in place"],
  ["release-avowprint-audit-recovery-20261216", "/avowprint", "signed recipients remain protected", "only when Whip is acquiring"],
] as const;

describe("three-area audit source-only team updates", () => {
  it.each(cases)("keeps %s concise, dated and linked to its affected tool", (id, href, first, second) => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === id);
    expect(notes).toHaveLength(1);
    const note = notes[0];
    expect(note.source).toBe("release");
    expect(new Date(note.publishedAt).toISOString().slice(0, 10)).toBe("2026-12-16");
    expect(note.actionHref).toBe(href);
    expect(note.message).toContain(first);
    expect(note.message).toContain(second);
    expect(note.message.length).toBeLessThan(400);
    expect(note.message).not.toMatch(/all issues|every PDF|guaranteed|live now|published now|inbox delivered/i);
  });
});

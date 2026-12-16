import { describe, expect, it } from "vitest";
import { TEAM_RELEASE_NOTES } from "../shared/teamReleaseNotes";

const cases = [
  ["release-claims-direct-google-signin-20261215", "/", "Google work account", "separate from company AvowPrint", "2026-12-15"],
  ["release-native-avowprint-docx-compatibility-20261215", "/avowprint", "generic file type", "retains the original", "2026-12-15"],
  ["release-insurance-direct-header-swap-20261215", "/doc-generator?tab=estimate-header-swap", "Insurance Direct", "mixed warranty pages", "2026-12-15"],
  ["release-native-avowprint-static-navigation-20261216", "/avowprint", "invisible, stale local navigation", "unsafe inputs stay blocked", "2026-12-16"],
] as const;

describe("Claims sign-in and exact-upload follow-up team notes", () => {
  it.each(cases)("keeps %s concise, dated and linked to its actual affected page", (id, href, first, second, date) => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === id);
    expect(notes).toHaveLength(1);
    const note = notes[0];
    expect(note.source).toBe("release");
    expect(new Date(note.publishedAt).toISOString().slice(0, 10)).toBe(date);
    expect(note.actionHref).toBe(href);
    expect(note.message).toContain(first);
    expect(note.message).toContain(second);
    expect(note.message.length).toBeLessThan(500);
    expect(note.message).not.toMatch(/every PDF|all PDFs|guaranteed|instant|live now|published now/i);
  });
});

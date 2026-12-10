import { describe, expect, it } from "vitest";
import { TEAM_RELEASE_NOTES } from "../shared/teamReleaseNotes";
describe("company Google release note", () => {
  it("provides one dated affected-page link and both exact company domains", () => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === "release-avowprint-company-google-20261209");
    expect(notes).toHaveLength(1);
    expect(notes[0].actionHref).toBe("/avowprint/workspace");
    expect(notes[0].publishedAt).toBe(Date.parse("2026-12-09T23:10:00Z"));
    expect(notes[0].message).toContain("drivewhip.com");
    expect(notes[0].message).toContain("drivewhip.page");
    expect(notes[0].message).not.toContain("invitations still controlling access");
    expect(notes[0].message).toContain("one entry check");
    expect(notes[0].message).toContain("Claims and external signing keep their existing login methods");
  });
  it("announces invitation-free entry, scratch documents, templates and folders with one dated company-page link", () => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === "release-avowprint-open-folders-20261209");
    expect(notes).toHaveLength(1); expect(notes[0].actionHref).toBe("/avowprint/workspace");
    expect(notes[0].publishedAt).toBe(Date.parse("2026-12-10T03:26:57Z"));
    for (const phrase of ["drivewhip.com", "drivewhip.page", "without an invitation", "from scratch", "templates", "folders", "completed PDFs stay locked"]) expect(notes[0].message).toContain(phrase);
  });
  it("announces reusable company workflows and a single reviewed document with locked completed copies", () => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === "release-avowprint-workflows-20261209");
    expect(notes).toHaveLength(1); expect(notes[0].actionHref).toBe("/avowprint/workspace");
    expect(notes[0].publishedAt).toBe(Date.parse("2026-12-10T04:12:00Z"));
    for (const phrase of ["reusable document workflows", "attachment requirements", "signer roles", "optional written cover", "multiple PDFs", "one reviewed signing document", "completed copies locked", "Total Loss stays in Claims Desk"]) expect(notes[0].message).toContain(phrase);
  });
  it("announces v2 source formats and actual company overview without claiming pending Google setup is live", () => {
    const notes = TEAM_RELEASE_NOTES.filter(note => note.id === "release-avowprint-company-v2-20261209");
    expect(notes).toHaveLength(1); expect(notes[0].actionHref).toBe("/avowprint/workspace");
    expect(notes[0].publishedAt).toBe(Date.parse("2026-12-10T05:44:00Z"));
    for (const phrase of ["current file totals", "recent documents", "PDF, DOCX, PNG or JPEG", "Google Drive import is included", "after its separate Google connection is configured"]) expect(notes[0].message).toContain(phrase);
    expect(notes[0].message).not.toContain("avowprint.drivewhip.com");
  });
});

import { describe, expect, it } from "vitest";
import { TEAM_RELEASE_NOTES } from "../../../shared/teamReleaseNotes";

const currentIds = ["release-subro-photos-packet-20261216", "release-claims-google-sidebar-20261216", "release-avowprint-word-tagged-pdf-20261216", "release-header-swap-runtime-20261216", "release-docgen-draft-saves-20261216", "release-lou-scratch-calculator-20261216", "release-dv-report-compatibility-20261216"];

describe("December 16 current repair team notes", () => {
  it.each(currentIds)("%s has one compact dated affected-page update", id => {
    const matches = TEAM_RELEASE_NOTES.filter(note => note.id === id);
    expect(matches).toHaveLength(1);
    const note = matches[0];
    expect(note.source).toBe("release");
    expect(note.publishedAt).toBeGreaterThanOrEqual(Date.parse("2026-12-16T00:00:00Z"));
    expect(note.publishedAt).toBeLessThan(Date.parse("2026-12-17T00:00:00Z"));
    expect(note.message.length).toBeLessThan(600);
    expect(note.message.match(/[.!?](?:\s|$)/g)).toHaveLength(2);
    expect(note.actionHref).toMatch(/^\/(?!\/)/);
  });

  it("retains required photos, exact strict ZIP policy and resource guidance", () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === currentIds[0])!;
    expect(note.actionHref).toBe("/doc-generator?tab=subro-demand");
    expect(note.message).toContain("recognize claim photos directly in an uploaded image report");
    expect(note.message).toContain("without requiring the same PDF twice");
    expect(note.message.toLowerCase()).toContain("reviewed pdf/zip downloads");
    expect(note.message).toContain("single Upload photos area for a JPEG/PNG batch or one photos PDF");
    expect(note.message).not.toContain("More photo evidence");
    expect(note.message).toContain("estimates above $5,000 require it");
    expect(note.message).toContain("original sources and individual photos");
    expect(note.message).toContain("existing review and resource limits preserved");
  });

  it("links Google/sidebar guidance to Claims without disclosing staff records", () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === currentIds[1])!;
    expect(note.actionHref).toBe("/");
    expect(note.message).toContain("both Whip work-email domains");
    expect(note.message).toContain("sidebar install shortcut is removed");
    expect(note.message).toContain("sign-in page and mobile header");
    expect(note.message).not.toMatch(/tim\.chan|1020487|197460014|90001/);
  });

  it("links shared Word/PDF compatibility to AP and preserves original/signing safeguards", () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === currentIds[2])!;
    expect(note.actionHref).toBe("/avowprint");
    expect(note.message).toContain("Word metadata");
    expect(note.message).toContain("tagged PDF");
    expect(note.message).toContain("Original uploads stay untouched");
    expect(note.message).toContain("signing checks remain required");
    expect(note.message).not.toMatch(/SamplePDRelease|CarrierSubrogee|d59432d|d48d0ee/);
  });

  it("links Header title and paired downloads while preserving original integrity and review gates", () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === currentIds[3])!;
    expect(note.actionHref).toBe("/doc-generator?tab=estimate-header-swap");
    expect(note.message).toContain("keeps the source document title by default");
    expect(note.message).toContain("free-edit document title in Header settings");
    expect(note.message).toContain("Final Bill, Estimate of Record or Supplement 1/2/3");
    expect(note.message).toContain("reviewed estimate and image report separately or together as one PDF");
    expect(note.message).toContain("originals, integrity checks");
    expect(note.message).toContain("before-and-after review");
    expect(note.message).toContain("stay intact");
    expect(note.message).not.toMatch(/RO2549|SwigPyObject|cb72d617|e1bb820b/);
  });

  it("links DV compatibility to LOU and preserves report amounts and genuine conflict checks", () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === currentIds[6])!;
    expect(note.actionHref).toBe("/doc-generator?tab=lou-calculator");
    expect(note.message).toContain("PDF download labels");
    expect(note.message).toContain("equivalent CCC/Tesla");
    expect(note.message).toContain("report opinion amounts");
    expect(note.message).toContain("genuine claim or vehicle conflict checks");
    expect(note.message).not.toMatch(/662580|resolved|corrected pre-loss/i);
  });
});

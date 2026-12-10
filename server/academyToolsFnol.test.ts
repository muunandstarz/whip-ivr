import { describe, expect, it } from "vitest";
import { ACADEMY_TOOLS, getToolModule, toolMediaReady } from "../shared/academyToolsCatalog";
import { TOOL_ASSETS, validToolAsset } from "./academyToolsAssets";
import { TEAM_RELEASE_NOTES } from "../shared/teamReleaseNotes";

describe("owner-supplied upcoming FNOL walkthrough", () => {
  it("adds one independent module after the original nine", () => {
    expect(ACADEMY_TOOLS).toHaveLength(10);
    expect(ACADEMY_TOOLS.slice(0, 9).map(module => module.id)).toEqual(["tools-driveplus", "tools-snapsheet-queues-details", "tools-snapsheet-exposures", "tools-snapsheet-financials", "tools-snapsheet-notes", "tools-snapsheet-email", "tools-slack", "tools-claims-desk", "tools-claims-pulse"]);
    const module = getToolModule("tools-fnol-reporting")!;
    expect(module.title).toContain("upcoming"); expect(module.order).toBe(10); expect(toolMediaReady(module)).toBe(true);
  });
  it("retains original supplied video bytes and pins only private media", () => {
    const module = getToolModule("tools-fnol-reporting")!; const set = TOOL_ASSETS[module.id];
    expect(set.version).toBe(module.version); expect(set.video).toMatchObject({ bytes: 20114495, sha256: "70300c2da53f744ec2833f1f5288b3a1e17bc319b197ff22767f5cf2fdf5b4f7", mime: "video/mp4" });
    for (const asset of [set.video, set.captions, set.transcript]) expect(validToolAsset(asset)).toBe(true);
    expect(JSON.stringify(module)).not.toMatch(/private\/|Signature=|Token=|manus-storage/);
  });
  it("uses measured duration and narration chapter timing", () => {
    const media = getToolModule("tools-fnol-reporting")!.media!;
    expect(media.duration).toBe(362.479333); expect(media.chapters).toHaveLength(12);
    expect(media.chapters.find(chapter => chapter.title === "Start a third-party or representative report")!.start).toBe(240.66);
    expect(media.transcript.map(section => section.text).join(" ")).toContain("Receipt doesn't decide coverage or liability.");
    expect(media.transcript[0].text).toContain("Whip's accident and damage reporting tool");
  });
  it("links a compact dated team note directly to the new walkthrough", () => {
    const note = TEAM_RELEASE_NOTES.find(note => note.id === "release-academy-fnol-reporting-20261209")!;
    expect(note.publishedAt).toBe(Date.parse("2026-12-10T04:40:00Z"));
    expect(note.actionHref).toBe("/training?collection=tools&video=tools-fnol-reporting");
    expect(note.message).toContain("upcoming");
  });
});

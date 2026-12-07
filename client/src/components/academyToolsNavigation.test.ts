import { describe, expect, it } from "vitest";
import { ACADEMY_TOOLS } from "@shared/academyToolsCatalog";
import { academyCollectionHref, availableAcademyTool, readAcademyToolsNavigation } from "@shared/academyToolsNavigation";

const tool = ACADEMY_TOOLS[0];
const loaded = { ...tool, available: true };

describe("Academy Tools navigation", () => {
  it("defaults to the original lessons and ignores a video outside the tools collection", () => {
    expect(readAcademyToolsNavigation("")).toEqual({ collection: "lessons", videoId: null, videoRequested: false });
    expect(readAcademyToolsNavigation(`?video=${tool.id}`).videoId).toBeNull();
    expect(readAcademyToolsNavigation("?collection=unknown").collection).toBe("lessons");
  });
  it("accepts only a single ready canonical video id in the tools collection", () => {
    expect(readAcademyToolsNavigation(`?collection=tools&video=${tool.id}`)).toEqual({ collection: "tools", videoId: tool.id, videoRequested: true });
    for (const video of ["unknown", "https://example.com/video", "/api/academy-tools/tools-driveplus/video", "tools-driveplus/../video", ""]) {
      expect(readAcademyToolsNavigation(`?collection=tools&video=${encodeURIComponent(video)}`).videoId).toBeNull();
    }
    expect(readAcademyToolsNavigation(`?collection=tools&video=${tool.id}&video=${tool.id}`).videoId).toBeNull();
    expect(readAcademyToolsNavigation(`?collection=tools&collection=lessons&video=${tool.id}`).videoId).toBeNull();
  });
  it("requires the current loaded summary, ready media, and matching canonical revision", () => {
    expect(availableAcademyTool(tool.id, [loaded])).toBe(loaded);
    expect(availableAcademyTool(tool.id, undefined)).toBeUndefined();
    expect(availableAcademyTool(tool.id, [])).toBeUndefined();
    expect(availableAcademyTool("tools-unlisted", [{ ...loaded, id: "tools-unlisted" }])).toBeUndefined();
    expect(availableAcademyTool(tool.id, [{ ...loaded, available: false }])).toBeUndefined();
    expect(availableAcademyTool(tool.id, [{ ...loaded, media: null }])).toBeUndefined();
    expect(availableAcademyTool(tool.id, [{ ...loaded, version: "retired" }])).toBeUndefined();
    expect(availableAcademyTool(tool.id, [{ ...loaded, media: { ...tool.media!, videoUrl: "https://example.com/video" } }])).toBeUndefined();
    expect(availableAcademyTool(tool.id, [loaded, loaded])).toBeUndefined();
  });
  it("builds canonical Home links and only approved video identifiers", () => {
    expect(academyCollectionHref("tools")).toBe("/training?collection=tools");
    expect(academyCollectionHref("tools", "", tool.id)).toBe(`/training?collection=tools&video=${tool.id}`);
    expect(academyCollectionHref("tools", "", "unknown")).toBe("/training?collection=tools");
    expect(academyCollectionHref("lessons")).toBe("/training");
  });
  it("removes only collection/video when returning to Tools or Lessons", () => {
    const query = `?source=home&tag=one&collection=tools&tag=two&video=${tool.id}&mode=quiet`;
    const tools = new URL(academyCollectionHref("tools", query), "https://example.com");
    expect(tools.searchParams.get("collection")).toBe("tools");
    expect(tools.searchParams.has("video")).toBe(false);
    const lessons = new URL(academyCollectionHref("lessons", query), "https://example.com");
    expect(lessons.searchParams.has("collection")).toBe(false);
    expect(lessons.searchParams.has("video")).toBe(false);
    for (const url of [tools, lessons]) {
      expect(url.searchParams.get("source")).toBe("home");
      expect(url.searchParams.getAll("tag")).toEqual(["one", "two"]);
      expect(url.searchParams.get("mode")).toBe("quiet");
    }
  });
});

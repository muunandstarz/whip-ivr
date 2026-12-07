import { describe, expect, it } from "vitest";
import { ACADEMY_TOOLS } from "@shared/academyToolsCatalog";
import {
  academyCollectionHref,
  academyVideoHref,
  availableAcademyTool,
  readAcademyToolsNavigation,
  readAcademyVideoView,
  type AcademyVideoView,
} from "@shared/academyToolsNavigation";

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

describe("Academy video presentation navigation", () => {
  it.each(["page", "overlay", "side", "corner"] as const)("accepts the exact %s view independently of asset selection", view => {
    expect(readAcademyVideoView(`?view=${view}`)).toBe(view);
    expect(readAcademyVideoView(`view=${view}&source=home`)).toBe(view);
    expect(readAcademyToolsNavigation(`?view=${view}`)).toEqual({ collection: "lessons", videoId: null, videoRequested: false });
    expect(readAcademyToolsNavigation(`?collection=tools&video=${tool.id}&view=${view}`)).toEqual({ collection: "tools", videoId: tool.id, videoRequested: true });
  });

  it("defaults absent, empty, unrecognized, URL-like, or case/whitespace-altered views to page", () => {
    expect(readAcademyVideoView("")).toBe("page");
    expect(readAcademyVideoView("?source=home")).toBe("page");
    expect(readAcademyVideoView("?VIEW=overlay")).toBe("page");
    for (const value of ["", "modal", "fullscreen", "Overlay", "SIDE", "Corner", " overlay", "overlay ", "side\n", "https://example.com/video", "javascript:alert(1)", "/overlay", "../corner", "overlay,side"]) {
      expect(readAcademyVideoView(`?view=${encodeURIComponent(value)}`)).toBe("page");
    }
  });

  it.each(["page", "overlay", "side", "corner"] as const)("fails closed on repeated %s views, including identical values and either ordering", view => {
    for (const other of ["page", "overlay", "side", "corner", "", "unknown"]) {
      expect(readAcademyVideoView(`?view=${view}&view=${other}`)).toBe("page");
      expect(readAcademyVideoView(`?view=${other}&view=${view}`)).toBe("page");
    }
    expect(readAcademyVideoView(`?view=${view}&view=${view}&view=${view}`)).toBe("page");
    expect(readAcademyVideoView(`?view=${view}&%76iew=${view}`)).toBe("page");
  });

  it.each(["page", "overlay", "side", "corner"] as const)("builds one canonical video and %s view while retaining unrelated repeated parameters", view => {
    const query = "?source=home&tag=one&collection=lessons&tag=two&video=unknown&video=other&view=overlay&view=side&mode=quiet&q=claims+%26+review&blank=";
    const url = new URL(academyVideoHref(tool.id, view, query), "https://example.com");
    expect(url.origin).toBe("https://example.com");
    expect(url.pathname).toBe("/training");
    expect(url.hash).toBe("");
    expect(url.searchParams.getAll("collection")).toEqual(["tools"]);
    expect(url.searchParams.getAll("video")).toEqual([tool.id]);
    expect(url.searchParams.getAll("view")).toEqual(view === "page" ? [] : [view]);
    expect(readAcademyVideoView(url.search)).toBe(view);
    expect(readAcademyToolsNavigation(url.search).videoId).toBe(tool.id);
    expect(url.searchParams.get("source")).toBe("home");
    expect(url.searchParams.getAll("tag")).toEqual(["one", "two"]);
    expect(url.searchParams.get("mode")).toBe("quiet");
    expect(url.searchParams.get("q")).toBe("claims & review");
    expect(url.searchParams.get("blank")).toBe("");
  });

  it("uses page as the compact canonical link and emits no media URL", () => {
    expect(academyVideoHref(tool.id, "page")).toBe(`/training?collection=tools&video=${tool.id}`);
    expect(academyVideoHref(tool.id, "overlay")).toBe(`/training?collection=tools&video=${tool.id}&view=overlay`);
    expect(academyVideoHref(tool.id, "page", "?view=corner")).toBe(`/training?collection=tools&video=${tool.id}`);
  });

  it("never treats a presentation view as permission to select unknown or URL-like video ids", () => {
    for (const id of ["", "unknown", "tools-unlisted", "https://example.com/video", "//evil.example/video", "javascript:alert(1)", `/api/academy-tools/${tool.id}/video`, `${tool.id}/../video`, `${tool.id}&video=tools-unlisted`, `${tool.id}#overlay`, `%${tool.id}`, `${tool.id} `]) {
      for (const view of ["page", "overlay", "side", "corner"] satisfies AcademyVideoView[]) {
        const url = new URL(academyVideoHref(id, view, `?source=home&video=${tool.id}&view=overlay`), "https://example.com");
        expect(url.pathname).toBe("/training");
        expect(url.searchParams.getAll("collection")).toEqual(["tools"]);
        expect(url.searchParams.has("video")).toBe(false);
        expect(url.searchParams.has("view")).toBe(false);
        expect(url.searchParams.get("source")).toBe("home");
        expect(readAcademyToolsNavigation(url.search).videoId).toBeNull();
      }
    }
  });

  it.each(["tools", "lessons"] as const)("removes every presentation view when returning to the %s collection", collection => {
    const query = `?source=home&tag=one&view=overlay&collection=tools&video=${tool.id}&tag=two&view=corner&mode=quiet`;
    const url = new URL(academyCollectionHref(collection, query), "https://example.com");
    expect(url.pathname).toBe("/training");
    expect(url.searchParams.getAll("collection")).toEqual(collection === "tools" ? ["tools"] : []);
    expect(url.searchParams.has("video")).toBe(false);
    expect(url.searchParams.has("view")).toBe(false);
    expect(readAcademyVideoView(url.search)).toBe("page");
    expect(url.searchParams.get("source")).toBe("home");
    expect(url.searchParams.getAll("tag")).toEqual(["one", "two"]);
    expect(url.searchParams.get("mode")).toBe("quiet");
  });

  it("removes stale views even when a canonical video is explicitly retained", () => {
    const url = new URL(academyCollectionHref("tools", "?view=overlay&view=side&source=home", tool.id), "https://example.com");
    expect(url.searchParams.getAll("video")).toEqual([tool.id]);
    expect(url.searchParams.has("view")).toBe(false);
    expect(url.searchParams.get("source")).toBe("home");
    expect(readAcademyToolsNavigation(url.search).videoId).toBe(tool.id);
  });
});

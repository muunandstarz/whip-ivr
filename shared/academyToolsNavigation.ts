import { getToolModule, toolMediaReady, type ToolModule } from "./academyToolsCatalog";

export type AcademyCollection = "lessons" | "tools";
export type AcademyVideoView = "page" | "overlay" | "side" | "corner";

/** Presentation is not an asset selector or a progress signal. */
export function readAcademyVideoView(search: string): AcademyVideoView {
  const values = new URLSearchParams(search).getAll("view");
  return values.length === 1 && ["overlay", "side", "corner"].includes(values[0])
    ? values[0] as AcademyVideoView : "page";
}

export function academyVideoHref(id: string, view: AcademyVideoView, search = "") {
  const href = academyCollectionHref("tools", search, id);
  const [path, query] = href.split("?");
  const params = new URLSearchParams(query);
  if (params.has("video") && view !== "page") params.set("view", view);
  return `${path}${params.size ? `?${params}` : ""}`;
}

/** Query values are identifiers, never media URLs. Ambiguous values fail closed. */
export function readAcademyToolsNavigation(search: string) {
  const params = new URLSearchParams(search);
  const collections = params.getAll("collection");
  const collection: AcademyCollection =
    collections.length === 1 && collections[0] === "tools" ? "tools" : "lessons";
  const videos = params.getAll("video");
  const requested = collection === "tools" && videos.length === 1 ? videos[0] : null;
  const module = requested ? getToolModule(requested) : undefined;
  return {
    collection,
    videoId: module && toolMediaReady(module) ? module.id : null,
    videoRequested: collection === "tools" && params.has("video"),
  };
}

/** Resolve afresh against the current viewer summary; never retain a stale module. */
export function availableAcademyTool<T extends ToolModule & { available: boolean }>(
  id: string | null | undefined,
  modules: readonly T[] | undefined
): T | undefined {
  const canonical = id ? getToolModule(id) : undefined;
  if (!canonical || !toolMediaReady(canonical) || !modules) return undefined;
  const matches = modules.filter(module => module.id === canonical.id);
  if (matches.length !== 1) return undefined;
  const module = matches[0];
  return module.available === true && module.version === canonical.version && toolMediaReady(module)
    ? module
    : undefined;
}

/** Keep unrelated query parameters when moving between Academy collections. */
export function academyCollectionHref(
  collection: AcademyCollection,
  search = "",
  videoId?: string | null
) {
  const params = new URLSearchParams(search);
  params.delete("collection");
  params.delete("video");
  params.delete("view");
  if (collection === "tools") {
    params.set("collection", "tools");
    const module = videoId ? getToolModule(videoId) : undefined;
    if (module && toolMediaReady(module)) params.set("video", module.id);
  }
  const query = params.toString();
  return `/training${query ? `?${query}` : ""}`;
}

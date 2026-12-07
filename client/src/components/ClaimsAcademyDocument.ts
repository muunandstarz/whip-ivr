import { getAcademyModule } from "@shared/trainingAcademy";
import {
  academyAppOrigin,
  academyEmbeddedDocument,
} from "@shared/trainingAcademySecurity";

/** No caller-provided URL, proxy, redirect, persistent body cache or public copy. */
export async function fetchAcademyDocument(
  moduleId: string,
  appOrigin: string,
  signal: AbortSignal
): Promise<string> {
  const origin = academyAppOrigin(appOrigin);
  const module = getAcademyModule(moduleId);
  const expectedPath = `/api/training-academy/modules/${encodeURIComponent(moduleId)}`;
  if (!module || module.moduleHref !== expectedPath)
    throw new Error("Unknown academy module");
  const expectedUrl = new URL(expectedPath, origin);
  if (expectedUrl.origin !== origin)
    throw new Error("Invalid academy module origin");
  signal.throwIfAborted();
  const response = await fetch(expectedUrl.href, {
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal,
  });
  signal.throwIfAborted();
  if (
    !response.ok ||
    response.status !== 200 ||
    response.redirected ||
    (response.url && response.url !== expectedUrl.href) ||
    response.headers
      .get("content-type")
      ?.split(";", 1)[0]
      .trim()
      .toLowerCase() !== "text/html"
  )
    throw new Error("Protected academy HTML unavailable");
  const html = await response.text();
  signal.throwIfAborted();
  // A 200 text/html login/error page is not a lesson. Inspect JSON only, never
  // execute fetched source in the app origin. These signatures exist in all 36
  // unchanged native lessons and must agree with the catalog-selected route.
  const single = /\bconst SINGLE=(\{[^\r\n]*?\});/.exec(html);
  if (
    !single ||
    JSON.parse(single[1]).id !== moduleId ||
    !html.includes("source:'whip-claims-academy'") ||
    !html.includes("emit('ready',{slides:beatsEl().length})")
  )
    throw new Error("Protected academy lesson identity mismatch");
  return academyEmbeddedDocument(html, origin, module.id);
}

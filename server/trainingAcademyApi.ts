import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Express, RequestHandler } from "express";
import { ACADEMY_MODULES, getAcademyModule } from "../shared/trainingAcademy";
import { sdk } from "./_core/sdk";
import { enhanceAcademyLessonDelivery } from "./trainingAcademyActiveReading";

/** Verified from this project's returned storage signed URL; no wildcard media hosts. */
export const ACADEMY_IMAGE_CDN_ORIGIN = "https://d36hbw14aib5lz.cloudfront.net";
/** The source uses inline event handlers/styles. Inline execution is allowed, but
 * no external script, eval, network connections, forms, objects or child frames.
 * Opaque sandbox blocks access to parent DOM, auth/session storage and cookies.
 * The Google stylesheet/font hosts appear in the supplied source, unchanged.
 */
export const ACADEMY_CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "sandbox allow-scripts",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  `img-src 'self' ${ACADEMY_IMAGE_CDN_ORIGIN}`,
  "connect-src 'none'",
  "frame-src 'none'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

// Never join request parameters into a filesystem path, even after validation.
const files = new Map(ACADEMY_MODULES.map(module => [
  module.id as string,
  path.resolve(process.cwd(), "server", "trainingAcademy", "modules", module.file),
]));
export const academyModuleHandler: RequestHandler = async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "no-referrer");
  res.set("X-Frame-Options", "SAMEORIGIN");
  const user = await sdk.authenticateRequest(req).catch(() => null);
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0 || (user as typeof user & { isCron?: boolean }).isCron) {
    res.status(401).type("text/plain").send("Sign in to open Claims Academy.");
    return;
  }
  const id = typeof req.params.id === "string" ? req.params.id : "";
  const file = getAcademyModule(id) ? files.get(id) : undefined;
  if (!file) {
    res.status(404).type("text/plain").send("Training module not found.");
    return;
  }
  try {
    const html = await readFile(file, "utf8");
    res.set("Content-Security-Policy", ACADEMY_CONTENT_SECURITY_POLICY);
    res.status(200).type("html").send(enhanceAcademyLessonDelivery(id, html));
  } catch {
    res.status(503).type("text/plain").send("This training module is temporarily unavailable.");
  }
};

export function registerTrainingAcademyApi(app: Express) {
  app.get("/api/training-academy/modules/:id", academyModuleHandler);
}

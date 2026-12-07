import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Express, RequestHandler } from "express";
import { ACADEMY_MODULES, getAcademyModule } from "../shared/trainingAcademy";
import { sdk } from "./_core/sdk";
import { registerAcademyToolsApi } from "./academyToolsApi";

import { hydratePulseLessonImages } from "./trainingAcademyPulseImages";
import { academyModuleContentSecurityPolicy } from "../shared/trainingAcademySecurity";
export { ACADEMY_CONTENT_SECURITY_POLICY, ACADEMY_IMAGE_CDN_ORIGIN } from "../shared/trainingAcademySecurity";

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
  if (id === "o-pulse" && Object.keys(req.query).length) {
    res.status(404).type("text/plain").send("Training module not found.");
    return;
  }
  const controller = new AbortController();
  const stop = () => { if (!res.writableEnded) controller.abort(); };
  if (id === "o-pulse") res.once("close", stop);
  try {
    let html = await readFile(file, "utf8");
    if (id === "o-pulse") html = await hydratePulseLessonImages(html, controller.signal);
    res.set("Content-Security-Policy", academyModuleContentSecurityPolicy(id));
    res.status(200).type("html").send(html);
  } catch {
    res.status(503).type("text/plain").send("This training module is temporarily unavailable.");
  } finally {
    res.off("close", stop);
  }
};

export function registerTrainingAcademyApi(app: Express) {
  app.get("/api/training-academy/modules/:id", academyModuleHandler);
  registerAcademyToolsApi(app);
}

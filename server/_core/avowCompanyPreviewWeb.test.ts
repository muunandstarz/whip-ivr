import express from "express";
import fs from "node:fs";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AVOW_COMPANY_MANIFEST, AVOW_COMPANY_TOUCH_ICON } from "../../shared/avowCompanyPwa";

const template = fs.readFileSync("client/index.html", "utf8");
let server: Server | undefined;
afterEach(async () => {
  if (server) { server.closeAllConnections(); await new Promise<void>(done => server!.close(() => done())); server = undefined; }
  vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.resetModules();
});
async function surface(mode: string, marked: boolean) {
  vi.resetModules(); vi.stubEnv("NODE_ENV", mode);
  vi.spyOn(fs, "existsSync").mockReturnValue(marked);
  const web = await import("./avowCompanyWeb");
  const business = vi.fn(); const app = express();
  app.use(web.createCompanyAvowApiGate());
  app.use(web.createCompanyAvowWebMiddleware(async () => template));
  app.get("/api/avowprint/drive/readiness", (_req, res) => res.status(401).json({ error: "Sign in required." }));
  app.post("/api/upload/document", (_req, res) => { business(); res.json({ accepted: true }); });
  app.get("/manus-routes.json", (_req, res) => res.json({ routes: [{ path: "/claims-workspace" }] }));
  app.use((_req, res) => res.type("html").send(template));
  server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  return { ...web, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, business };
}
describe("task-only company Preview HTTP surface", () => {
  it("brands local root and exposes only company pages and route JSON without bypassing authorization", async () => {
    const s = await surface("development", true);
    const root = await fetch(s.base + "/");
    expect(root.status).toBe(200);
    const html = await root.text();
    expect(html).toContain("<title>AvowPrint by Whip</title>");
    expect(html).toContain(`<link rel="manifest" href="${AVOW_COMPANY_MANIFEST}" />`);
    expect(html).toContain(`<link rel="apple-touch-icon" sizes="180x180" href="${AVOW_COMPANY_TOUCH_ICON}" />`);
    const routes = await fetch(s.base + "/manus-routes.json");
    expect(routes.status).toBe(200); expect(await routes.json()).toEqual(s.COMPANY_AVOW_ROUTES);
    for (const path of ["/claims-workspace", "/training", "/avowprint", "/missing.js"]) {
      const r = await fetch(s.base + path); expect(r.status).toBe(404); expect(await r.text()).not.toContain("Claims Desk");
    }
    const blocked = await fetch(s.base + "/api/upload/document", { method: "POST", body: "broken JSON" });
    expect(blocked.status).toBe(404); expect(s.business).not.toHaveBeenCalled();
    expect((await fetch(s.base + "/api/avowprint/drive/readiness")).status).toBe(401);
    expect(s.companyAvowPageStatus("/__manus__/debug-collector.js")).toBeNull();
    expect(s.companyAvowPageStatus("/__manus__/logs")).toBeNull();
    expect(s.companyAvowPageStatus("/__manus__/unrelated")).toBe(404);
  });
  it.each([["development", false], ["production", true], ["test", true]] as const)("leaves shared root, manifest and API unchanged in %s with marker %s", async (mode, marked) => {
    const s = await surface(mode, marked);
    expect(await (await fetch(s.base + "/")).text()).toBe(template);
    expect(await (await fetch(s.base + "/manus-routes.json")).json()).toEqual({ routes: [{ path: "/claims-workspace" }] });
    expect((await fetch(s.base + "/api/upload/document", { method: "POST" })).status).toBe(200);
    expect(s.business).toHaveBeenCalledOnce();
    expect(s.companyAvowPageStatus("/__manus__/logs")).toBe(404);
    expect(s.isCompanyAvowWebRequest({ headers: { host: "avowprint.drivewhip.com" } } as any)).toBe(true);
  });
});

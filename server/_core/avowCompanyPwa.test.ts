import express from "express";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AVOW_COMPANY_FAVICON } from "../../shared/avowCompanyBrand";
import { AVOW_COMPANY_HEAD_BACKUP, AVOW_COMPANY_MANIFEST, AVOW_COMPANY_PWA_ASSETS, AVOW_COMPANY_TOUCH_ICON, AVOW_WORKSPACE_MANIFEST, companyAvowManifestForSurface } from "../../shared/avowCompanyPwa";
import { brandCompanyAvowHtml, companyAvowPageStatus, createCompanyAvowApiGate, createCompanyAvowWebMiddleware } from "./avowCompanyWeb";
import { classifyHttpApplicationAccess, createHttpApplicationGate } from "./index";

const company = "avowprint.drivewhip.com";
const template = readFileSync("client/index.html", "utf8");
const platformLink = '<link rel="manifest" href="/__manus/pwa/manifest.webmanifest" />';
const sharedTemplate = template.replace("</head>", `${platformLink}<link rel="apple-touch-icon" href="/claims-touch.png" /><meta name="theme-color" content="#123456" /></head>`);
let server: Server | undefined;
afterEach(async () => {
  if (!server) return;
  server.closeAllConnections();
  await new Promise<void>(done => server!.close(() => done()));
  server = undefined;
});
function get(base: string, path: string, host: string, method = "GET", extraHeaders: Record<string, string> = {}): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = request(base + path, { method, headers: { Host: host, ...extraHeaders } }, res => {
      const chunks: Buffer[] = [];
      res.on("data", chunk => chunks.push(Buffer.from(chunk)));
      res.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: res.statusCode, headers: res.headers as Record<string, string> })));
      res.on("error", reject);
    });
    req.on("error", reject); req.end();
  });
}
async function surface() {
  const authenticate = vi.fn(async () => { throw new Error("Synthetic anonymous actor"); });
  const claims = vi.fn(); const access = vi.fn(); const business = vi.fn();
  const app = express();
  app.use(createCompanyAvowApiGate());
  app.use(createHttpApplicationGate({ authenticate, claims, access }));
  app.use(createCompanyAvowWebMiddleware(async () => sharedTemplate));
  app.use(express.static("client/public"));
  app.get("/api/upload/document", (_req, res) => { business(); res.json({ unexpected: true }); });
  app.get("/__manus/pwa/manifest.webmanifest", (_req, res) => res.type("application/manifest+json").json({ id: "/", name: "Claims Desk", start_url: "/" }));
  app.use((_req, res) => res.type("html").send(sharedTemplate));
  server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, authenticate, claims, access, business };
}

describe("AvowPrint install identity and launch artwork", () => {
  it.each([[AVOW_COMPANY_MANIFEST, "/"], [AVOW_WORKSPACE_MANIFEST, "/avowprint/"]])("uses stable company identity and scope in %s", (path, scope) => {
    const manifest = JSON.parse(readFileSync(`client/public${path}`, "utf8"));
    expect(manifest).toMatchObject({ id: "/avowprint/workspace", name: "AvowPrint by Whip", short_name: "AvowPrint", start_url: "/avowprint/workspace", scope, display: "standalone", theme_color: "#ffffff", background_color: "#ffffff" });
    expect(manifest.icons).toEqual([
      { src: "/avowprint-install-a-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/avowprint-install-a-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ]);
    for (const key of ["id", "start_url", "scope"]) expect(manifest[key]).not.toMatch(/[?#]|synthetic|token|rental|claims/i);
    const rental = JSON.parse(readFileSync("client/public/rental-handoff.webmanifest", "utf8"));
    expect(manifest.id).not.toBe(rental.id);
    expect(manifest.id).not.toBe("/");
    expect(rental).toMatchObject({ id: "/rental-handoff", start_url: "/rental-handoff", name: "MetroCars Rental Handoff" });
    expect(rental.icons.every((icon: { src: string }) => !icon.src.includes("avowprint"))).toBe(true);
  });
  it.each([180, 192, 512])("retains the accepted official A and white background at %ipx", async size => {
    const bytes = readFileSync(`client/public/avowprint-install-a-${size}.png`);
    expect(await sharp(bytes).metadata()).toMatchObject({ format: "png", width: size, height: size, hasAlpha: false });
    const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    for (const offset of [0, (info.width - 1) * info.channels, (info.width * (info.height - 1)) * info.channels, (info.width * info.height - 1) * info.channels]) expect(Array.from(data.subarray(offset, offset + 3))).toEqual([255, 255, 255]);
    // Same mark, not a new wordmark: downsample both to compare their silhouette.
    const actual = await sharp(bytes).resize(64, 64).greyscale().raw().toBuffer();
    const expected = await sharp(readFileSync(`client/public${AVOW_COMPANY_FAVICON}`)).resize(64, 64).greyscale().raw().toBuffer();
    const meanError = actual.reduce((sum, value, index) => sum + Math.abs(value - expected[index]), 0) / actual.length;
    expect(meanError).toBeLessThan(2);
  });
  it("replaces platform install metadata before React and leaves only one active company manifest", () => {
    const html = brandCompanyAvowHtml(sharedTemplate);
    expect(html.match(/<link[^>]+rel="manifest"[^>]*>/g)).toEqual([`<link rel="manifest" href="${AVOW_COMPANY_MANIFEST}" />`]);
    expect(html).not.toContain("/__manus/pwa/manifest.webmanifest");
    expect(html).not.toContain("/claims-touch.png");
    expect(html).not.toContain("#123456");
    expect(html).toContain(`<link rel="apple-touch-icon" sizes="180x180" href="${AVOW_COMPANY_TOUCH_ICON}" />`);
    expect(html).toContain('<meta name="apple-mobile-web-app-title" content="AvowPrint" />');
    expect(html).toContain('<meta name="theme-color" content="#ffffff" />');
    expect(html.indexOf('rel="manifest"')).toBeLessThan(html.indexOf('<div id="root">'));
    expect(html).toContain('<script type="module" src="/src/main.tsx"></script>');
  });
  it("preserves inert shared install metadata for SPA exit without making it active", () => {
    const html = brandCompanyAvowHtml(sharedTemplate, AVOW_WORKSPACE_MANIFEST);
    expect(html).toContain(`<template id="${AVOW_COMPANY_HEAD_BACKUP}"><title>Claims Desk</title>`);
    expect(html).toContain(platformLink);
    expect(html).toContain(`<link rel="manifest" href="${AVOW_WORKSPACE_MANIFEST}" />`);
  });
});

describe("AvowPrint PWA public availability and app isolation", () => {
  it("serves exact manifest/icon bytes for anonymous GET/HEAD with correct MIME types and no authentication or business work", async () => {
    const s = await surface();
    for (const host of [company, "whipclaimsivr.com", "preview.manus.computer"]) {
      for (const path of AVOW_COMPANY_PWA_ASSETS) {
        expect(companyAvowPageStatus(path)).toBeNull();
        expect(classifyHttpApplicationAccess("GET", path)).toBe("static");
        const response = await get(s.base, path, host);
        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toMatch(path.endsWith(".png") ? /^image\/png/ : /^application\/manifest\+json/);
        expect(Buffer.from(await response.arrayBuffer())).toEqual(readFileSync(`client/public${path}`));
        const head = await get(s.base, path, host, "HEAD");
        expect(head.status).toBe(200); expect(await head.text()).toBe("");
      }
    }
    for (const spy of [s.authenticate, s.claims, s.access, s.business]) expect(spy).not.toHaveBeenCalled();
  });
  it("brands exact company host root/deep links and shared company paths, not Claims, Rental or lookalikes", async () => {
    const s = await surface();
    for (const path of ["/", "/index.html", "/avowprint/workspace", "/avowprint/workspace/synthetic-file?private=not-in-manifest", "/avowprint/join", "/avowprint/sign"]) {
      const response = await get(s.base, path, company);
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain(`<link rel="manifest" href="${AVOW_COMPANY_MANIFEST}" />`);
      expect(html).not.toContain("not-in-manifest");
    }
    for (const host of ["whipclaimsivr.com", "preview.manus.computer"]) {
      for (const path of ["/avowprint/workspace", "/avowprint/workspace/", "/avowprint/workspace/synthetic-file", "/avowprint/join", "/avowprint/sign"]) {
        const response = await get(s.base, path, host);
        expect(response.status).toBe(200);
        expect(await response.text()).toContain(`<link rel="manifest" href="${AVOW_WORKSPACE_MANIFEST}" />`);
      }
      for (const path of ["/", "/index.html", "/claims-workspace", "/rental-handoff", "/rental-handoff/synthetic", "/avowprint", "/avowprint/workspace-other", "/avowprint/workspace/extra/nested", "/avowprint/workspace/%2fother"]) expect(await (await get(s.base, path, host)).text()).toBe(sharedTemplate);
      expect(await (await get(s.base, "/__manus/pwa/manifest.webmanifest", host)).json()).toMatchObject({ id: "/", name: "Claims Desk" });
    }
    expect(await (await get(s.base, "/", `${company}.evil.test`)).text()).toBe(sharedTemplate);
    const forwarded = await get(s.base, "/", "internal-service:3000", "GET", { "x-forwarded-host": company });
    expect(await forwarded.text()).toContain(`<link rel="manifest" href="${AVOW_COMPANY_MANIFEST}" />`);
    expect((await get(s.base, "/api/upload/document", company)).status).toBe(404);
    expect((await get(s.base, "/api/upload/document", "whipclaimsivr.com")).status).toBe(401);
    expect(s.business).not.toHaveBeenCalled();
  });
  it.each(["/avowprint-install-a-513.png", "/avowprint-company.webmanifest/", "/avowprint-install-a-192.png/private", "/avowprint-install-a-192.png%2f", "/avowprint-install-a-192.png\\private", "/rental-handoff.webmanifest"])("does not broaden company static availability to %s", path => {
    expect(companyAvowPageStatus(path)).toBe(404);
  });
  it.each(["/", "/claims-workspace", "/rental-handoff", "/avowprint", "/avowprint/workspaceX", "/avowprint/workspace/extra/nested", "/avowprint/workspace/%2f", "/avowprint/workspace\\private"])("does not select an Avow manifest for unrelated shared path %s", path => {
    expect(companyAvowManifestForSurface(false, path)).toBeNull();
  });
});

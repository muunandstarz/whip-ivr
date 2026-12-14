import express from "express";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { request as httpRequest } from "node:http";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { brandCompanyAvowHtml, companyAvowApiAllowed, companyAvowPageStatus, createCompanyAvowApiGate, createCompanyAvowWebMiddleware, isCompanyAvowWebRequest } from "./avowCompanyWeb";
import { AVOW_COMPANY_FAVICON } from "../../shared/avowCompanyBrand";
import sharp from "sharp";

const company = "avowprint.drivewhip.com";
const template = readFileSync("client/index.html", "utf8");
let server: Server | undefined;
function hostRequest(url: string, host: string): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, { headers: { Host: host } }, res => {
      const chunks: Buffer[] = [];
      res.on("data", chunk => chunks.push(Buffer.from(chunk)));
      res.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: res.statusCode, headers: res.headers as Record<string, string> })));
      res.on("error", reject);
    });
    req.on("error", reject); req.end();
  });
}
afterEach(async () => {
  if (!server) return;
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
  server = undefined;
});

describe("company-only web presentation", () => {
  it.each([company, `${company}:443`])("identifies the fixed company host %s", host => {
    expect(isCompanyAvowWebRequest({ headers: { host } } as any)).toBe(true);
    expect(isCompanyAvowWebRequest({ headers: { host: "internal-service:3000", "x-forwarded-host": host } } as any)).toBe(true);
  });
  it.each(["whipclaimsivr.com", "www.whipclaimsivr.com", "unknown.example", `${company}.evil.test`, `${company}.`, `${company}:8443`, `evil.test, ${company}`])("never opts in other or malformed host %s", host => {
    expect(isCompanyAvowWebRequest({ headers: { host, "x-forwarded-host": host } } as any)).toBe(false);
  });
  it("does not use Origin or array-shaped hints to authorize presentation", () => {
    expect(isCompanyAvowWebRequest({ headers: { host: "internal", origin: `https://${company}`, "x-forwarded-host": [company] } } as any)).toBe(false);
  });
  it.each(["/", "/index.html", "/avowprint/workspace", "/avowprint/workspace/synthetic-file", "/avowprint/join", "/avowprint/sign"])("admits only the company page %s", path => expect(companyAvowPageStatus(path)).toBe(200));
  it.each(["/intake", "/claims-workspace", "/ivr-setup", "/training", "/doc-generator", "/avowprint", "/avowprint/legacy-file", "/klutch-policy-documents.html", "/avowprint/workspace/%2fintake"])("returns real 404 for other pages at %s", path => expect(companyAvowPageStatus(path)).toBe(404));
  it.each(["/api/trpc/avowWorkspace.me", "/api/avowprint/google/company-start", "/api/avowprint/drive/readiness", "/api/avowprint/documents/synthetic/assets", "/assets/index-12345678.js", "/manus-storage/public/logo.png", "/src/main.tsx", "/@vite/client"])("leaves independently guarded APIs/assets unchanged at %s", path => expect(companyAvowPageStatus(path)).toBeNull());
  it("replaces all Claims metadata with fixed company metadata and preserves app entry bytes", () => {
    const html = brandCompanyAvowHtml(template);
    expect(html).not.toMatch(/Claims Desk|Whip Claims|calls, intake records/);
    expect(html).toContain("<title>AvowPrint by Whip</title>");
    expect(html).toContain('name="robots" content="noindex, nofollow"');
    expect(html).toContain(`https://${company}/manus-storage/public/avowprint-official-wordmark_49d55a0f.png`);
    expect(html).toContain('<script type="module" src="/src/main.tsx"></script>');
    expect(template).toContain("<title>Claims Desk</title>");
  });
  it("uses one dedicated square favicon instead of the full wordmark and keeps its route an asset", async () => {
    const html = brandCompanyAvowHtml(template);
    const icons = html.match(/<link[^>]+rel="icon"[^>]*>/g);
    expect(icons).toEqual([`<link rel="icon" type="image/png" sizes="256x256" href="${AVOW_COMPANY_FAVICON}" />`]);
    expect(companyAvowPageStatus(AVOW_COMPANY_FAVICON)).toBeNull();
    expect(companyAvowPageStatus("/unrelated-favicon.png")).toBe(404);
    const bytes = readFileSync(`client/public${AVOW_COMPANY_FAVICON}`);
    const metadata = await sharp(bytes).metadata();
    expect(metadata).toMatchObject({ format: "png", width: 256, height: 256, hasAlpha: false });
    const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    for (const offset of [0, (info.width - 1) * info.channels, (info.width * (info.height - 1)) * info.channels, (info.width * info.height - 1) * info.channels])
      expect(Array.from(data.subarray(offset, offset + 3))).toEqual([255, 255, 255]);
    expect(data.includes(0)).toBe(true);
  });
  it("serves the exact bundled cursive font and license without opening unrelated public paths", async () => {
    const app = express();
    app.use(createCompanyAvowWebMiddleware(async () => template));
    app.use(express.static("client/public"));
    app.use((_req, res) => res.status(404).end());
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const fontPath = "/fonts/allura/Allura-Regular.ttf";
    const licensePath = "/fonts/allura/OFL.txt";
    for (const path of [fontPath, licensePath]) expect(companyAvowPageStatus(path)).toBeNull();
    const font = await hostRequest(base + fontPath, company);
    expect(font.status).toBe(200);
    expect(Buffer.from(await font.arrayBuffer())).toEqual(readFileSync(`client/public${fontPath}`));
    const license = await hostRequest(base + licensePath, company);
    expect(license.status).toBe(200);
    expect(await license.text()).toContain("SIL OPEN FONT LICENSE Version 1.1");
    for (const path of ["/fonts/unrelated.ttf", "/fonts/allura/private.pdf", "/fonts/allura/%2e%2e/private.pdf", "/fonts/allura/Allura-Regular.ttf/", "/fonts/allura\\private.pdf"])
      expect(companyAvowPageStatus(path)).toBe(404);
  });
  it("serves the exact bundled Drive icon without opening neighboring public paths", async () => {
    const iconPath = "/avowprint-google-drive.png";
    expect(companyAvowPageStatus(iconPath)).toBeNull();
    for (const path of ["/other-google-drive.png", "/avowprint-google-drive.png/", "/avowprint-google-drive.png/private.pdf", "/avowprint-google-drive%2epng", "/avowprint-google-drive.png\\private.pdf"])
      expect(companyAvowPageStatus(path)).toBe(404);
    const app = express();
    app.use(createCompanyAvowWebMiddleware(async () => template));
    app.use(express.static("client/public"));
    app.use((_req, res) => res.status(404).end());
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const response = await hostRequest(base + iconPath, company);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("image/png");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(readFileSync(`client/public${iconPath}`));
  });
  it("serves company pages, isolated 404s and company-only route JSON without changing Claims domains or API handlers", async () => {
    const render = vi.fn(async () => template);
    const app = express();
    app.use(createCompanyAvowWebMiddleware(render));
    app.get("/api/avowprint/drive/readiness", (_req, res) => res.status(401).json({ error: "Sign in required." }));
    app.use((_req, res) => res.type("html").send(template));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const path of ["/", "/avowprint/workspace", "/avowprint/sign", "/index.html"]) {
      const r = await hostRequest(base + path, company);
      expect(r.status).toBe(200);
      expect(r.headers.get("cache-control")).toBe("private, no-store");
      expect(await r.text()).toContain("<title>AvowPrint by Whip</title>");
    }
    for (const path of ["/claims-workspace", "/training", "/avowprint"]) {
      const r = await hostRequest(base + path, company);
      expect(r.status).toBe(404);
      expect(await r.text()).not.toContain("Claims Desk");
    }
    const routes = await hostRequest(base + "/manus-routes.json", company);
    expect((await routes.json()).routes.every((x: any) => x.path === "/" || x.path.startsWith("/avowprint/"))).toBe(true);
    const api = await hostRequest(base + "/api/avowprint/drive/readiness", company);
    expect(api.status).toBe(401);
    for (const host of ["whipclaimsivr.com", "www.whipclaimsivr.com"]) {
      const r = await hostRequest(base + "/", host);
      expect(r.status).toBe(200);
      expect(await r.text()).toBe(template);
    }
  });
});

describe("company-only raw API surface", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  it.each([
    ["GET", "/api/avowprint/google/company-start"], ["HEAD", "/api/avowprint/google/callback"], ["GET", "/api/oauth/callback"],
    ["GET", "/api/avowprint/drive/readiness"], ["GET", "/api/avowprint/drive/callback"],
    ...["start", "picker-token", "download", "disconnect"].map(method => ["POST", `/api/avowprint/drive/${method}`]),
    ["POST", "/api/avowprint/sign/document"], ["POST", `/api/avowprint/documents/${id}/assets`],
    ["GET", `/api/avowprint/artifacts/${id}`], ["GET", `/api/avowprint/requests/${id}/audit`], ["HEAD", `/api/avowprint/requests/${id}/completed`],
    ["GET", "/api/avowprint/seal/certificate"], ["POST", "/api/trpc/avowWorkspace.create"],
  ])("retains required %s %s beneath existing authorization", (method, path) => expect(companyAvowApiAllowed(method, path)).toBe(true));
  it.each([
    ["GET", "/api/avowprint/google/start"], ["GET", "/api/rental-handoff/gmail/callback"], ["POST", "/api/upload/document"],
    ["POST", "/api/aircall/webhook"], ["POST", "/api/scheduled/dailyDigest"], ["POST", "/api/mail/slack-events"],
    ["GET", "/api/academy-presenter/" + "a".repeat(43) + "/index.html"], ["GET", "/api/avowprint/drive/start"],
    ["DELETE", "/api/trpc/avowWorkspace.me"], ["POST", "/api/avowprint/google/company-start"],
    ["POST", `/api/avowprint/documents/${id}%2f/assets`], ["GET", "/api/unknown"],
  ])("rejects unrelated or malformed %s %s", (method, path) => expect(companyAvowApiAllowed(method, path)).toBe(false));
  it("rejects unrelated company-host requests before JSON parsing or business work while preserving Claims hosts", async () => {
    const business = vi.fn(); const app = express();
    app.use(createCompanyAvowApiGate());
    app.use(express.json());
    app.post("/api/upload/document", (_req, res) => { business(); res.json({ accepted: true }); });
    app.get("/api/avowprint/google/company-start", (_req, res) => res.status(503).json({ error: "Dedicated Google setup required." }));
    server = app.listen(0, "127.0.0.1"); await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const r = await fetch(base + "/api/upload/document", { method: "POST", headers: { "x-forwarded-host": company, "Content-Type": "application/json" }, body: "broken JSON" });
    expect(r.status).toBe(404); expect(business).not.toHaveBeenCalled();
    expect((await hostRequest(base + "/api/avowprint/google/company-start", company)).status).toBe(503);
    const legacy = await fetch(base + "/api/upload/document", { method: "POST", headers: { "x-forwarded-host": "whipclaimsivr.com", "Content-Type": "application/json" }, body: "{}" });
    expect(legacy.status).toBe(200); expect(business).toHaveBeenCalledOnce();
  });
});

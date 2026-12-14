import express, { type Request } from "express";
import { once } from "node:events";
import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { companyAvowPageStatus, createCompanyAvowWebMiddleware } from "./avowCompanyWeb";
import { isPublicAvowSigningPathname } from "../../shared/avowPublicSigningPath";

const company = "avowprint.drivewhip.com";
const template = readFileSync("client/index.html", "utf8");
const invalidPaths = [
  "/avowprint/sign/child", "/avowprint/sign/child/", "/avowprint/sign-extra", "/avowprint/signature",
  "/avowprint/sign//", "//avowprint/sign", "/avowprint//sign", "/Avowprint/sign", "/avowprint/Sign", "/AVOWPRINT/SIGN/",
  "/avowprint/%73ign", "/%61vowprint/sign", "/avowprint/sign%2f", "/avowprint%2fsign", "/avowprint/sign/%2e%2e", "/avowprint/sign\\child",
];
let server: Server | undefined;
afterEach(async () => {
  if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server!.close(() => resolve())); server = undefined; }
  vi.restoreAllMocks();
});
function request(base: string, path: string, hostname: string, method = "GET"): Promise<Response> {
  return new Promise((resolve, reject) => {
    // Pass the literal path to node:http, preserving encoded/backslash/double
    // slash cases instead of silently normalizing them through a WHATWG URL.
    const req = httpRequest(base, { path, method, headers: { Host: hostname } }, res => {
      const chunks: Buffer[] = [];
      res.on("data", chunk => chunks.push(Buffer.from(chunk)));
      res.on("end", () => resolve(new Response(method === "HEAD" ? null : Buffer.concat(chunks), { status: res.statusCode, headers: res.headers as Record<string, string> })));
      res.on("error", reject);
    });
    req.on("error", reject); req.end();
  });
}
async function start() {
  const render = vi.fn(async (_req: Request) => template); const app = express();
  app.use(createCompanyAvowWebMiddleware(render));
  app.use((_req, res) => res.status(418).send("Independent Claims handler"));
  server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, render };
}
describe("public signer server page policy parity", () => {
  it.each(["/avowprint/sign", "/avowprint/sign/"])("preserves exact supported pathname %s", path => {
    expect(isPublicAvowSigningPathname(path)).toBe(true); expect(companyAvowPageStatus(path)).toBe(200);
  });
  it.each(invalidPaths)("retains case-sensitive, unencoded, non-descendant server rejection of %s", path => {
    expect(isPublicAvowSigningPathname(path)).toBe(false); expect(companyAvowPageStatus(path)).toBe(404);
  });
  it.each([company, "whipclaimsivr.com"].flatMap(hostname => ["GET", "HEAD"].map(method => [hostname, method])))(
    "serves canonical and slash signer pages as private/no-store 200 on %s via %s without redirects", async (hostname, method) => {
      const { base, render } = await start();
      for (const path of ["/avowprint/sign", "/avowprint/sign/"]) {
        const response = await request(base, `${path}?utm_source=synthetic&token=query-is-not-authority`, hostname, method);
        expect(response.status).toBe(200); expect(response.headers.get("location")).toBeNull();
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
        expect(response.headers.get("content-type")).toContain("text/html");
        if (method === "GET") {
          const html = await response.text(); expect(html).toContain("AvowPrint by Whip");
          expect(html).toContain('src="/src/main.tsx"'); expect(html).not.toContain("query-is-not-authority");
        }
      }
      expect(render).toHaveBeenCalledTimes(2);
      expect(render.mock.calls.every(([req]) => !req.url.includes("#"))).toBe(true);
    }
  );
  it("returns actual private/no-store HTTP 404 for every unsupported company signer path", async () => {
    const { base, render } = await start();
    for (const path of invalidPaths) {
      const response = await request(base, `${path}?utm_source=synthetic`, company);
      expect(response.status, path).toBe(404); expect(response.headers.get("cache-control"), path).toBe("private, no-store");
      expect(response.headers.get("location"), path).toBeNull(); expect(await response.text()).not.toContain("Claims Desk");
    }
    expect(render).toHaveBeenCalledTimes(invalidPaths.length);
  });
  it("does not extend this company presentation middleware to unrelated native Claims pages", async () => {
    const { base, render } = await start();
    for (const path of ["/intake", "/avowprint/sign/child", "/avowprint/Sign", "/avowprint/%73ign"]) {
      const response = await request(base, path, "whipclaimsivr.com");
      expect(response.status).toBe(418); expect(await response.text()).toBe("Independent Claims handler");
    }
    expect(render).not.toHaveBeenCalled();
  });
  it("never treats a non-read signer page method as an allowed company page", async () => {
    const { base } = await start();
    const response = await request(base, "/avowprint/sign/", company, "POST");
    expect(response.status).toBe(404); expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});

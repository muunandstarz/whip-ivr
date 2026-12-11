import type { Request, RequestHandler } from "express";
import { isCompanyAvowDevelopmentPreview } from "./avowCompanyPreview";
import { AVOW_COMPANY_FAVICON } from "../../shared/avowCompanyBrand";

const COMPANY_HOST = "avowprint.drivewhip.com";
const COMPANY_ORIGIN = `https://${COMPANY_HOST}`;
const DESCRIPTION = "Create, sign, and manage company documents with AvowPrint by Whip.";

/** Presentation/routing only. Never use forwarded hints to authenticate a user. */
export function isCompanyAvowWebRequest(req: Pick<Request, "headers">): boolean {
  if (isCompanyAvowDevelopmentPreview()) return true;
  return [req?.headers?.host, req?.headers?.["x-forwarded-host"]].some(value =>
    typeof value === "string" && (value === COMPANY_HOST || value === `${COMPANY_HOST}:443`)
  );
}

/** Assets and APIs retain their existing independent access controls. */
export function companyAvowPageStatus(rawPath: string): 200 | 404 | null {
  // Exact bundled public assets only; never allow a general fonts/document path.
  if ([AVOW_COMPANY_FAVICON, "/fonts/allura/Allura-Regular.ttf", "/fonts/allura/OFL.txt"].includes(rawPath)) return null;
  if (rawPath.startsWith("/api/") || rawPath === "/api" || rawPath.startsWith("/assets/") ||
      rawPath.startsWith("/manus-storage/") || rawPath.startsWith("/src/") ||
      rawPath.startsWith("/@") || rawPath.startsWith("/node_modules/")) return null;
  if (isCompanyAvowDevelopmentPreview() && ["/__manus__/debug-collector.js", "/__manus__/logs"].includes(rawPath)) return null;
  if (rawPath.includes("%") || rawPath.includes("\\")) return 404;
  const path = rawPath === "/" ? rawPath : rawPath.replace(/\/$/, "");
  return ["/", "/index.html", "/avowprint/workspace", "/avowprint/join", "/avowprint/sign"].includes(path) ||
    /^\/avowprint\/workspace\/[A-Za-z0-9_-]+$/.test(path) ? 200 : 404;
}

/** Fixed public metadata only; no company records or identity enter HTML. */
export function brandCompanyAvowHtml(html: string): string {
  return html
    .replace(/<title>[^<]*<\/title>/i, "<title>AvowPrint by Whip</title>")
    .replace(/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${DESCRIPTION}" />`)
    .replace(/<meta\s+property="og:title"[^>]*>/i, '<meta property="og:title" content="AvowPrint by Whip" />')
    .replace(/<meta\s+property="og:site_name"[^>]*>/i, '<meta property="og:site_name" content="AvowPrint" />')
    .replace(/<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${DESCRIPTION}" />`)
    .replace(/<meta\s+name="twitter:title"[^>]*>/i, '<meta name="twitter:title" content="AvowPrint by Whip" />')
    .replace(/<\/head>/i, `<meta name="robots" content="noindex, nofollow" />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:description" content="${DESCRIPTION}" />
    <meta name="twitter:image" content="${COMPANY_ORIGIN}/manus-storage/public/avowprint-official-wordmark_49d55a0f.png" />
    <meta property="og:url" content="${COMPANY_ORIGIN}/" />
    <meta property="og:image" content="${COMPANY_ORIGIN}/manus-storage/public/avowprint-official-wordmark_49d55a0f.png" />
    <link rel="canonical" href="${COMPANY_ORIGIN}/" />
    <link rel="icon" type="image/png" sizes="256x256" href="${AVOW_COMPANY_FAVICON}" />
  </head>`);
}

export const COMPANY_AVOW_ROUTES = { routes: [
  { path: "/", title: "AvowPrint" },
  { path: "/avowprint/workspace", title: "AvowPrint company workspace" },
  { path: "/avowprint/workspace/:id", title: "AvowPrint document" },
  { path: "/avowprint/join", title: "AvowPrint invitation" },
  { path: "/avowprint/sign", title: "Sign document" },
] };

export function createCompanyAvowWebMiddleware(render: (req: Request) => Promise<string>): RequestHandler {
  return async (req, res, next) => {
    if (!isCompanyAvowWebRequest(req)) { next(); return; }
    if (req.path === "/manus-routes.json" && ["GET", "HEAD"].includes(req.method)) {
      res.setHeader("Cache-Control", "no-cache");
      res.json(COMPANY_AVOW_ROUTES);
      return;
    }
    const status = companyAvowPageStatus(req.path);
    if (status === null) { next(); return; }
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    try {
      const html = brandCompanyAvowHtml(await render(req));
      res.status(["GET", "HEAD"].includes(req.method) ? status : 404).type("html").send(html);
    } catch (error) { next(error); }
  };
}

/** This gate can only restrict the surface; it never grants access to an API. */
export function companyAvowApiAllowed(method: string, rawPath: string): boolean {
  if (rawPath.includes("%") || rawPath.includes("\\") || rawPath.split("/").some(part => part === "." || part === "..")) return false;
  const path = rawPath.toLowerCase().replace(/\/$/, "");
  const read = method === "GET" || method === "HEAD";
  if ((read || method === "POST") && (path === "/api/trpc" || path.startsWith("/api/trpc/"))) return true; // Per-operation gate below tRPC.
  if (read && ["/api/oauth/callback", "/api/avowprint/google/company-start", "/api/avowprint/google/callback", "/api/avowprint/drive/readiness", "/api/avowprint/drive/callback", "/api/avowprint/seal/certificate"].includes(path)) return true;
  if (method === "POST" && ["/api/avowprint/sign/document", "/api/avowprint/drive/start", "/api/avowprint/drive/picker-token", "/api/avowprint/drive/download", "/api/avowprint/drive/disconnect"].includes(path)) return true;
  if (method === "POST" && /^\/api\/avowprint\/documents\/[a-f0-9-]{36}\/assets$/.test(path)) return true;
  return read && (/^\/api\/avowprint\/artifacts\/[a-f0-9-]{36}$/.test(path) || /^\/api\/avowprint\/requests\/[a-f0-9-]{36}\/(completed|audit)$/.test(path));
}

export function createCompanyAvowApiGate(): RequestHandler {
  return (req, res, next) => {
    if (!isCompanyAvowWebRequest(req) || !/^\/api(?:\/|$)/i.test(req.path) || companyAvowApiAllowed(req.method, req.path)) { next(); return; }
    res.setHeader("Cache-Control", "private, no-store");
    res.status(404).json({ error: "Not available on this workspace." });
  };
}

import express, { type Express, type Request } from "express";
import fs from "fs";
import { type Server, type ServerResponse } from "http";
import { nanoid } from "nanoid";
import path from "path";
import { createServer as createViteServer } from "vite";
import viteConfig from "../../vite.config";
import { createCompanyAvowWebMiddleware, isCompanyAvowWebRequest } from "./avowCompanyWeb";
import { isCompanyAvowDevelopmentPreview } from "./avowCompanyPreview";

export async function setupVite(app: Express, server: Server) {
  const serverOptions = {
    middlewareMode: true,
    hmr: { server },
    allowedHosts: true as const,
  };

  const vite = await createViteServer({
    ...viteConfig,
    define: {
      ...viteConfig.define,
      "import.meta.env.VITE_AVOWPRINT_COMPANY_PREVIEW": JSON.stringify(isCompanyAvowDevelopmentPreview() ? "true" : "false"),
    },
    configFile: false,
    server: serverOptions,
    appType: "custom",
  });

  async function renderPage(req: Request) {
    const clientTemplate = path.resolve(import.meta.dirname, "../..", "client", "index.html");
    // Reload the template so development always reflects saved source changes.
    let template = await fs.promises.readFile(clientTemplate, "utf-8");
    template = template.replace(`src="/src/main.tsx"`, `src="/src/main.tsx?v=${nanoid()}"`);
    return vite.transformIndexHtml(req.originalUrl, template);
  }

  app.use(createCompanyAvowWebMiddleware(renderPage));
  app.use(vite.middlewares);
  app.use("*", async (req, res, next) => {
    if (isCompanyAvowWebRequest(req)) { res.status(404).type("text").send("Not found."); return; }
    try {
      const page = await renderPage(req);
      res.status(200).set({ "Content-Type": "text/html" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

export function setStaticAssetCacheHeaders(res: Pick<ServerResponse, "setHeader">, distPath: string, filePath: string) {
  // Only fingerprinted build assets are immutable. HTML must always revalidate.
  const relative = path.relative(distPath, filePath).split(path.sep).join("/");
  if (/^assets\/.+-[A-Za-z0-9_-]{8,}\.(?:js|mjs|css|woff2?)$/.test(relative)) {
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  } else if (filePath.endsWith(".html")) {
    res.setHeader("Cache-Control", "no-cache");
  }
}

export function serveStatic(app: Express) {
  const distPath =
    process.env.NODE_ENV === "development"
      ? path.resolve(import.meta.dirname, "../..", "dist", "public")
      : path.resolve(import.meta.dirname, "public");
  if (!fs.existsSync(distPath)) {
    console.error(`Could not find the build directory: ${distPath}, make sure to build the client first`);
  }

  // Intercept company HTML before static index serving or the Claims SPA fallback.
  app.use(createCompanyAvowWebMiddleware(() => fs.promises.readFile(path.resolve(distPath, "index.html"), "utf-8")));
  app.use(express.static(distPath, {
    setHeaders(res, filePath) {
      setStaticAssetCacheHeaders(res, distPath, filePath);
    },
  }));

  // Preserve the existing Claims-domain fallback and cache policy.
  app.use("*", (req, res) => {
    if (isCompanyAvowWebRequest(req)) { res.status(404).type("text").send("Not found."); return; }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.resolve(distPath, "index.html"));
  });
}

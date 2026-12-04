import type { Express, RequestHandler } from "express";
import { createHash } from "node:crypto";
import assets from "./academyPresenter/assets.json";
import { sdk } from "./_core/sdk";
import { storageGetSignedUrl } from "./storage";
import {
  presenterCsp,
  presenterHtml,
  presenterOwner,
  readPresenterGrant,
} from "./academyPresenter";
import { ACADEMY_IMAGE_CDN_ORIGIN } from "./trainingAcademyApi";
const assetMap = assets as Record<string, { key: string; sha256: string }>;
export const presenterHandler: RequestHandler = async (req, res) => {
  res.set({
    "Cache-Control": "private, no-store, max-age=0",
    Pragma: "no-cache",
    Vary: "Cookie, Origin, X-Impersonate-Handler-Id",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "SAMEORIGIN",
    "Cross-Origin-Resource-Policy": "cross-origin",
  });
  const user = await sdk.authenticateRequest(req).catch(() => null);
  if (!user) {
    res.status(401).type("text").send("Sign in required.");
    return;
  }
  if (!presenterOwner(user, req)) {
    res.status(403).type("text").send("Presenter unavailable in this view.");
    return;
  }
  const grant = readPresenterGrant(
    String(req.params.capability || ""),
    user,
    req
  );
  if (!grant) {
    res
      .status(403)
      .type("text")
      .send("Presenter access expired. Reopen from Academy.");
    return;
  }
  try {
    if (req.params.resource === "index.html" && !req.params.asset) {
      res.set(
        "Content-Security-Policy",
        presenterCsp(grant.origin, String(req.params.capability))
      );
      const html = await presenterHtml(grant);
      if (!readPresenterGrant(String(req.params.capability), user, req)) {
        res.status(403).end();
        return;
      }
      res.status(200).type("html").send(html);
      return;
    }
    const name =
      req.params.resource === "img" && typeof req.params.asset === "string"
        ? req.params.asset
        : "";
    const asset = Object.hasOwn(assetMap, name) ? assetMap[name] : null;
    if (!asset) {
      res.status(404).type("text").send("Presenter resource not found.");
      return;
    }
    res.type(name.endsWith(".png") ? "png" : "jpg");
    if (req.method === "HEAD") {
      res.status(200).end();
      return;
    }
    // Reuse identical managed learner bytes, but never redirect the private route
    // to a public CDN or disclose the storage key/signed URL to the iframe.
    const signed = await storageGetSignedUrl(asset.key);
    if (new URL(signed).origin !== ACADEMY_IMAGE_CDN_ORIGIN)
      throw new Error("Unapproved asset origin");
    const response = await fetch(signed, {
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (
      !response.ok ||
      Number(response.headers.get("content-length") || 0) > 4_000_000
    )
      throw new Error("Asset unavailable");
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (!response.body) throw new Error("Asset unavailable");
    for await (const chunk of response.body as any) {
      size += chunk.byteLength;
      if (size > 4_000_000) throw new Error("Asset too large");
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (createHash("sha256").update(bytes).digest("hex") !== asset.sha256)
      throw new Error("Asset changed");
    // Recheck after asynchronous I/O (capability may have expired).
    if (!readPresenterGrant(String(req.params.capability), user, req)) {
      res.status(403).end();
      return;
    }
    res.status(200).send(bytes);
  } catch {
    res
      .status(503)
      .type("text")
      .send("Presenter resource temporarily unavailable.");
  }
};
export function registerAcademyPresenterApi(app: Express) {
  app.get(
    "/api/academy-presenter/:capability/:resource/:asset?",
    presenterHandler
  );
  // Do not allow malformed/private paths to fall through into SPA serving.
  app.use("/api/academy-presenter", (_req, res) =>
    res
      .set("Cache-Control", "private, no-store")
      .status(404)
      .type("text")
      .send("Presenter resource not found.")
  );
}

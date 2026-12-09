import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
vi.mock("vite", () => ({ createServer: vi.fn() }));
vi.mock("../../vite.config", () => ({ default: {} }));
import { setStaticAssetCacheHeaders } from "./vite";

let root: string | undefined;
let server: Server | undefined;
afterEach(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
    server = undefined;
  }
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
});

describe("production static-asset caching", () => {
  it("reuses content-addressed assets while keeping HTML and nonfingerprinted documents fresh over HTTP", async () => {
    root = await mkdtemp(path.join(tmpdir(), "whip-static-cache-"));
    await mkdir(path.join(root, "assets"));
    const files = ["assets/index-Abc123_-.js", "assets/IntakeWorkspace-qwerty12.css", "assets/font-ASDF1234.woff2", "assets/plain.js", "klutch-policy-documents.html", "index.html", "policy.pdf"];
    for (const file of files) await writeFile(path.join(root, file), `fixture ${file}`);
    const app = express();
    app.use(express.static(root, { setHeaders: (res, file) => setStaticAssetCacheHeaders(res, root!, file) }));
    app.use((_req, res) => res.setHeader("Cache-Control", "no-cache").sendFile(path.join(root!, "index.html")));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const file of files.slice(0, 3)) {
      const result = await fetch(`${base}/${file}`);
      expect(result.status).toBe(200);
      expect(result.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(await result.text()).toBe(`fixture ${file}`);
    }
    for (const file of ["index.html", "klutch-policy-documents.html", "intake"]) {
      const result = await fetch(`${base}/${file}`);
      expect(result.status).toBe(200);
      expect(result.headers.get("cache-control")).toBe("no-cache");
    }
    for (const file of ["assets/plain.js", "policy.pdf"]) {
      const result = await fetch(`${base}/${file}`);
      expect(result.headers.get("cache-control")).not.toContain("immutable");
      expect(result.headers.get("cache-control")).not.toContain("31536000");
    }
  });
  it("does not mark assets outside the build root or non-build files immutable", () => {
    for (const file of ["/tmp/outside/index-Abc12345.js", "/build/logo-Abc12345.js", "/build/assets/source-Abc12345.js.map", "/build/assets/name.js"]) {
      const setHeader = vi.fn();
      setStaticAssetCacheHeaders({ setHeader } as any, "/build", file);
      expect(setHeader).not.toHaveBeenCalled();
    }
  });
});

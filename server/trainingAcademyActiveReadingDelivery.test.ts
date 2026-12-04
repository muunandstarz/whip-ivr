import fs from "node:fs";
import path from "node:path";
import express from "express";
import { createServer } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACADEMY_MODULES } from "../shared/trainingAcademy";
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: vi.fn(async () => ({ id: 41 })) } }));
import { registerTrainingAcademyApi, ACADEMY_CONTENT_SECURITY_POLICY } from "./trainingAcademyApi";
let server: ReturnType<typeof createServer> | undefined;
afterEach(async () => { if (server) await new Promise<void>(resolve => server!.close(() => resolve())); });
describe("authenticated native Academy lesson delivery after pilot rollback", () => {
  it("returns all 36 native response bodies byte-exact with no reader, timing or speech runtime", async () => {
    const app = express(); registerTrainingAcademyApi(app);
    server = createServer(app);
    await new Promise<void>(resolve => server!.listen(0, "127.0.0.1", resolve));
    const address = server.address() as { port: number };
    for (const module of ACADEMY_MODULES) {
      const response = await fetch(`http://127.0.0.1:${address.port}${module.moduleHref}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-security-policy")).toBe(ACADEMY_CONTENT_SECURITY_POLICY);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
      const source = fs.readFileSync(path.join(process.cwd(), "server/trainingAcademy/modules", module.file), "utf8");
      const delivered = await response.text();
      expect(delivered, module.id).toBe(source);
      expect(delivered, module.id).not.toMatch(/academy-reader|Klutch training pilot|speechSynthesis|whip-claims-academy-host/);
    }
  });
});

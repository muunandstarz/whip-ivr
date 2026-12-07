import fs from "node:fs";
import path from "node:path";
import express from "express";
import { createServer } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACADEMY_MODULES } from "../shared/trainingAcademy";
vi.mock("./storage", () => ({ storageGetSignedUrl: vi.fn(async () => { throw new Error("isolated storage unavailable"); }) }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: vi.fn(async () => ({ id: 41 })) } }));
import { academyModuleContentSecurityPolicy } from "../shared/trainingAcademySecurity";
import { registerTrainingAcademyApi } from "./trainingAcademyApi";
let server: ReturnType<typeof createServer> | undefined;
afterEach(async () => { if (server) await new Promise<void>(resolve => server!.close(() => resolve())); });
describe("authenticated native Academy lesson delivery after pilot rollback", () => {
  it("returns all native lesson bodies exact except the two authenticated Pulse image substitutions, with no reader or speech runtime", async () => {
    const app = express(); registerTrainingAcademyApi(app);
    server = createServer(app);
    await new Promise<void>(resolve => server!.listen(0, "127.0.0.1", resolve));
    const address = server.address() as { port: number };
    for (const module of ACADEMY_MODULES) {
      const response = await fetch(`http://127.0.0.1:${address.port}${module.moduleHref}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-security-policy")).toBe(academyModuleContentSecurityPolicy(module.id));
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
      const source = fs.readFileSync(path.join(process.cwd(), "server/trainingAcademy/modules", module.file), "utf8");
      const delivered = await response.text();
      const expected = module.id === "o-pulse"
        ? source.replace("__ACADEMY_PRIVATE_PULSE_HOME_PNG__", "").replace("__ACADEMY_PRIVATE_PULSE_QUALITY_PNG__", "")
        : source;
      expect(delivered, module.id).toBe(expected);
      expect(delivered, module.id).not.toMatch(/academy-reader|Klutch training pilot|speechSynthesis|whip-claims-academy-host/);
    }
  });
});

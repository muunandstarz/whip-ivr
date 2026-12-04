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
describe("authenticated Klutch-only pilot delivery", () => {
  it("adds only the pilot runtime and preserves all other 35 response bytes, sandbox, CSP and no-store headers", async () => {
    const app = express(); registerTrainingAcademyApi(app);
    server = createServer(app);
    await new Promise<void>(resolve => server!.listen(0, "127.0.0.1", resolve));
    const address = server.address() as { port: number };
    for (const module of ACADEMY_MODULES) {
      const response = await fetch(`http://127.0.0.1:${address.port}${module.moduleHref}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-security-policy")).toBe(ACADEMY_CONTENT_SECURITY_POLICY);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const source = fs.readFileSync(path.join(process.cwd(), "server/trainingAcademy/modules", module.file), "utf8");
      const delivered = await response.text();
      if (module.id === "f-klutch") {
        expect(delivered).toContain("Klutch training pilot");
        expect(delivered.startsWith(source.slice(0, source.lastIndexOf("</script>")))).toBe(true);
        expect(delivered.endsWith(source.slice(source.lastIndexOf("</script>")))).toBe(true);
      } else expect(delivered, module.id).toBe(source);
    }
  });
});

import fs from "node:fs";
import path from "node:path";
import express from "express";
import { createServer } from "node:http";
import ts from "typescript";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACADEMY_MODULES, parseAcademyMessage, readAcademyMessageEvent, readSandboxedAcademyMessageEvent } from "../shared/trainingAcademy";
const mocks = vi.hoisted(() => ({ authenticated: null as any }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: vi.fn(async () => mocks.authenticated) } }));
import { registerTrainingAcademyApi, ACADEMY_CONTENT_SECURITY_POLICY } from "./trainingAcademyApi";
const m = ACADEMY_MODULES[0];
const base = { source: "whip-claims-academy", version: 1, module: m.id };
const root = path.join(process.cwd(), "server/trainingAcademy");

describe("pure iframe protocol", () => {
  it("requires exact own origin and exact source window for README-style unsandboxed events", () => {
    const frame = {};
    const event = { origin: "https://academy.test", source: frame, data: { ...base, type: "ready", slides: m.slides } };
    expect(readAcademyMessageEvent(event, frame, "https://academy.test", m.id)?.type).toBe("ready");
    expect(readAcademyMessageEvent({ ...event, origin: "https://evil.test" }, frame, "https://academy.test", m.id)).toBeNull();
    expect(readAcademyMessageEvent({ ...event, source: {} }, frame, "https://academy.test", m.id)).toBeNull();
    expect(readAcademyMessageEvent({ ...event, origin: "null" }, frame, "null", m.id)).toBeNull();
  });
  it("opaque sandbox helper requires exact null origin, live WindowProxy, module and metadata", () => {
    const frame = {};
    const event = { origin: "null", source: frame, data: { ...base, type: "progress", slide: 1, of: m.slides } };
    expect(readSandboxedAcademyMessageEvent(event, frame, m.id)?.type).toBe("progress");
    expect(readSandboxedAcademyMessageEvent({ ...event, origin: "https://academy.test" }, frame, m.id)).toBeNull();
    expect(readSandboxedAcademyMessageEvent(event, {}, m.id)).toBeNull();
    expect(readSandboxedAcademyMessageEvent(event, frame, "o-members")).toBeNull();
  });
  it("ignores fake module/version/source, bad counts/scores/navigation and malformed data", () => {
    for (const value of [null, [], {}, { ...base, version: 2 }, { ...base, type: "ready", slides: 999 },
      { ...base, type: "__proto__" }, { ...base, type: "constructor" },
      { ...base, type: "ready", slides: m.slides, userId: 92 },
      { ...base, type: "navigate", target: { toString: () => "next" } },
      { ...base, type: "progress", slide: 0, of: m.slides }, { ...base, type: "progress", slide: 2, of: 999 },
      { ...base, type: "complete", correct: 100, total: 1, passed: true, completedAt: new Date().toISOString() },
      { ...base, type: "navigate", target: "https://evil.test" }]) expect(parseAcademyMessage(value, m.id)).toBeNull();
    expect(parseAcademyMessage({ ...base, type: "complete", correct: 1, total: 1, passed: false, completedAt: new Date().toISOString() }, m.id)?.type).toBe("complete");
  });
});

describe("provided catalog and source integrity", () => {
  it("preserves all 36 manifest entries in order, with exact generated source metadata", () => {
    const source = JSON.parse(fs.readFileSync(path.join(root, "manifest.source.json"), "utf8"));
    expect(ACADEMY_MODULES.map(({ id, title, track, order, minutes, file }) => ({ id, title, track, order, minutes, file }))).toEqual(source);
    expect(new Set(ACADEMY_MODULES.map(m => m.id)).size).toBe(36);
    const assets = JSON.parse(fs.readFileSync(path.join(root, "asset-map.json"), "utf8"));
    expect(Object.keys(assets)).toHaveLength(57);
    expect(Object.values(assets).every(value => String(value).startsWith("/manus-storage/public/"))).toBe(true);
  });
  it("executes every supplied native module with matching slide/quiz counts and no external scripts/network/eval/parent DOM access", async () => {
    for (const module of ACADEMY_MODULES) {
      const html = fs.readFileSync(path.join(root, "modules", module.file), "utf8");
      expect(html).not.toMatch(/<script[^>]+src=|\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\beval\s*\(|new\s+Function|(?:parent|top)\.\s*(?:document|location)|data:image|img\//i);
      const script = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
      expect(ts.transpileModule(script, { reportDiagnostics: true, compilerOptions: { allowJs: true, target: ts.ScriptTarget.ESNext } }).diagnostics).toHaveLength(0);
      const window = new Window({ url: "https://academy.test" + module.moduleHref, settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true, disableIframePageLoading: true } });
      window.scrollTo = () => {};
      window.document.write(html.replace(/<script>[\s\S]*<\/script>/, ""));
      window.eval(script);
      expect(window.document.querySelectorAll("#col .beat").length, module.id).toBe(module.slides);
      expect(window.document.querySelectorAll(".qz").length, module.id).toBe(module.quizTotal);
      // Local browser-storage accesses already catch opaque-origin SecurityErrors.
      expect(html).toContain("try{const v=localStorage.getItem");
      if (module.id === "o-pulse") {
        expect(window.document.querySelectorAll(".miss").length).toBe(0);
        expect(window.document.querySelectorAll("[data-academy-pulse-image] img").length).toBe(2);
        expect(window.document.querySelector("[data-academy-pulse-image] img")?.getAttribute("alt")).toContain("Actual Claims Pulse");
        expect(html.split("__ACADEMY_PRIVATE_PULSE_HOME_PNG__")).toHaveLength(2);
        expect(html.split("__ACADEMY_PRIVATE_PULSE_QUALITY_PNG__")).toHaveLength(2);
      }
      await window.happyDOM.abort();
    }
  }, 30000);
});

describe("authenticated isolated module hosting", () => {
  const servers: ReturnType<typeof createServer>[] = [];
  afterEach(async () => { mocks.authenticated = null; await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve())))); });
  async function endpoint() {
    const app = express(); registerTrainingAcademyApi(app);
    const server = createServer(app); servers.push(server);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    return `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  }
  it("denies unauthenticated module requests", async () => {
    const response = await fetch((await endpoint()) + m.moduleHref);
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("continues to reject invalid and cron identities before protected HTML is read", async () => {
    const base = await endpoint();
    for (const identity of [{}, { id: 0 }, { id: -1 }, { id: 1.5 }, { id: "41" }, { id: 41, isCron: true }]) {
      mocks.authenticated = identity;
      const response = await fetch(base + m.moduleHref);
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.text()).not.toContain("const SINGLE=");
    }
  });
  it("serves raw allowlisted HTML only, with opaque sandbox and restrictive CSP", async () => {
    mocks.authenticated = { id: 41 };
    const base = await endpoint();
    const response = await fetch(base + m.moduleHref);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('const SINGLE={"id": "o-welcome"');
    expect(response.headers.get("content-security-policy")).toBe(ACADEMY_CONTENT_SECURITY_POLICY);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(ACADEMY_CONTENT_SECURITY_POLICY).toContain("sandbox allow-scripts;");
    expect(ACADEMY_CONTENT_SECURITY_POLICY).not.toContain("allow-same-origin");
    expect(ACADEMY_CONTENT_SECURITY_POLICY).toContain("connect-src 'none'");
    expect(ACADEMY_CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'self'");
    for (const id of ["unknown", "manifest.json", "o-welcome.html", "%2e%2e%2fREADME.md", "__proto__"]) {
      expect((await fetch(base + "/api/training-academy/modules/" + id)).status).toBe(404);
    }
  });
});

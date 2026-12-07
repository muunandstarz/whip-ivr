import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import express from "express";
import { Window } from "happy-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import registry from "./trainingAcademyPulseAssets.json";
import { ACADEMY_MODULES } from "../shared/trainingAcademy";
import { ACADEMY_CONTENT_SECURITY_POLICY, ACADEMY_IMAGE_CDN_ORIGIN } from "../shared/trainingAcademySecurity";
import { applyPulseLessonImages, restoreBeforePulseLessonImages, restoreBeforePulseImageAudit, PULSE_IMAGE_BASE_RENDERED_SHA256, PULSE_IMAGE_LEARNING_VERSION } from "./trainingAcademy/owner-pulse-images.mjs";
const mocks = vi.hoisted(() => ({ user: null as any, signed: vi.fn() }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: vi.fn(async () => mocks.user) } }));
vi.mock("./storage", () => ({ storageGetSignedUrl: mocks.signed }));
import { hydratePulseLessonImages, PULSE_IMAGE_TIMEOUT_MS } from "./trainingAcademyPulseImages";
import { registerTrainingAcademyApi } from "./trainingAcademyApi";
const root = path.join(process.cwd(), "server/trainingAcademy");
const html = fs.readFileSync(path.join(root, "modules/o-pulse.html"), "utf8");
const baseHtml = restoreBeforePulseLessonImages(html, "o-pulse");
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const markers = ["__ACADEMY_PRIVATE_PULSE_HOME_PNG__", "__ACADEMY_PRIVATE_PULSE_QUALITY_PNG__"];
const savedRegistry = structuredClone(registry);
const globalFetch = globalThis.fetch;
const signed = `${ACADEMY_IMAGE_CDN_ORIGIN}/private-fixture.png?Signature=fixture-only`;
const servers: ReturnType<typeof createServer>[] = [];
const hydrate = () => hydratePulseLessonImages(html, new AbortController().signal);
const srcs = (text: string) => JSON.parse(text.match(/const ACADEMY_PULSE_IMAGES=(.*);\n/)![1]);
const emptySources = (text: string) => Object.values(srcs(text)).every((x: any) => x.src === "");
const imageResponse = (bytes = Buffer.alloc(455561), headers: Record<string, string> = {}) => new Response(bytes, { status: 200, headers: { "content-type": "image/png", "content-length": String(bytes.length), ...headers } });
beforeEach(() => { mocks.user = null; mocks.signed.mockReset().mockResolvedValue(signed); });
afterEach(async () => {
  vi.useRealTimers(); vi.unstubAllGlobals(); Object.assign(registry, structuredClone(savedRegistry));
  await Promise.all(servers.splice(0).map(s => new Promise<void>(resolve => { s.closeAllConnections(); s.close(() => resolve()); })));
});
async function endpoint() {
  const app = express(); registerTrainingAcademyApi(app); const server = createServer(app); servers.push(server);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as any).port}`;
}

describe("fixed render-only Pulse layer", () => {
  it("reverses byte-exactly; all records, quizzes, eight slides, fourteen blocks, version and history are unchanged", () => {
    expect(hash(baseHtml)).toBe(PULSE_IMAGE_BASE_RENDERED_SHA256);
    expect(applyPulseLessonImages(baseHtml, { id: "o-pulse" }, PULSE_IMAGE_LEARNING_VERSION)).toBe(html);
    for (const declaration of ["M", "SINGLE"]) expect(html.match(new RegExp(`const ${declaration}=(.*);\\n`))![1]).toBe(baseHtml.match(new RegExp(`const ${declaration}=(.*);\\n`))![1]);
    const lesson = JSON.parse(html.match(/const M=(.*);\n/)![1]).find((x: any) => x.id === "o-pulse");
    expect(lesson.blocks).toHaveLength(14);
    expect(lesson.blocks.filter((b: any) => b.quiz)).toHaveLength(1);
    expect(ACADEMY_MODULES.find(m => m.id === "o-pulse")).toMatchObject({ version: PULSE_IMAGE_LEARNING_VERSION, slides: 8, quizTotal: 1 });
    const audit = JSON.parse(fs.readFileSync(path.join(root, "source-audit.json"), "utf8"));
    const row = audit.find((r: any) => r.id === "o-pulse");
    expect(restoreBeforePulseImageAudit(row).renderedSha256).toBe(PULSE_IMAGE_BASE_RENDERED_SHA256);
    expect(row.version).toBe(PULSE_IMAGE_LEARNING_VERSION);
    expect(row.pulseImageCount).toBe(2);
    expect(html).not.toMatch(/data:image|lesson-images\/|Signature=/);
    for (const marker of markers) expect(html.split(marker)).toHaveLength(2);
  });
  it("rejects stale versions/base/source shot drift and non-exact reversal without changing other modules", () => {
    expect(() => applyPulseLessonImages(baseHtml, { id: "o-pulse" }, "stale")).toThrow("learning version changed");
    for (const stale of [baseHtml + "drift", baseHtml.replace('pulse-home.png', 'other.png'), baseHtml.replace('pulse-quality.png', 'other.png'), baseHtml.replace('"id": "o-pulse"', '"id": "other"')])
      expect(() => applyPulseLessonImages(stale, { id: "o-pulse" }, PULSE_IMAGE_LEARNING_VERSION)).toThrow("fingerprint changed");
    expect(() => restoreBeforePulseLessonImages(html + "drift", "o-pulse")).toThrow("reverse rendered fingerprint changed");
    expect(() => restoreBeforePulseLessonImages(html.replace(markers[0], "other"), "o-pulse")).toThrow();
    for (const module of ACADEMY_MODULES.filter(m => m.id !== "o-pulse")) {
      const other = fs.readFileSync(path.join(root, "modules", module.file), "utf8");
      expect(applyPulseLessonImages(other, module, module.version)).toBe(other);
      expect(restoreBeforePulseLessonImages(other, module.id)).toBe(other);
      expect(other).not.toContain("__ACADEMY_PRIVATE_PULSE_");
    }
  });
  it("shows purposeful native guidance with no image/shot/missing box when verification fails", async () => {
    mocks.signed.mockRejectedValue(new Error("private detail must never be exposed"));
    const output = await hydrate();
    expect(emptySources(output)).toBe(true);
    const w = new Window({ url: "https://academy.test", settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true, disableIframePageLoading: true } });
    w.scrollTo = () => {};
    w.document.write(output.replace(/<script>[\s\S]*<\/script>/, ""));
    w.eval(output.slice(output.indexOf("<script>") + 8, output.lastIndexOf("</script>")));
    expect(w.document.querySelectorAll("[data-academy-pulse-image] img,[data-academy-pulse-image] .shot,.miss")).toHaveLength(0);
    const notes = [...w.document.querySelectorAll("[data-image-guidance]")];
    expect(notes).toHaveLength(2);
    expect(notes.every(n => !n.hasAttribute("hidden") && (n.textContent?.length || 0) > 100)).toBe(true);
    expect(output).not.toContain("private detail");
    await w.happyDOM.abort();
  });
});

describe("bounded private PNG verification", () => {
  it("has exactly two private approved server-only assets with no binary/base64 in source", () => {
    expect(Object.keys(registry)).toEqual(["pulse-home", "pulse-quality"]);
    for (const asset of Object.values(registry)) expect({ private: asset.key.startsWith("private/"), bytes: asset.bytes <= 600000, png: asset.mime === "image/png", dimensions: asset.width === 1280 && asset.height === 942 }).toEqual({ private: true, bytes: true, png: true, dimensions: true });
  });
  it("refuses wrong module identity and missing/duplicate/spoof markers before storage", async () => {
    for (const bad of [html.replace('const SINGLE={"id": "o-pulse"', 'const SINGLE={"id": "o-welcome"'), html.replace(markers[0], ""), html + markers[1], baseHtml])
      await expect(hydratePulseLessonImages(bad, new AbortController().signal)).rejects.toThrow();
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it.each(["https://evil.test/a", `${ACADEMY_IMAGE_CDN_ORIGIN}.evil.test/a`, `http://d36hbw14aib5lz.cloudfront.net/a`, `${ACADEMY_IMAGE_CDN_ORIGIN}/a#fragment`, `https://u:p@d36hbw14aib5lz.cloudfront.net/a`, "not-a-url"])("rejects signed origin/credentials/fragment spoof %s", async value => {
    mocks.signed.mockResolvedValue(value); const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    expect(emptySources(await hydrate())).toBe(true); expect(fetcher).not.toHaveBeenCalled();
  });
  it.each([ ["key", "public/forbidden.png"], ["key", "private/other-valid-key.png"], ["key", "private/../bad.png"], ["key", "private/bad.png?x=1"], ["mime", "image/svg+xml"], ["bytes", 700000], ["sha256", "0".repeat(64)], ["width", 1], ["height", 1] ])("rejects unapproved registry %s before signing that asset", async (field, value) => {
    (registry["pulse-home"] as any)[field] = value;
    mocks.signed.mockRejectedValue(new Error("unavailable"));
    expect(emptySources(await hydrate())).toBe(true);
    expect(mocks.signed).toHaveBeenCalledTimes(1);
  });
  it.each([201, 206, 302, 403, 503])("rejects unexpected storage status %s", async status => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status })));
    expect(emptySources(await hydrate())).toBe(true);
  });
  it.each(["image/svg+xml", "text/html", "image/png-evil", ""])("rejects incorrect MIME %s", async mime => {
    vi.stubGlobal("fetch", vi.fn(async () => imageResponse(undefined, { "content-type": mime })));
    expect(emptySources(await hydrate())).toBe(true);
  });
  it.each(["", "455560", "455562", "0455561", "NaN"])("rejects unexpected exact content-length %s", async length => {
    vi.stubGlobal("fetch", vi.fn(async () => imageResponse(undefined, { "content-length": length })));
    expect(emptySources(await hydrate())).toBe(true);
  });
  it("rejects redirect/final URL drift, missing bodies, truncation, overflow, hash and PNG signature/dimension drift", async () => {
    const bodies = [Buffer.alloc(0), Buffer.alloc(455560), Buffer.alloc(455562), Buffer.alloc(455561), Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), Buffer.alloc(455553)])];
    for (const body of bodies) {
      vi.stubGlobal("fetch", vi.fn(async () => imageResponse(body, { "content-length": "455561" })));
      expect(emptySources(await hydrate())).toBe(true);
    }
    for (const extra of [{ redirected: true }, { url: "https://evil.test/changed" }]) {
      vi.stubGlobal("fetch", vi.fn(async () => { const response = imageResponse(); for (const [k,v] of Object.entries(extra)) Object.defineProperty(response, k, { value: v }); return response; }));
      expect(emptySources(await hydrate())).toBe(true);
    }
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { headers: { "content-type": "image/png", "content-length": "455561" } })));
    expect(emptySources(await hydrate())).toBe(true);
  });
  it("bounds signing and slow body reads; timeout yields guidance and releases body readers", async () => {
    vi.useFakeTimers(); mocks.signed.mockImplementation(() => new Promise(() => {}));
    let pending = hydrate(); await vi.advanceTimersByTimeAsync(PULSE_IMAGE_TIMEOUT_MS + 1);
    expect(emptySources(await pending)).toBe(true);
    mocks.signed.mockResolvedValue(signed); const cancelled = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream({ cancel: cancelled }), { headers: { "content-type": "image/png", "content-length": "455561" } })));
    pending = hydrate(); await vi.advanceTimersByTimeAsync(PULSE_IMAGE_TIMEOUT_MS + 1);
    expect(emptySources(await pending)).toBe(true); expect(cancelled).toHaveBeenCalled();
  });
  it("aborts on request disconnect and never begins storage for already-aborted requests", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(hydratePulseLessonImages(html, controller.signal)).rejects.toThrow();
    // Abort before initiating work is required, not just before returning bytes.
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("cancels in-flight signing on disconnect and does not fetch when a signer resolves late", async () => {
    let release!: (url: string) => void;
    mocks.signed.mockImplementation(() => new Promise<string>(resolve => { release = resolve; }));
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    const pending = hydratePulseLessonImages(html, controller.signal);
    expect(mocks.signed).toHaveBeenCalledTimes(2);
    controller.abort();
    await expect(pending).rejects.toThrow();
    release(signed); await Promise.resolve();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.skipIf(!process.env.PULSE_IMAGE_FIXTURE_DIR)("verifies genuine approved external PNG bytes end-to-end without storing binaries in the repository", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
      expect(init).toMatchObject({ method: "GET", redirect: "error", cache: "no-store" });
      const index = (globalThis.fetch as any).mock.calls.length - 1;
      const name = index === 0 ? "pulse-home-approved-final-62s.png" : "pulse-quality-approved-final-255s.png";
      return imageResponse(fs.readFileSync(path.join(process.env.PULSE_IMAGE_FIXTURE_DIR!, name)));
    }));
    const output = await hydrate();
    expect(Object.values(srcs(output)).every((x: any) => /^data:image\/png;base64,/.test(x.src))).toBe(true);
    expect(output).not.toContain("Signature="); expect(output).not.toContain("__ACADEMY_PRIVATE_PULSE_");
    for (const asset of Object.values(registry)) expect(output.includes(asset.key)).toBe(false);
  });
});

describe("authenticated Pulse HTML API only", () => {
  it("denies missing/invalid/cron identities and unknown routes/queries without signing or fetching images", async () => {
    const origin = await endpoint();
    for (const identity of [null, {}, { id: 0 }, { id: "41" }, { id: 1.5 }, { id: 41, isCron: true }]) {
      mocks.user = identity;
      expect((await globalFetch(origin + "/api/training-academy/modules/o-pulse")).status).toBe(401);
    }
    mocks.user = { id: 41 };
    for (const route of ["o-pulse?image=pulse-home", "o-pulse?key=x", "o-pulse?url=x", "o-pulse.html", "../private", "__proto__"]) expect((await globalFetch(origin + "/api/training-academy/modules/" + route)).status).toBe(404);
    expect((await globalFetch(origin + "/api/training-academy/lesson-images/o-pulse/pulse-home")).status).toBe(404);
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("returns all other 35 exact source bodies and policies with no storage reads", async () => {
    const origin = await endpoint(); mocks.user = { id: 41 };
    for (const module of ACADEMY_MODULES.filter(m => m.id !== "o-pulse")) {
      const response = await globalFetch(origin + module.moduleHref);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-security-policy")).toBe(ACADEMY_CONTENT_SECURITY_POLICY);
      expect(await response.text()).toBe(fs.readFileSync(path.join(root, "modules", module.file), "utf8"));
    }
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("keeps private/no-store/nosniff/no-referrer/auth/frame headers while showing per-image guidance on storage failure", async () => {
    const origin = await endpoint(); mocks.user = { id: 41 }; mocks.signed.mockRejectedValue(new Error("secret signed URL"));
    const response = await globalFetch(origin + "/api/training-academy/modules/o-pulse");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(response.headers.get("content-security-policy")).toBe(ACADEMY_CONTENT_SECURITY_POLICY.replace(`img-src 'self' ${ACADEMY_IMAGE_CDN_ORIGIN}`, `img-src 'self' ${ACADEMY_IMAGE_CDN_ORIGIN} data:`));
    const output = await response.text(); expect(emptySources(output)).toBe(true); expect(output).not.toContain("secret signed URL");
  });
});

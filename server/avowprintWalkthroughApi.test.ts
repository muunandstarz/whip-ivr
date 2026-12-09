import express from "express";
import type { Request, Response as ExpressResponse } from "express";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolAssetSet } from "./academyToolsAssets";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), google: vi.fn(), access: vi.fn(), signed: vi.fn(), registry: {} as Record<string, ToolAssetSet> }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: mocks.auth } }));
vi.mock("./avowGoogleAuth", () => ({ authenticateAvowGoogleRequest: mocks.google }));
vi.mock("./avowWorkspaceAccess", () => ({ getApplicationAccess: mocks.access }));
vi.mock("./storage", () => ({ storageGetSignedUrl: mocks.signed }));
vi.mock("./avowprintWalkthroughAssets", () => ({ WALKTHROUGH_ASSETS: mocks.registry }));
import { registerWalkthroughApi, walkthroughMediaHandler } from "./avowprintWalkthroughApi";
import { ACADEMY_IMAGE_CDN_ORIGIN } from "../shared/trainingAcademySecurity";

const nativeFetch = globalThis.fetch;
const upstream = vi.fn();
const ids = ["total-loss", "standalone"] as const;
const resources = ["video", "captions", "transcript"] as const;
const bytes = {
  video: Buffer.from("SYNTHETIC_ONLY_MP4_BYTES"),
  captions: Buffer.from("WEBVTT\n\n00:00.000 --> 00:01.000\nSynthetic caption\n"),
  transcript: Buffer.from("# Synthetic walkthrough transcript\n"),
};
const mimes = { video: "video/mp4", captions: "text/vtt", transcript: "text/markdown" } as const;
const signedUrl = `${ACADEMY_IMAGE_CDN_ORIGIN}/private/synthetic.mp4?Signature=test-secret`;
let server: Server;
let base: string;
function request(path = "total-loss/video", init?: RequestInit) {
  return nativeFetch(`${base}/api/avowprint/walkthroughs/${path}`, init);
}
function response(body: BodyInit | null, overrides: { status?: number; mime?: string; size?: string; range?: string; encoding?: string } = {}) {
  return new Response(body, { status: overrides.status ?? 200, headers: {
    "Content-Type": overrides.mime ?? "video/mp4",
    "Content-Length": overrides.size ?? String(bytes.video.length),
    ...(overrides.range ? { "Content-Range": overrides.range } : {}),
    ...(overrides.encoding ? { "Content-Encoding": overrides.encoding } : {}),
  } });
}
function privacy(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
  expect(res.headers.get("pragma")).toBe("no-cache");
  expect(res.headers.get("vary")).toContain("Cookie, Origin, X-Impersonate-Handler-Id");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  expect(res.headers.get("location")).toBeNull();
  expect(res.headers.get("access-control-allow-origin")).toBeNull();
  expect([...res.headers.values()].join(" ")).not.toMatch(/private\/|Signature=|test-secret/);
}

beforeAll(async () => {
  expect(process.env.DATABASE_URL).toBe("");
  const app = express();
  // A middleware-supplied identity must never substitute native SDK auth.
  app.use((req, _res, next) => { (req as any).user = { id: 999, role: "admin" }; next(); });
  registerWalkthroughApi(app);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test address");
  base = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
beforeEach(() => {
  vi.clearAllMocks();
  for (const id of Object.keys(mocks.registry)) delete mocks.registry[id];
  for (const id of ids) {
    mocks.registry[id] = { version: "avowprint-20261208-v2" } as ToolAssetSet;
    for (const resource of resources) mocks.registry[id][resource] = {
      key: `private/synthetic/${id}/${resource}`,
      bytes: bytes[resource].length,
      sha256: createHash("sha256").update(bytes[resource]).digest("hex"),
      mime: mimes[resource],
    };
  }
  // Explicit synthetic Claims admission for the same authenticated team member;
  // identity alone no longer admits walkthroughs. Scope regressions live in the
  // separate walkthrough scope test with denied/nonmember/Google-only fixtures.
  mocks.google.mockResolvedValue(null);
  mocks.access.mockImplementation(async actor => ({ claimsDesk: actor?.id === 41 && actor.avowGoogleVerified !== true, workspace: false, workspaceAdmin: false, companyOwner: false }));
  mocks.auth.mockResolvedValue({ id: 41, role: "user", handlerProfileId: 6 });
  mocks.signed.mockResolvedValue(signedUrl);
  upstream.mockImplementation(async (_url, init) => {
    const key = mocks.signed.mock.calls.at(-1)![0] as string;
    const resource = key.split("/").at(-1) as typeof resources[number];
    const range = init.headers.Range as string | undefined;
    const [from, to] = range ? range.slice(6).split("-").map(Number) : [0, bytes[resource].length - 1];
    const body = bytes[resource].subarray(from, to + 1);
    return response(init.method === "HEAD" ? null : body, {
      status: range ? 206 : 200, mime: mimes[resource], size: String(body.length),
      range: range ? `bytes ${from}-${to}/${bytes[resource].length}` : undefined,
    });
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(upstream);
});

describe("native authentication and read-only preview", () => {
  it.each([null, { id: 0 }, { id: -1 }, { id: "41" }, { id: 1.5 }, { id: Number.MAX_SAFE_INTEGER + 1 }, { id: 41, isCron: true }])("denies invalid/cron native identity %j before storage", async user => {
    mocks.auth.mockResolvedValue(user);
    const res = await request();
    expect(res.status).toBe(401); privacy(res);
    expect(mocks.signed).not.toHaveBeenCalled(); expect(upstream).not.toHaveBeenCalled();
  });
  it("fails closed on SDK errors without reflecting auth material or trusting spoofed headers", async () => {
    mocks.auth.mockRejectedValue(new Error("Bearer credential private/key Signature=test-secret"));
    const res = await request("total-loss/video", { headers: { "x-user-id": "41", "x-role": "admin", Authorization: "Bearer spoof" } });
    expect(res.status).toBe(401); expect(await res.text()).not.toMatch(/credential|private\/|Signature=|spoof/);
    expect(mocks.auth).toHaveBeenCalledOnce(); expect(mocks.signed).not.toHaveBeenCalled();
  });
  it.each(["", "0", "-1", "07", "1.5", "1e2", "7,8", "9007199254740992"])("rejects malformed admin preview %j", async preview => {
    mocks.auth.mockResolvedValue({ id: 41, role: "admin" });
    expect((await request("total-loss/video", { headers: { "x-impersonate-handler-id": preview } })).status).toBe(403);
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("rejects non-admin previews and resolved impersonated identities", async () => {
    expect((await request("total-loss/video", { headers: { "x-impersonate-handler-id": "7" } })).status).toBe(403);
    for (const flag of ["isImpersonating", "impersonating"]) {
      mocks.auth.mockResolvedValue({ id: 41, role: "admin", [flag]: true });
      expect((await request()).status).toBe(403);
    }
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it.each(["user", "admin"])("allows signed-in %s team watch without enrollment or a preview header", async role => {
    mocks.auth.mockResolvedValue({ id: 41, role, handlerProfileId: 6 });
    const res = await request(); expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes.video);
  });
  it("permits native signed-in admin read-only preview", async () => {
    mocks.auth.mockResolvedValue({ id: 41, role: "admin" });
    const res = await request("standalone/captions", { headers: { "x-impersonate-handler-id": "7" } });
    expect(res.status).toBe(200); expect(await res.text()).toBe(bytes.captions.toString());
  });
  it.each([
    { Origin: "https://foreign.invalid" }, { Origin: "null" }, { Origin: "http://127.0.0.1" },
    { "Sec-Fetch-Site": "cross-site" }, { "Sec-Fetch-Site": "same-site" },
  ])("rejects cross-origin or cross-site metadata %j", async headers => {
    const res = await request("total-loss/video", { headers });
    expect(res.status).toBe(403); privacy(res); expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("accepts exact same-origin browser metadata", async () => {
    const res = await request("total-loss/video", { headers: { Origin: base, "Sec-Fetch-Site": "same-origin" } });
    expect(res.status).toBe(200); await res.arrayBuffer();
  });
  it("accepts same-origin HTTPS behind the managed TLS ingress", async () => {
    const res = await request("total-loss/video", { headers: {
      Origin: base.replace("http://", "https://"), "X-Forwarded-Proto": "https", "Sec-Fetch-Site": "same-origin",
    } });
    expect(res.status).toBe(200); expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes.video);
  });
  it.each(["https,http", "https://", "javascript", "HTTPS"])("does not trust invalid forwarded scheme %s", async protocol => {
    const res = await request("total-loss/video", { headers: { Origin: base.replace("http://", "https://"), "X-Forwarded-Proto": protocol } });
    expect(res.status).toBe(403); expect(mocks.signed).not.toHaveBeenCalled();
  });
});

describe("exact approved route, manifest and query allowlist", () => {
  it.each([
    "foreign/video", "__proto__/video", "constructor/video", "tools-driveplus/video", "total-loss/key",
    "total-loss/constructor", "total-loss/video/extra", "total-loss/video/", "TOTAL-LOSS/video",
    "total-loss/VIDEO", "total-loss/%76ideo", "total-loss/video?key=private/foreign", "total-loss/video?v=1",
    "total-loss/video?preview=7", "total-loss/video?key[a]=x", "total-loss/video?key=x&key=y",
  ])("fails closed for %s", async path => {
    const res = await request(path); expect(res.status).toBe(404); privacy(res);
    expect(mocks.signed).not.toHaveBeenCalled(); expect(upstream).not.toHaveBeenCalled();
  });
  it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])("does not permit %s or write anything", async method => {
    const res = await request("total-loss/video", { method }); expect(res.status).toBe(404); privacy(res);
    expect(mocks.signed).not.toHaveBeenCalled(); expect(upstream).not.toHaveBeenCalled();
  });
  it("denies an unapproved ID even if the registry contains it", async () => {
    mocks.registry.foreign = structuredClone(mocks.registry["total-loss"]);
    expect((await request("foreign/video")).status).toBe(404); expect(mocks.signed).not.toHaveBeenCalled();
  });
  it.each(["missing", "version", "key", "hash", "size", "oversize"])("rejects invalid manifest %s before signing", async fault => {
    const set = mocks.registry["total-loss"];
    if (fault === "missing") delete mocks.registry["total-loss"];
    if (fault === "version") set.version = "avowprint-older-v1";
    if (fault === "key") set.video.key = "private/../unapproved.mp4";
    if (fault === "hash") set.video.sha256 = "not-a-hash";
    if (fault === "size") set.video.bytes = 0;
    if (fault === "oversize") set.video.bytes = 250_000_001;
    expect((await request()).status).toBe(404); expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("rejects wrong manifest MIME and excessive text size without upstream work", async () => {
    mocks.registry["total-loss"].video.mime = "text/vtt";
    expect((await request()).status).toBe(503);
    mocks.registry["total-loss"].captions.bytes = 1_000_001;
    expect((await request("total-loss/captions")).status).toBe(503);
    expect(mocks.signed).not.toHaveBeenCalled();
  });
});

describe.each(ids)("approved read delivery: %s", id => {
  it.each(resources)("GET %s returns only verified bytes with private headers", async resource => {
    const res = await request(`${id}/${resource}`); expect(res.status).toBe(200); privacy(res);
    expect(res.headers.get("content-type")).toBe(mimes[resource] + (resource === "video" ? "" : "; charset=utf-8"));
    expect(res.headers.get("content-length")).toBe(String(bytes[resource].length));
    expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes[resource]);
    expect(mocks.signed).toHaveBeenCalledWith(mocks.registry[id][resource].key);
    expect(upstream).toHaveBeenCalledWith(signedUrl, expect.objectContaining({ method: "GET", redirect: "error", signal: expect.any(AbortSignal) }));
  });
  it.each(resources)("HEAD %s supplies validated headers without a body", async resource => {
    const res = await request(`${id}/${resource}`, { method: "HEAD" }); expect(res.status).toBe(200); privacy(res);
    expect(await res.text()).toBe(""); expect(res.headers.get("content-length")).toBe(String(bytes[resource].length));
    expect(upstream.mock.calls[0][1].method).toBe("HEAD");
  });
  it.each([
    ["bytes=2-6", 2, 6], ["bytes=3-", 3, bytes.video.length - 1],
    ["bytes=-5", bytes.video.length - 5, bytes.video.length - 1], ["bytes=0-9999", 0, bytes.video.length - 1],
  ])("streams normalized single range %s", async (Range, from, to) => {
    const res = await request(`${id}/video`, { headers: { Range: String(Range) } });
    expect(res.status).toBe(206); privacy(res);
    expect(res.headers.get("content-range")).toBe(`bytes ${from}-${to}/${bytes.video.length}`);
    expect(res.headers.get("accept-ranges")).toBe("bytes");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes.video.subarray(Number(from), Number(to) + 1));
    expect(upstream.mock.calls[0][1].headers).toEqual({ Range: `bytes=${from}-${to}` });
  });
  it("supports range HEAD with no response body", async () => {
    const res = await request(`${id}/video`, { method: "HEAD", headers: { Range: "bytes=1-3" } });
    expect(res.status).toBe(206); expect(res.headers.get("content-range")).toBe(`bytes 1-3/${bytes.video.length}`);
    expect(res.headers.get("content-length")).toBe("3"); expect(await res.text()).toBe("");
  });
  it.each(["bytes=0-1,3-4", "bytes=-0", "bytes=999-", "bytes=8-2", "junk", "bytes=", "bytes=9007199254740992-"])("rejects bad range %s before signing", async Range => {
    const res = await request(`${id}/video`, { headers: { Range } }); expect(res.status).toBe(416);
    expect(res.headers.get("content-range")).toBe(`bytes */${bytes.video.length}`); expect(mocks.signed).not.toHaveBeenCalled();
  });
  it.each(["captions", "transcript"])("rejects ranges for %s", async resource => {
    expect((await request(`${id}/${resource}`, { headers: { Range: "bytes=0-1" } })).status).toBe(416);
    expect(mocks.signed).not.toHaveBeenCalled();
  });
});

describe("bounded text and upstream failure handling", () => {
  it.each(["captions", "transcript"] as const)("fails closed on %s hash mismatch without exposing content", async resource => {
    mocks.registry["total-loss"][resource].sha256 = "0".repeat(64);
    const res = await request(`total-loss/${resource}`); expect(res.status).toBe(503); privacy(res);
    expect(await res.text()).not.toContain("Synthetic");
  });
  it("requires a valid WEBVTT header even for hash-matching text", async () => {
    const bad = Buffer.from("NOTVTT\n\n00:00.000 --> 00:01.000\nInvalid\n");
    const asset = mocks.registry["total-loss"].captions;
    asset.bytes = bad.length; asset.sha256 = createHash("sha256").update(bad).digest("hex");
    upstream.mockResolvedValueOnce(response(bad, { mime: "text/vtt", size: String(bad.length) }));
    expect((await request("total-loss/captions")).status).toBe(503);
  });
  it.each(["truncated", "oversized"])("does not return %s text even with matching declared length", async mode => {
    const body = mode === "truncated" ? bytes.transcript.subarray(0, 3) : Buffer.concat([bytes.transcript, Buffer.from("EXTRA")]);
    upstream.mockResolvedValueOnce(response(body, { mime: "text/markdown", size: String(bytes.transcript.length) }));
    const res = await request("total-loss/transcript"); expect(res.status).toBe(503); privacy(res);
    expect(await res.text()).not.toContain("Synthetic");
  });
  it("rejects invalid UTF-8 even if manifest bytes and hash match", async () => {
    const body = Buffer.from([0xff, 0xfe]); const asset = mocks.registry["total-loss"].transcript;
    asset.bytes = body.length; asset.sha256 = createHash("sha256").update(body).digest("hex");
    upstream.mockResolvedValueOnce(response(body, { mime: "text/markdown", size: String(body.length) }));
    expect((await request("total-loss/transcript")).status).toBe(503);
  });
  it.each([
    { status: 302 }, { status: 206 }, { status: 403 }, { mime: "text/html" }, { size: "999" }, { size: "" },
    { range: `bytes 0-${bytes.video.length - 1}/${bytes.video.length}` }, { encoding: "gzip" },
  ])("rejects unexpected upstream metadata %j and cancels its body", async metadata => {
    const cancel = vi.fn();
    upstream.mockResolvedValueOnce(response(new ReadableStream({ cancel }), metadata));
    const res = await request(); expect(res.status).toBe(503); privacy(res); await res.text();
    expect(cancel).toHaveBeenCalledOnce();
  });
  it("rejects wrong or ignored upstream ranges", async () => {
    for (const metadata of [{ status: 200 }, { status: 206, range: `bytes 1-3/${bytes.video.length}` }]) {
      upstream.mockResolvedValueOnce(response("abc", { ...metadata, size: "3" }));
      expect((await request("total-loss/video", { headers: { Range: "bytes=0-2" } })).status).toBe(503);
    }
  });
  it.each([
    "https://foreign.invalid/private/test?Signature=secret", `${ACADEMY_IMAGE_CDN_ORIGIN}/x#fragment`,
    "https://user:password@d36hbw14aib5lz.cloudfront.net/private/test", "http://d36hbw14aib5lz.cloudfront.net/x",
  ])("does not fetch an unapproved signed URL %s", async url => {
    mocks.signed.mockResolvedValueOnce(url);
    const res = await request(); expect(res.status).toBe(503); privacy(res);
    expect(await res.text()).not.toMatch(/Signature=|password|foreign/); expect(upstream).not.toHaveBeenCalled();
  });
  it("does not reflect storage/provider errors or credentials", async () => {
    for (const fn of [mocks.signed, upstream]) {
      fn.mockRejectedValueOnce(new Error(`secret credential ${signedUrl} private/synthetic/total-loss/video`));
      const res = await request(); expect(res.status).toBe(503); privacy(res);
      expect(await res.text()).toBe("Walkthrough media temporarily unavailable. Please retry.");
    }
  });
  it("terminates truncated streamed video instead of accepting mismatched bytes", async () => {
    upstream.mockResolvedValueOnce(response(bytes.video.subarray(0, 2)));
    await expect(request().then(res => res.arrayBuffer())).rejects.toThrow();
  });
  it("terminates oversized streamed video without yielding oversized chunks", async () => {
    upstream.mockResolvedValueOnce(response(Buffer.concat([bytes.video, Buffer.from("EXTRA")])));
    await expect(request().then(res => res.arrayBuffer())).rejects.toThrow();
  });
});

// Direct Express-shaped response fixtures make cancellation/timeouts deterministic,
// without waiting two minutes or letting a synthetic upstream touch a provider.
function directRequest() {
  const req = Object.assign(new EventEmitter(), {
    headers: { host: "local.test" }, protocol: "https", method: "GET", params: { id: "total-loss", resource: "transcript" },
    query: {}, path: "/api/avowprint/walkthroughs/total-loss/transcript", originalUrl: "/api/avowprint/walkthroughs/total-loss/transcript", aborted: false,
    get: (name: string) => name === "host" ? "local.test" : undefined,
  });
  const res = Object.assign(new EventEmitter(), {
    writableEnded: false, destroyed: false, headersSent: false,
    set: vi.fn().mockReturnThis(), status: vi.fn().mockReturnThis(), type: vi.fn().mockReturnThis(),
    removeHeader: vi.fn(), send: vi.fn().mockReturnThis(), end: vi.fn().mockReturnThis(), destroy: vi.fn(),
  });
  return { req, res, run: () => walkthroughMediaHandler(req as unknown as Request, res as unknown as ExpressResponse, vi.fn()) };
}
describe("disconnect and timeout cancellation", () => {
  it.each(["close", "aborted", "timeout"])("cancels upstream body on %s and removes listeners", async event => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    upstream.mockResolvedValueOnce(response(new ReadableStream({ cancel }), { mime: "text/markdown", size: String(bytes.transcript.length) }));
    const ctx = directRequest(); const pending = ctx.run();
    for (let i = 0; i < 10 && upstream.mock.calls.length === 0; i++) await Promise.resolve();
    // Let the handler acquire the reader before triggering a transport event.
    await Promise.resolve(); await Promise.resolve();
    if (event === "timeout") await vi.advanceTimersByTimeAsync(120_000);
    else if (event === "close") ctx.res.emit("close");
    else ctx.req.emit("aborted");
    await pending;
    expect(upstream.mock.calls[0][1].signal.aborted).toBe(true);
    expect(cancel).toHaveBeenCalledOnce();
    expect(ctx.req.listenerCount("aborted")).toBe(0); expect(ctx.res.listenerCount("close")).toBe(0);
    expect(ctx.res.status).toHaveBeenCalledWith(503); expect(vi.getTimerCount()).toBe(0);
  });
  it("cancels an unexpected HEAD body without consuming it", async () => {
    const cancel = vi.fn(); upstream.mockResolvedValueOnce(response(new ReadableStream({ cancel })));
    const res = await request("total-loss/video", { method: "HEAD" });
    expect(res.status).toBe(200); expect(await res.text()).toBe(""); expect(cancel).toHaveBeenCalledOnce();
  });
  it("rejects array-shaped preview headers rather than coerce them", async () => {
    mocks.auth.mockResolvedValue({ id: 41, role: "admin" });
    const ctx = directRequest(); (ctx.req.headers as Record<string, unknown>)["x-impersonate-handler-id"] = ["7", "8"];
    await ctx.run(); expect(ctx.res.status).toHaveBeenCalledWith(403); expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("fails closed on even an empty raw query delimiter", async () => {
    const ctx = directRequest(); ctx.req.originalUrl += "?";
    await ctx.run(); expect(ctx.res.status).toHaveBeenCalledWith(404); expect(mocks.signed).not.toHaveBeenCalled();
  });
});

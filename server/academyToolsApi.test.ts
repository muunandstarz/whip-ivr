import express from "express";
import { createHash } from "node:crypto";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), signed: vi.fn() }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: mocks.auth } }));
vi.mock("./storage", () => ({ storageGetSignedUrl: mocks.signed }));
import { registerAcademyToolsApi, toolByteRange } from "./academyToolsApi";
import { TOOL_ASSETS } from "./academyToolsAssets";
import { ACADEMY_IMAGE_CDN_ORIGIN } from "../shared/trainingAcademySecurity";
const nativeFetch = globalThis.fetch;
let server: Server; let base: string;
const media = Buffer.from("TEST_ONLY_MP4_BYTES");
const captions = Buffer.from("WEBVTT\n\n00:00.000 --> 00:01.000\nTest-only caption\n");
const transcript = Buffer.from("# Test-only transcript\n");
const original = structuredClone(TOOL_ASSETS["tools-driveplus"]);
beforeAll(async () => {
  const app = express(); registerAcademyToolsApi(app); server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(async () => { TOOL_ASSETS["tools-driveplus"] = original; await new Promise<void>(resolve => server.close(() => resolve())); });
const upstream = vi.fn();
beforeEach(() => {
  vi.restoreAllMocks(); vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ id: 41, role: "user" }); mocks.signed.mockResolvedValue(`${ACADEMY_IMAGE_CDN_ORIGIN}/private/test?Signature=test`);
  TOOL_ASSETS["tools-driveplus"] = structuredClone(original);
  for (const [resource, bytes] of [["video", media], ["captions", captions], ["transcript", transcript]] as const) {
    const asset = TOOL_ASSETS["tools-driveplus"][resource]; asset.bytes = bytes.length; asset.sha256 = createHash("sha256").update(bytes).digest("hex");
  }
  upstream.mockImplementation(async (_url, init) => {
    const mime = mocks.signed.mock.calls.at(-1)![0].endsWith(".mp4") ? "video/mp4" : mocks.signed.mock.calls.at(-1)![0].endsWith(".vtt") ? "text/vtt" : "text/markdown";
    const bytes = mime === "video/mp4" ? media : mime === "text/vtt" ? captions : transcript;
    const range = init.headers.Range;
    const [from, to] = range ? range.replace("bytes=", "").split("-").map(Number) : [0, bytes.length - 1];
    const body = bytes.subarray(from, to + 1);
    return new Response(init.method === "HEAD" ? null : body, { status: range ? 206 : 200, headers: { "Content-Type": mime, "Content-Length": String(body.length), ...(range ? { "Content-Range": `bytes ${from}-${to}/${bytes.length}` } : {}) } });
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(upstream);
});
const request = (resource = "video", init?: RequestInit) => nativeFetch(`${base}/api/academy-tools/tools-driveplus/${resource}`, init);
describe("private Tools media API", () => {
  it("denies anonymous and cron before signing", async () => {
    for (const user of [null, { id: 0 }, { id: 41, isCron: true }]) { mocks.auth.mockResolvedValue(user); expect((await request()).status).toBe(401); }
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("rejects arbitrary keys, query selectors, pending modules and invalid resource routes", async () => {
    for (const path of ["tools-driveplus/video?key=private/foreign", "tools-snapsheet-notes/video", "tools-driveplus/foreign", "unknown/video", "tools-driveplus/video/extra"]) expect((await nativeFetch(`${base}/api/academy-tools/${path}`)).status).toBe(404);
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("denies cross-site Origin and malformed/nonadmin preview but permits read-only native admin preview", async () => {
    expect((await request("video", { headers: { Origin: "https://foreign.test" } })).status).toBe(403);
    expect((await request("video", { headers: { "x-impersonate-handler-id": "7" } })).status).toBe(403);
    mocks.auth.mockResolvedValue({ id: 41, role: "admin" });
    expect((await request("video", { headers: { "x-impersonate-handler-id": "07" } })).status).toBe(403);
    const response = await request("video", { headers: { "x-impersonate-handler-id": "7" } });
    expect(response.status).toBe(200); expect(Buffer.from(await response.arrayBuffer())).toEqual(media);
  });
  it("streams exact native byte Range and HEAD without redirect/public key disclosure", async () => {
    const response = await request("video", { headers: { Range: "bytes=2-6" } });
    expect(response.status).toBe(206); expect(response.headers.get("content-range")).toBe(`bytes 2-6/${media.length}`);
    expect(response.headers.get("accept-ranges")).toBe("bytes"); expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("location")).toBeNull(); expect(Buffer.from(await response.arrayBuffer())).toEqual(media.subarray(2, 7));
    expect(mocks.signed).toHaveBeenCalledWith(original.video.key);
    const head = await request("video", { method: "HEAD" }); expect(head.status).toBe(200); expect(await head.text()).toBe("");
  });
  it("rejects invalid/multi/out-of-bounds Range before fetching upstream", async () => {
    for (const Range of ["bytes=0-1,3-4", "bytes=-0", "bytes=90-100", "bytes=8-2", "junk"]) expect((await request("video", { headers: { Range } })).status).toBe(416);
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("serves hash-verified VTT/transcript with exact MIME", async () => {
    const vtt = await request("captions"); expect(vtt.status).toBe(200); expect(vtt.headers.get("content-type")).toContain("text/vtt"); expect(await vtt.text()).toBe(captions.toString());
    const text = await request("transcript"); expect(text.status).toBe(200); expect(await text.text()).toBe(transcript.toString());
    TOOL_ASSETS["tools-driveplus"].captions.sha256 = "0".repeat(64);
    expect((await request("captions")).status).toBe(503);
  });
  it("fails closed on signing failures/unapproved URLs, MIME, status and size", async () => {
    mocks.signed.mockRejectedValueOnce(new Error("storage offline")); expect((await request()).status).toBe(503);
    mocks.signed.mockResolvedValueOnce("https://foreign.test/video"); expect((await request()).status).toBe(503);
    for (const change of [{ status: 302 }, { mime: "text/html" }, { size: 900 }]) {
      upstream.mockResolvedValueOnce(new Response("x", { status: change.status ?? 200, headers: { "Content-Type": change.mime ?? "video/mp4", "Content-Length": String(change.size ?? media.length) } }));
      expect((await request()).status).toBe(503);
    }
  });
});

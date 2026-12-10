import { readFileSync } from "node:fs";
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
import { ACADEMY_TOOLS, toolMediaReady } from "../shared/academyToolsCatalog";
const nativeFetch = globalThis.fetch;
let server: Server; let base: string;
const media = Buffer.from("TEST_ONLY_MP4_BYTES");
const captions = Buffer.from("WEBVTT\n\n00:00.000 --> 00:01.000\nTest-only caption\n");
const transcript = Buffer.from("# Test-only transcript\n");
const readyIds = ["tools-driveplus", "tools-snapsheet-queues-details", "tools-snapsheet-exposures", "tools-snapsheet-financials", "tools-snapsheet-notes", "tools-snapsheet-email", "tools-slack", "tools-claims-desk", "tools-claims-pulse", "tools-fnol-reporting"] as const;
const original = structuredClone(TOOL_ASSETS);
beforeAll(async () => {
  const app = express(); registerAcademyToolsApi(app); server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(async () => { Object.assign(TOOL_ASSETS, original); await new Promise<void>(resolve => server.close(() => resolve())); });
const upstream = vi.fn();
beforeEach(() => {
  vi.restoreAllMocks(); vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ id: 41, role: "user" }); mocks.signed.mockResolvedValue(`${ACADEMY_IMAGE_CDN_ORIGIN}/private/test?Signature=test`);
  Object.assign(TOOL_ASSETS, structuredClone(original));
  for (const id of readyIds) {
    for (const [resource, bytes] of [["video", media], ["captions", captions], ["transcript", transcript]] as const) {
      const asset = TOOL_ASSETS[id][resource]; asset.bytes = bytes.length; asset.sha256 = createHash("sha256").update(bytes).digest("hex");
    }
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
describe.each(readyIds)("private Tools media API: %s", moduleId => {
  const request = (resource = "video", init?: RequestInit) => nativeFetch(`${base}/api/academy-tools/${moduleId}/${resource}`, init);
  it("allows exactly the ten approved ready IDs with matching asset revisions", () => {
    expect(ACADEMY_TOOLS.filter(toolMediaReady).map(module => module.id)).toEqual(readyIds);
    expect(Object.keys(TOOL_ASSETS).sort()).toEqual([...readyIds].sort());
    for (const id of readyIds) expect(TOOL_ASSETS[id].version).toBe(ACADEMY_TOOLS.find(module => module.id === id)!.version);
  });
  it("denies anonymous and cron before signing", async () => {
    for (const user of [null, { id: 0 }, { id: 41, isCron: true }]) { mocks.auth.mockResolvedValue(user); expect((await request()).status).toBe(401); }
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("rejects arbitrary keys, query selectors, unavailable modules and invalid resource routes", async () => {
    for (const path of ["tools-driveplus/video?key=private/foreign", "tools-driveplus/foreign", "unknown/video", "tools-driveplus/video/extra"]) expect((await nativeFetch(`${base}/api/academy-tools/${path}`)).status).toBe(404);
    const unavailable = ACADEMY_TOOLS.find(module => module.id === moduleId)!;
    const approvedMedia = unavailable.media;
    try {
      unavailable.media = null;
      for (const resource of ["video", "captions", "transcript"]) expect((await request(resource)).status).toBe(404);
      expect(mocks.signed).not.toHaveBeenCalled();
      expect(upstream).not.toHaveBeenCalled();
    } finally {
      unavailable.media = approvedMedia;
    }
    expect(unavailable.media).toBe(approvedMedia);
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
    expect(mocks.signed).toHaveBeenCalledWith(original[moduleId].video.key);
    const head = await request("video", { method: "HEAD" }); expect(head.status).toBe(200); expect(await head.text()).toBe("");
  });
  it("rejects invalid/multi/out-of-bounds Range before fetching upstream", async () => {
    for (const Range of ["bytes=0-1,3-4", "bytes=-0", "bytes=90-100", "bytes=8-2", "junk"]) expect((await request("video", { headers: { Range } })).status).toBe(416);
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("serves hash-verified VTT/transcript with exact MIME", async () => {
    const vtt = await request("captions"); expect(vtt.status).toBe(200); expect(vtt.headers.get("content-type")).toContain("text/vtt"); expect(await vtt.text()).toBe(captions.toString());
    const text = await request("transcript"); expect(text.status).toBe(200); expect(await text.text()).toBe(transcript.toString());
    TOOL_ASSETS[moduleId].captions.sha256 = "0".repeat(64);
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

it("pins the approved Notes version, exact hashes, sizes and MIME without private keys in shared media", () => {
  const notes = ACADEMY_TOOLS.find(module => module.id === "tools-snapsheet-notes")!;
  expect(original[notes.id]).toMatchObject({
    version: "snapsheet-notes-20261205-v1",
    video: { sha256: "bf12a9a99fd013dd51ba1ffb59318b4954312badd6293a1c29bd90df5a0b892d", bytes: 4134143, mime: "video/mp4" },
    captions: { sha256: "71e5fea31ba0e165253bf92c0c0d821917eae260cf28746bc30002a4edd61447", bytes: 2331, mime: "text/vtt" },
    transcript: { sha256: "d44c3255d00cc62443e38585c7c8710ff615d5ba6ce84fb117c684cf6e0d7827", bytes: 1595, mime: "text/markdown" },
  });
  expect(notes.version).toBe(original[notes.id].version);
  expect(JSON.stringify(notes.media)).not.toMatch(/private\/|Signature=|X-Amz-|https?:\/\//);
});

it.each([
  {
    "id": "tools-snapsheet-exposures",
    "expected": {
      "version": "snapsheet-exposures-20261207-v2",
      "video": {
        "sha256": "fbf8d2ee0a0c3fa9b8c69ff9d21fe5349fa59851b062c0c400bacb382133e404",
        "bytes": 2797599,
        "mime": "video/mp4"
      },
      "captions": {
        "sha256": "b5a0f639ff064bc1d907125c106e4124cb6c2c2cfa7ff59f3ca5a09ca41309db",
        "bytes": 2723,
        "mime": "text/vtt"
      },
      "transcript": {
        "sha256": "764ad6eb5c52d4c289f071631350fa415f8027c34730d9da128af0b39a006d6d",
        "bytes": 2524,
        "mime": "text/markdown"
      }
    }
  },
  {
    "id": "tools-snapsheet-financials",
    "expected": {
      "version": "snapsheet-financials-20261207-v2",
      "video": {
        "sha256": "5eedce2c1099cadd1a5e3ec22546772ef4c9fc6e18664c57b0f0542ccc5aad33",
        "bytes": 11119535,
        "mime": "video/mp4"
      },
      "captions": {
        "sha256": "55165dd90435384470705cd45948e379d8b29e779914dd6d1e5eb28133e0b0cb",
        "bytes": 8740,
        "mime": "text/vtt"
      },
      "transcript": {
        "sha256": "728f6bc5741cd74cd47972f8e9e61b5655a92b4291f8021f97d3c240e3a1c42e",
        "bytes": 6356,
        "mime": "text/markdown"
      }
    }
  },
  {
    "id": "tools-snapsheet-email",
    "expected": {
      "version": "snapsheet-email-20261205-v1",
      "video": {
        "sha256": "515f9643439729680f6e78a12ad0508596e64fa0c6fd2eb7436f69f455afb872",
        "bytes": 7916600,
        "mime": "video/mp4"
      },
      "captions": {
        "sha256": "6ea0000f889b71a7db84c0d41ba0b0de36fba950602c94db8240908748a219a7",
        "bytes": 4601,
        "mime": "text/vtt"
      },
      "transcript": {
        "sha256": "d7bcdd157e56ec0e98c6417ee7524a90f4d3b92bedc1f47117353ae50eb515fc",
        "bytes": 2956,
        "mime": "text/markdown"
      }
    }
  }
])("pins exact approved $id hashes, sizes, MIME and matching revision", ({ id, expected }) => {
  expect(original[id]).toMatchObject(expected);
  const module = ACADEMY_TOOLS.find(m => m.id === id)!;
  expect(module.version).toBe(original[id].version);
  expect(JSON.stringify(module.media)).not.toMatch(/private\/|Signature=|X-Amz-|https?:\/\//);
});

it.each([
  {
    "id": "tools-driveplus",
    "sha256": "70bcfc73d2a769e6653df35e9a5a2eef384383f86ee70ad9104157f1c60460e7"
  },
  {
    "id": "tools-snapsheet-queues-details",
    "sha256": "635cca5036a9dc23da6c4ef8ce42488c594267e7ed5ea860a9f4ac88293f416c"
  },
  {
    "id": "tools-snapsheet-exposures",
    "sha256": "f1c850febf6481a146c08fbbd32d856e36e436e04482ce2a0d49c0239c2ca56f"
  },
  {
    "id": "tools-snapsheet-notes",
    "sha256": "71314f33583cdf6bd380d6b2b22b3ceca74d38810cc1bd6cc874ddf1c021c8f4"
  }
])("pins current approved $id registration byte exactly", ({ id, sha256 }) => {
  const source = readFileSync(new URL("./academyToolsAssets.ts", import.meta.url), "utf8");
  const block = source.split(`  "${id}": {\n`)[1].split("\n  },")[0];
  expect(createHash("sha256").update(block).digest("hex")).toBe(sha256);
});

it("pins accepted Slack video, VTT and full Markdown hashes, exact sizes and MIME", () => {
  expect(original["tools-slack"]).toMatchObject({
  "version": "slack-20261205-v1",
  "video": {
    "sha256": "b6efdad61fc2a691c71cdf36cc964995fe079c48c5205f191354eb949dba1522",
    "bytes": 9143545,
    "mime": "video/mp4"
  },
  "captions": {
    "sha256": "27e132d321709bcfa1d6c339d144e274d6dfb530f3ea3a286d39faa5c1c935e4",
    "bytes": 5484,
    "mime": "text/vtt"
  },
  "transcript": {
    "sha256": "74076071564c54fe24e50a3a3a6eaf442d8c597d9aaadd6661a70a6be1fe29f9",
    "bytes": 3838,
    "mime": "text/markdown"
  }
});
  const slack = ACADEMY_TOOLS.find(m => m.id === "tools-slack")!;
  expect(slack.version).toBe(original[slack.id].version);
  expect(JSON.stringify(slack.media)).not.toMatch(/private\/|Signature=|X-Amz-|https?:\/\//);
});

it.each([
  {
    "id": "tools-snapsheet-financials",
    "sha256": "0ba5b8049632aaccb6f2f1bf5bba6e5270e594e57ffb3801fe127ee148193698"
  },
  {
    "id": "tools-snapsheet-email",
    "sha256": "05649435c2b37c81dcbd3eba141fb20247fae6ec66a2eb30ace212fb354ff490"
  }
])("pins current approved $id registration byte exactly alongside Slack", ({ id, sha256 }) => {
  const source = readFileSync(new URL("./academyToolsAssets.ts", import.meta.url), "utf8");
  const block = source.split(`  "${id}": {\n`)[1].split("\n  },")[0];
  expect(createHash("sha256").update(block).digest("hex")).toBe(sha256);
});

it("pins approved Claims Desk immutable MP4, VTT and full Markdown hashes, sizes, MIME and private registration", () => {
  expect(original["tools-claims-desk"]).toMatchObject({
  "version": "claims-desk-20261206-v2",
  "video": {
    "sha256": "35256d9951d8e94dc06da5e842ff60ac6c7efe1a82541ab1b6b05411dd13fcf0",
    "bytes": 10540351,
    "mime": "video/mp4"
  },
  "captions": {
    "sha256": "adc224b515110b71ad4fff7dec59e062fcbd05ab64b67e03feb35a721bb8d212",
    "bytes": 6363,
    "mime": "text/vtt"
  },
  "transcript": {
    "sha256": "9bf8e802b5c5e788fd0af82b0ee0194b94e2d5dd50e7a01214b309407625fd02",
    "bytes": 4471,
    "mime": "text/markdown"
  }
});
  const desk = ACADEMY_TOOLS.find(m => m.id === "tools-claims-desk")!;
  expect(desk.version).toBe(original[desk.id].version);
  for (const resource of ["video", "captions", "transcript"] as const) expect(original[desk.id][resource].key).toMatch(/^private\//);
  expect(JSON.stringify(desk.media)).not.toMatch(/private\/|Signature=|X-Amz-|https?:\/\//);
});

it("pins approved Claims Pulse immutable MP4, VTT and full Markdown hashes, sizes, MIME and private registration", () => {
  expect(original["tools-claims-pulse"]).toMatchObject({
    version: "claims-pulse-20261206-v2",
    video: { sha256: "7f1d4e4c6cbfd0e5b24a4f412d9925441880f29e287c492d20f3007f09d990bb", bytes: 18733956, mime: "video/mp4" },
    captions: { sha256: "3b2947b3af66f8d84d14bdaabf9740d588715963c3b2b3204fb958cfa22ef90b", bytes: 9779, mime: "text/vtt" },
    transcript: { sha256: "f6f873b35aeca3a62af39139904bc0dd15088efbd2aefa4cc0b885644c5fcb03", bytes: 6970, mime: "text/markdown" },
  });
  const pulse = ACADEMY_TOOLS.find(m => m.id === "tools-claims-pulse")!;
  expect(pulse.version).toBe(original[pulse.id].version);
  for (const resource of ["video", "captions", "transcript"] as const) expect(original[pulse.id][resource].key).toMatch(/^private\//);
  expect(JSON.stringify(pulse.media)).not.toMatch(/private\/|Signature=|X-Amz-|https?:\/\//);
});

it("preserves prior Slack registration byte exactly after Claims Desk append", () => {
  const source = readFileSync(new URL("./academyToolsAssets.ts", import.meta.url), "utf8");
  const block = source.split('  "tools-slack": {\n')[1].split("\n  },")[0];
  expect(createHash("sha256").update(block).digest("hex")).toBe("30c975644d30776cdcdac2be953323008c9622d64fe22780bf3a212d525993d3");
});

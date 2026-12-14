import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { File } from "node:buffer";
import { webcrypto } from "node:crypto";
import { uploadAvowAssets, AvowUploadError } from "./avowUpload";
import { AVOW_UPLOAD_CHUNK_BYTES } from "@shared/avowUpload";
const ID = "11111111-1111-4111-8111-111111111111", SESSION = "22222222-2222-4222-8222-222222222222";
const document = { id: ID, revision: 8, draft: {}, assets: [] };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const small = () => new File(["synthetic"], "synthetic.pdf") as unknown as globalThis.File;
const large = () => new File([new Uint8Array(25 * 1024 * 1024)], "large-synthetic.pdf") as unknown as globalThis.File;
const input = (file = small()) => ({ id: ID, revision: 7, slot: "document" as const, append: true, files: [file] });
let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => { for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, ""); vi.stubGlobal("crypto", webcrypto); fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe("safe shared Avow upload transport", () => {
  it.each([413, 500, 524, 200])("reports HTML HTTP %s as safe uncertain error, without exposing markup or retrying", async status => {
    fetcher.mockResolvedValue(new Response("<!html><h1>gateway failure</h1>", { status }));
    await expect(uploadAvowAssets(input())).rejects.toMatchObject({ name: "AvowUploadError", uncertain: true, message: expect.stringContaining(`unreadable response (HTTP ${status})`) });
    expect(fetcher).toHaveBeenCalledOnce();
    try { await uploadAvowAssets(input()); } catch (error) { expect((error as Error).message).not.toMatch(/Unexpected token|<!html>/); }
    expect(fetcher).toHaveBeenCalledTimes(2); // two explicit calls, no implicit retry
  });
  it("keeps small multipart slot/revision/append and does not rewrite original bytes", async () => {
    fetcher.mockResolvedValue(json(document)); const file = small(); await uploadAvowAssets(input(file));
    const [url, options] = fetcher.mock.calls[0]; expect(url).toBe(`/api/avowprint/documents/${ID}/assets`); expect(options.credentials).toBe("same-origin");
    expect(options.body.get("revision")).toBe("7"); expect(options.body.get("append")).toBe("true"); expect(options.body.get("slot")).toBe("document");
    expect(await options.body.get("files").text()).toBe("synthetic"); expect(fetcher).toHaveBeenCalledOnce();
  });
  it("sends <=4 MiB binary chunks, then exactly one final commit, with truthful phases", async () => {
    fetcher.mockImplementation(async (url: string) => url.endsWith("/uploads") ? json({ id: SESSION }) : url.endsWith("/commit") ? json(document) : json({ accepted: true }));
    const progress: string[] = []; const result = await uploadAvowAssets({ ...input(large()), onProgress: state => progress.push(state.phase) }); expect(result.revision).toBe(8);
    const chunkCalls = fetcher.mock.calls.filter(([, options]) => options.method === "PUT"); expect(chunkCalls).toHaveLength(7);
    expect(Math.max(...chunkCalls.map(([, options]) => options.body.size))).toBe(AVOW_UPLOAD_CHUNK_BYTES);
    expect(chunkCalls.every(([, options]) => /^[a-f0-9]{64}$/.test(options.headers["X-Avow-Chunk-SHA256"]))).toBe(true);
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/commit"))).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "DELETE")).toHaveLength(0);
    expect(progress[0]).toBe("preparing"); expect(progress.at(-1)).toBe("processing");
  });
  it("bounds transient chunk exhaustion to three attempts, cancels staging and never claims submission", async () => {
    fetcher.mockImplementation(async (url: string, options: RequestInit) => options.method === "DELETE" ? json({ cancelled: true }) : url.endsWith("/uploads") ? json({ id: SESSION }) : new Response("<!html>gateway body", { status: 500 }));
    const progress: { phase: string; uploadedBytes: number }[] = [];
    await expect(uploadAvowAssets({ ...input(large()), onProgress: state => progress.push(state) })).rejects.toMatchObject({ uncertain: false, message: expect.stringContaining("after 3 attempts. No document was submitted") });
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "PUT")).toHaveLength(3); expect(fetcher.mock.calls.filter(([, options]) => options.method === "DELETE")).toHaveLength(1);
    expect(fetcher.mock.calls.some(([url]) => url.endsWith("/commit"))).toBe(false);
    expect(progress.every(state => state.uploadedBytes === 0 && state.phase !== "processing")).toBe(true);
  });
  it.each(["network", 408, 429, 500, 502, 503, 504, 522, 524])("retries transient chunk %s with identical bytes/session/index/digest, then commits exactly once", async failure => {
    let chunks = 0;
    fetcher.mockImplementation(async (url: string, options: RequestInit) => {
      if (url.endsWith("/uploads")) return json({ id: SESSION });
      if (url.endsWith("/commit")) return json(document);
      if (options.method === "PUT" && chunks++ === 0) {
        if (failure === "network") throw new TypeError("Synthetic network interruption");
        return new Response("<!html>synthetic transient gateway", { status: failure as number });
      }
      return json({ accepted: true });
    });
    const file = large(), progress: number[] = [];
    await expect(uploadAvowAssets({ ...input(file), onProgress: state => progress.push(state.uploadedBytes) })).resolves.toEqual(document);
    const puts = fetcher.mock.calls.filter(([, options]) => options.method === "PUT");
    expect(puts).toHaveLength(8); expect(puts[0][0]).toBe(puts[1][0]);
    expect(puts[0][1].body).toBe(puts[1][1].body); expect(puts[0][1].headers).toBe(puts[1][1].headers);
    expect(Buffer.from(await puts[0][1].body.arrayBuffer()).equals(Buffer.from(await file.slice(0, AVOW_UPLOAD_CHUNK_BYTES).arrayBuffer()))).toBe(true);
    expect(puts[0][1].signal).not.toBe(puts[1][1].signal);
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/commit"))).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/uploads"))).toHaveLength(1);
    expect(fetcher.mock.calls.some(([, options]) => options.method === "DELETE")).toBe(false);
    expect(progress.at(-1)).toBe(file.size);
  });
  it("allows the second and last extra chunk retry, counting accepted bytes only once and committing once", async () => {
    let chunks = 0;
    fetcher.mockImplementation(async (url: string, options: RequestInit) => {
      if (url.endsWith("/uploads")) return json({ id: SESSION });
      if (url.endsWith("/commit")) return json(document);
      if (options.method === "PUT" && chunks++ < 2) return json({ message: "Synthetic temporarily unavailable" }, 503);
      return json({ accepted: true });
    });
    const progress: number[] = [], file = large();
    await uploadAvowAssets({ ...input(file), onProgress: state => { if (state.phase === "uploading") progress.push(state.uploadedBytes); } });
    const puts = fetcher.mock.calls.filter(([, options]) => options.method === "PUT");
    expect(puts).toHaveLength(9);
    expect(puts.slice(0, 3).every(([url, options]) => url === puts[0][0] && options.body === puts[0][1].body && options.headers === puts[0][1].headers)).toBe(true);
    expect(progress).toEqual([0, AVOW_UPLOAD_CHUNK_BYTES, 2 * AVOW_UPLOAD_CHUNK_BYTES, 3 * AVOW_UPLOAD_CHUNK_BYTES, 4 * AVOW_UPLOAD_CHUNK_BYTES, 5 * AVOW_UPLOAD_CHUNK_BYTES, 6 * AVOW_UPLOAD_CHUNK_BYTES, file.size]);
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/commit"))).toHaveLength(1);
    expect(fetcher.mock.calls.some(([, options]) => options.method === "DELETE")).toBe(false);
  });
  it.each([403, 409, 400, 404, 410, 412, 501, 505, 200])("never retries fatal/integrity/expiry or unconfirmed chunk HTTP %s", async status => {
    fetcher.mockImplementation(async (url: string, options: RequestInit) => options.method === "DELETE" ? json({ cancelled: true }) : url.endsWith("/uploads") ? json({ id: SESSION }) : json({ accepted: false, message: "Synthetic integrity mismatch or expired session" }, status));
    await expect(uploadAvowAssets(input(large()))).rejects.toMatchObject({ uncertain: false });
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "PUT")).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "DELETE")).toHaveLength(1);
    expect(fetcher.mock.calls.some(([url]) => url.endsWith("/commit"))).toBe(false);
  });
  it.each(["html", "network", "abort"])("never retries/cancels/falls back after an uncertain final %s response", async mode => {
    fetcher.mockImplementation(async (url: string) => {
      if (url.endsWith("/uploads")) return json({ id: SESSION });
      if (url.endsWith("/commit")) { if (mode === "html") return new Response("<!html>timeout", { status: 524 }); throw new Error(mode); }
      return json({ accepted: true });
    });
    await expect(uploadAvowAssets(input(large()))).rejects.toBeInstanceOf(AvowUploadError);
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/commit"))).toHaveLength(1);
    expect(fetcher.mock.calls.some(([url]) => url.endsWith("/assets"))).toBe(false); expect(fetcher.mock.calls.some(([, options]) => options.method === "DELETE")).toBe(false);
  });
  it("rejects an unrelated or stale success response without retry or draft adoption", async () => {
    fetcher.mockResolvedValue(json({ ...document, id: "different-document" }));
    await expect(uploadAvowAssets(input())).rejects.toMatchObject({ uncertain: true, message: expect.stringContaining("did not confirm") }); expect(fetcher).toHaveBeenCalledOnce();
  });
  it("rejects limits and invalid append before any transport", async () => {
    await expect(uploadAvowAssets({ ...input(), slot: "ccc", append: true })).rejects.toMatchObject({ uncertain: false });
    await expect(uploadAvowAssets({ ...input(), files: [] })).rejects.toMatchObject({ uncertain: false }); expect(fetcher).not.toHaveBeenCalled();
  });
});

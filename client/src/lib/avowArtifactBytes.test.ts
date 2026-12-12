import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash, webcrypto } from "node:crypto";
import { fetchAvowPdfBytes, isAvowArtifactUrl } from "./avowArtifactBytes";
import { AVOW_ARTIFACT_RANGE_BYTES } from "@shared/avowArtifactTransport";
const src = "/api/avowprint/artifacts/10000000-0000-4000-8000-000000000001";
const chunk = AVOW_ARTIFACT_RANGE_BYTES;
afterEach(() => vi.unstubAllGlobals());
function ranges(bytes: Uint8Array, modify?: (index: number, headers: Headers) => void) {
  let index = 0;
  const digest = createHash("sha256").update(bytes).digest("hex");
  return vi.fn(async (_url: string, options: RequestInit) => {
    const request = /^bytes=(\d+)-(\d+)$/.exec(new Headers(options.headers).get("Range")!)!;
    const start = Number(request[1]), end = Math.min(Number(request[2]), bytes.length - 1);
    const headers = new Headers({ "Content-Range": `bytes ${start}-${end}/${bytes.length}`, ETag: '"immutable-demo"', "X-Avow-SHA256": digest });
    modify?.(index++, headers);
    return new Response(bytes.slice(start, end + 1), { status: 206, headers });
  });
}
describe("private native artifact byte transport", () => {
  it("scopes ranges to exact same-origin native artifacts", () => {
    expect(isAvowArtifactUrl(src)).toBe(true);
    expect(isAvowArtifactUrl("https://external.example" + src)).toBe(false);
    expect(isAvowArtifactUrl("/api/avowprint/artifacts/not-a-uuid")).toBe(false);
    expect(isAvowArtifactUrl("/other.pdf")).toBe(false);
  });
  it("preserves unrelated PDF request semantics", async () => {
    const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))); vi.stubGlobal("fetch", fetcher);
    const options = { credentials: "same-origin" as const };
    expect(new Uint8Array(await fetchAvowPdfBytes("/other.pdf", options))).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetcher).toHaveBeenCalledWith("/other.pdf", options);
  });
  it.each([5, 12, 20])("reads an ordinary %i MiB native PDF in one authenticated window", async mib => {
    vi.stubGlobal("crypto", webcrypto);
    const bytes = new Uint8Array(mib * 1024 * 1024); bytes.fill(83);
    const fetcher = ranges(bytes); vi.stubGlobal("fetch", fetcher);
    expect(createHash("sha256").update(new Uint8Array(await fetchAvowPdfBytes(src))).digest("hex")).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(fetcher).toHaveBeenCalledOnce();
    expect(new Headers(fetcher.mock.calls[0][1].headers).get("Range")).toBe(`bytes=0-${chunk - 1}`);
    expect(fetcher.mock.calls[0][1]).toMatchObject({ method: "GET", credentials: "same-origin", cache: "no-store" });
  });
  it("reconstructs a greater-than-32MiB artifact byte-for-byte using only bounded authenticated GETs", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const bytes = new Uint8Array(33 * 1024 * 1024 + 91); bytes.fill(83); bytes[bytes.length - 1] = 7;
    const fetcher = ranges(bytes); vi.stubGlobal("fetch", fetcher);
    expect(createHash("sha256").update(new Uint8Array(await fetchAvowPdfBytes(src))).digest("hex")).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(fetcher).toHaveBeenCalledTimes(2);
    for (const [, options] of fetcher.mock.calls) {
      expect(options.method).toBe("GET"); expect(options.credentials).toBe("same-origin"); expect(options.cache).toBe("no-store");
      const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(new Headers(options.headers).get("Range")!)!;
      expect(Number(b) - Number(a) + 1).toBeLessThanOrEqual(chunk);
    }
  });
  it.each(["Content-Range", "ETag", "X-Avow-SHA256"])("rejects changed %s rather than returning a partial/mixed artifact", async header => {
    const fetcher = ranges(new Uint8Array(chunk + 1), (index, headers) => {
      if (index === 1) headers.set(header, header === "Content-Range" ? `bytes 0-0/${chunk + 1}` : '"changed"');
    }); vi.stubGlobal("fetch", fetcher);
    await expect(fetchAvowPdfBytes(src)).rejects.toThrow("could not be loaded completely"); expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("fails closed if access is revoked before the next range", async () => {
    const regular = ranges(new Uint8Array(chunk + 1));
    const fetcher = vi.fn().mockImplementationOnce(regular).mockResolvedValue(new Response("{}", { status: 404 })); vi.stubGlobal("fetch", fetcher);
    await expect(fetchAvowPdfBytes(src)).rejects.toThrow(); expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("bounds advertised total bytes before allocation", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 206, headers: { "Content-Range": `bytes 0-${chunk - 1}/157286401` } })));
    await expect(fetchAvowPdfBytes(src)).rejects.toThrow();
  });
  it("rejects bodies larger or shorter than the promised interval", async () => {
    for (const body of [new Uint8Array(1), new Uint8Array(3)]) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 206, headers: { "Content-Range": "bytes 0-1/2" } })));
      await expect(fetchAvowPdfBytes(src)).rejects.toThrow();
    }
  });
  it("rejects corrupted reconstructed bytes against the native full-artifact digest", async () => {
    vi.stubGlobal("crypto", webcrypto);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1]), { status: 206, headers: { "Content-Range": "bytes 0-0/1", "X-Avow-SHA256": "0".repeat(64) } })));
    await expect(fetchAvowPdfBytes(src)).rejects.toThrow();
  });
  it("rejects an oversized old-server fallback without reading its body", async () => {
    const response = new Response("x", { headers: { "Content-Length": String(chunk + 1) } });
    const read = vi.spyOn(response, "arrayBuffer"); vi.stubGlobal("fetch", vi.fn(async () => response));
    await expect(fetchAvowPdfBytes(src)).rejects.toThrow(); expect(read).not.toHaveBeenCalled();
  });
  it("allows a genuinely small old-server response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("small")));
    expect(new TextDecoder().decode(await fetchAvowPdfBytes(src))).toBe("small");
  });
  it("does not fetch after cancellation", async () => {
    const abort = new AbortController(); abort.abort(); const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    await expect(fetchAvowPdfBytes(src, { signal: abort.signal })).rejects.toThrow(); expect(fetcher).not.toHaveBeenCalled();
  });
});

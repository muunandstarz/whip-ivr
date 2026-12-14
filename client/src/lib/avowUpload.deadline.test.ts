import { File } from "node:buffer";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AVOW_UPLOAD_REQUEST_TIMEOUT_MS, uploadAvowAssets } from "./avowUpload";

const ID = "11111111-1111-4111-8111-111111111111", SESSION = "22222222-2222-4222-8222-222222222222";
const input = (large = false) => ({ id: ID, revision: 7, slot: "document" as const, files: [new File([large ? new Uint8Array(25 * 1024 * 1024) : "synthetic"], "synthetic.pdf") as unknown as globalThis.File] });
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } });
let fetcher: ReturnType<typeof vi.fn>;
function untilAborted(signal: AbortSignal) {
  return new Promise<never>((_resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}
beforeEach(() => {
  for (const name of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(name, "");
  vi.stubGlobal("crypto", webcrypto); fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher); vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("Avow upload request deadlines", () => {
  it("aborts the actual deferred multipart fetch at 120 seconds without retry", async () => {
    fetcher.mockImplementation((_url: string, options: RequestInit) => untilAborted(options.signal!));
    const result = uploadAvowAssets(input()).catch(error => error);
    await vi.advanceTimersByTimeAsync(AVOW_UPLOAD_REQUEST_TIMEOUT_MS - 1);
    const signal = fetcher.mock.calls[0][1].signal as AbortSignal;
    expect(signal.aborted).toBe(false); expect(fetcher).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toMatchObject({ uncertain: true, message: expect.stringContaining("refresh the document") });
    expect(signal.aborted).toBe(true); expect(signal.reason.name).toBe("TimeoutError"); expect(fetcher).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the deadline through stalled response JSON consumption", async () => {
    fetcher.mockImplementation(async (_url: string, options: RequestInit) => ({ ok: true, status: 200, json: () => untilAborted(options.signal!) }));
    const result = uploadAvowAssets(input()).catch(error => error);
    await vi.advanceTimersByTimeAsync(AVOW_UPLOAD_REQUEST_TIMEOUT_MS);
    expect(await result).toMatchObject({ uncertain: true, message: expect.stringContaining("could not be confirmed") });
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true); expect(fetcher).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
  });

  it("forwards parent abort to the actual fetch and removes the listener/timer", async () => {
    const controller = new AbortController(), add = vi.spyOn(controller.signal, "addEventListener"), remove = vi.spyOn(controller.signal, "removeEventListener");
    fetcher.mockImplementation((_url: string, options: RequestInit) => untilAborted(options.signal!));
    const result = uploadAvowAssets({ ...input(), signal: controller.signal }).catch(error => error);
    controller.abort(new DOMException("Synthetic parent cancellation", "AbortError"));
    expect(await result).toMatchObject({ uncertain: true });
    expect(fetcher.mock.calls[0][1].signal.reason).toBe(controller.signal.reason);
    expect(remove).toHaveBeenCalledWith("abort", add.mock.calls[0][1]); expect(vi.getTimerCount()).toBe(0); expect(fetcher).toHaveBeenCalledOnce();
  });

  it("cleans a successful request's parent listener and timer", async () => {
    const controller = new AbortController(), remove = vi.spyOn(controller.signal, "removeEventListener");
    fetcher.mockResolvedValue(json({ id: ID, revision: 8, draft: {}, assets: [] }));
    await uploadAvowAssets({ ...input(), signal: controller.signal });
    expect(remove).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
    controller.abort(); expect(fetcher.mock.calls[0][1].signal.aborted).toBe(false);
  });

  it("never sends even one transport request for an already-aborted parent", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(uploadAvowAssets({ ...input(), signal: controller.signal })).rejects.toMatchObject({ uncertain: true });
    expect(fetcher).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds session creation to one request and explicitly reports no document submission", async () => {
    fetcher.mockImplementation((_url: string, options: RequestInit) => untilAborted(options.signal!));
    const result = uploadAvowAssets(input(true)).catch(error => error);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(AVOW_UPLOAD_REQUEST_TIMEOUT_MS);
    expect(await result).toMatchObject({ uncertain: false, message: expect.stringContaining("No document was submitted") });
    expect(fetcher.mock.calls[0][0]).toBe(`/api/avowprint/documents/${ID}/uploads`); expect(fetcher).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds the single final commit and never cancels, falls back or starts another session", async () => {
    fetcher.mockImplementation(async (url: string, options: RequestInit) => url.endsWith("/uploads") ? json({ id: SESSION }) : url.endsWith("/commit") ? untilAborted(options.signal!) : json({ accepted: true }));
    const result = uploadAvowAssets(input(true)).catch(error => error);
    await vi.waitFor(() => expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/commit"))).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(AVOW_UPLOAD_REQUEST_TIMEOUT_MS);
    expect(await result).toMatchObject({ uncertain: true, message: expect.stringContaining("refresh the document") });
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/commit"))).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/uploads"))).toHaveLength(1);
    expect(fetcher.mock.calls.some(([url, options]) => url.endsWith("/assets") || options.method === "DELETE")).toBe(false); expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds all three actual chunk attempts together to 120 seconds and counts no accepted bytes", async () => {
    let started = 0;
    const progress: { uploadedBytes: number; phase: string }[] = [];
    fetcher.mockImplementation(async (url: string, options: RequestInit) => {
      if (url.endsWith("/uploads")) return json({ id: SESSION });
      if (options.method === "DELETE") return json({ cancelled: true });
      if (!started) started = Date.now();
      return untilAborted(options.signal!);
    });
    const result = uploadAvowAssets({ ...input(true), onProgress: state => progress.push(state) }).catch(error => error);
    await vi.waitFor(() => expect(fetcher.mock.calls.filter(([, options]) => options.method === "PUT")).toHaveLength(1));
    await vi.runAllTimersAsync();
    expect(await result).toMatchObject({ uncertain: false, message: expect.stringContaining("after 3 attempts. No document was submitted") });
    const puts = fetcher.mock.calls.filter(([, options]) => options.method === "PUT");
    expect(puts).toHaveLength(3); expect(puts.every(([url, options]) => url === puts[0][0] && options.body === puts[0][1].body && options.headers === puts[0][1].headers && options.signal.aborted)).toBe(true);
    expect(Date.now() - started).toBe(AVOW_UPLOAD_REQUEST_TIMEOUT_MS);
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "DELETE")).toHaveLength(1);
    expect(fetcher.mock.calls.some(([url]) => url.endsWith("/commit"))).toBe(false);
    expect(progress.every(state => state.uploadedBytes === 0 && state.phase !== "processing")).toBe(true);
  });

  it("does not retry an aborted chunk and still cleans only unused staging", async () => {
    const controller = new AbortController();
    fetcher.mockImplementation(async (url: string, options: RequestInit) => url.endsWith("/uploads") ? json({ id: SESSION }) : options.method === "DELETE" ? json({ cancelled: true }) : untilAborted(options.signal!));
    const result = uploadAvowAssets({ ...input(true), signal: controller.signal }).catch(error => error);
    await vi.waitFor(() => expect(fetcher.mock.calls.filter(([, options]) => options.method === "PUT")).toHaveLength(1));
    controller.abort(); expect(await result).toMatchObject({ uncertain: false });
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "PUT")).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "DELETE")).toHaveLength(1); expect(fetcher.mock.calls.some(([url]) => url.endsWith("/commit"))).toBe(false); expect(vi.getTimerCount()).toBe(0);
  });

  it.each([403, 409, 400, 404])("does not reinterpret known fatal HTTP %s with a stalled body as a retryable chunk timeout", async status => {
    fetcher.mockImplementation(async (url: string, options: RequestInit) => url.endsWith("/uploads") ? json({ id: SESSION }) : options.method === "DELETE" ? json({ cancelled: true }) : { ok: false, status, json: () => untilAborted(options.signal!) });
    const result = uploadAvowAssets(input(true)).catch(error => error);
    await vi.waitFor(() => expect(fetcher.mock.calls.filter(([, options]) => options.method === "PUT")).toHaveLength(1));
    await vi.runAllTimersAsync();
    expect(await result).toMatchObject({ uncertain: false, status });
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "PUT")).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "DELETE")).toHaveLength(1);
    expect(fetcher.mock.calls.some(([url]) => url.endsWith("/commit"))).toBe(false); expect(vi.getTimerCount()).toBe(0);
  });
});

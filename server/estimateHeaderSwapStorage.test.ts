import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("./_core/env", () => ({ ENV: { forgeApiUrl: "https://storage-api.example.invalid", forgeApiKey: "synthetic-offline-only" } }));
import { storageGetSignedUrl } from "./storage";
afterEach(() => vi.unstubAllGlobals());
describe("Header-swap private storage download expiry", () => {
  it("requests a 300-second capability only for the supplied private key", async () => {
    const fetch = vi.fn(async (_url: string | URL, _init?: RequestInit) => new Response(JSON.stringify({ url: "https://downloads.example.invalid/test" }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    expect(await storageGetSignedUrl("private/docgen-header-swap/41/run/estimate.pdf", 300)).toBe("https://downloads.example.invalid/test");
    const url = new URL(String(fetch.mock.calls[0][0])); expect(url.searchParams.get("path")).toBe("private/docgen-header-swap/41/run/estimate.pdf"); expect(url.searchParams.get("expires")).toBe("300");
  });
  it("leaves existing callers' default expiry unchanged", async () => {
    const fetch = vi.fn(async (_url: string | URL, _init?: RequestInit) => new Response(JSON.stringify({ url: "https://downloads.example.invalid/legacy" }), { status: 200 })); vi.stubGlobal("fetch", fetch);
    await storageGetSignedUrl("legacy/file.pdf"); expect(new URL(String(fetch.mock.calls[0][0])).searchParams.has("expires")).toBe(false);
  });
  it.each([0, -1, 3601, 1.5, NaN])("rejects invalid expiry %s without contacting storage", async expires => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch); await expect(storageGetSignedUrl("private/test.pdf", expires)).rejects.toThrow(/expiry/); expect(fetch).not.toHaveBeenCalled();
  });
});

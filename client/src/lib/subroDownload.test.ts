// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadSubroBytes } from "./subroDownload";

const objectUrl = "blob:https://example.com/subro-packet";
const maxBytes = 50 * 1024 * 1024;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(URL, "createObjectURL").mockReturnValue(objectUrl);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  // Exercise the real receipt helper, but do not navigate or perform network I/O.
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("subrogation packet byte downloads", () => {
  it.each([
    ["application/pdf", "Reviewed demand.pdf"],
    ["application/zip", "Demand packet.zip"],
  ] as const)("hands an identical-byte %s Blob to the attached native download anchor", async (mime, filename) => {
    const backing = new Uint8Array([99, 0, 255, 128, 13, 10, 77]);
    const bytes = backing.subarray(1, 6);
    const base64 = vi.spyOn(globalThis, "btoa");
    const network = vi.spyOn(globalThis, "fetch");
    const click = vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(function(this: HTMLAnchorElement) {
      expect(this.isConnected).toBe(true);
      expect(this.parentNode).toBe(document.body);
      expect(this.hidden).toBe(true);
      expect(this.href).toBe(objectUrl);
      expect(this.download).toBe(filename);
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    });

    downloadSubroBytes(bytes, mime, filename);

    expect(URL.createObjectURL).toHaveBeenCalledOnce();
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe(mime);
    expect(blob.size).toBe(bytes.byteLength);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
    expect(click).toHaveBeenCalledOnce();
    expect(document.querySelector("a")).toBeNull();
    expect(base64).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(59_999);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(objectUrl);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
  });

  it("preserves binary content larger than a 2 MiB data URI", async () => {
    const bytes = new Uint8Array(2 * 1024 * 1024 + 17);
    bytes.fill(255);
    bytes[0] = 0;
    bytes[bytes.length - 1] = 128;
    downloadSubroBytes(bytes, "application/zip", "large.zip");
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    expect(blob.size).toBe(bytes.byteLength);
    expect(Buffer.from(await blob.arrayBuffer()).equals(Buffer.from(bytes))).toBe(true);
  });

  it("revokes immediately, removes the anchor, and rethrows the same click error", () => {
    const error = new Error("Download blocked");
    vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(function(this: HTMLAnchorElement) {
      expect(this.isConnected).toBe(true);
      throw error;
    });
    expect(() => downloadSubroBytes(new Uint8Array([1]), "application/pdf", "packet.pdf")).toThrow(error);
    expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(objectUrl);
    expect(document.querySelector("a")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("allows exactly 50 MiB", () => {
    downloadSubroBytes(new Uint8Array(maxBytes), "application/zip", "limit.zip");
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    expect(blob.size).toBe(maxBytes);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
  });

  it.each([
    ["empty", () => new Uint8Array(), /empty/i],
    ["over 50 MiB", () => new Uint8Array(maxBytes + 1), /50 MiB/i],
  ] as const)("rejects %s bytes before allocating an object URL", (_label, makeBytes, message) => {
    expect(() => downloadSubroBytes(makeBytes(), "application/pdf", "packet.pdf")).toThrow(message);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects unsupported MIME types before allocating an object URL", () => {
    // Exercise untyped callers as well as the public TypeScript MIME union.
    expect(() => downloadSubroBytes(new Uint8Array([1]), "text/html" as "application/pdf", "packet.pdf")).toThrow(/unsupported/i);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not create a cleanup timer when object URL allocation fails", () => {
    const error = new Error("Cannot allocate URL");
    vi.mocked(URL.createObjectURL).mockImplementation(() => { throw error; });
    expect(() => downloadSubroBytes(new Uint8Array([1]), "application/pdf", "packet.pdf")).toThrow(error);
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { getAvowSignatureMinimumPercent, getAvowSignatureSizeIssue } from "@shared/avowprintFieldSize";
import { enlargeField, moveField, newSignatureSize, resizeField, type FieldCorner } from "./avowFieldGeometry";

const start = { x: 12.3456789, y: 23.4567891, width: 27.8912345, height: 9.8765432 };
const corners: FieldCorner[] = ["nw", "ne", "sw", "se"];
describe("percent field geometry", () => {
  it("preserves exact persisted decimals for no-op moves and all corner resizes", () => {
    expect(moveField(start, 0, 0)).toEqual(start);
    for (const corner of corners) expect(resizeField(start, corner, 0, 0)).toEqual(start);
  });
  it.each(corners)("keeps fractional %s resizing anchored, normalized and never below 1%", corner => {
    for (const dx of [-1000, -25.37, -0.01, 0, 0.01, 25.37, 1000]) {
      for (const dy of [-1000, -25.37, -0.01, 0, 0.01, 25.37, 1000]) {
        const result = resizeField(start, corner, dx, dy);
        expect(result.x).toBeGreaterThanOrEqual(0); expect(result.y).toBeGreaterThanOrEqual(0);
        expect(result.width).toBeGreaterThanOrEqual(1); expect(result.height).toBeGreaterThanOrEqual(1);
        expect(result.x + result.width).toBeLessThanOrEqual(100 + 1e-10); expect(result.y + result.height).toBeLessThanOrEqual(100 + 1e-10);
        if (corner.endsWith("w")) expect(result.x + result.width).toBeCloseTo(start.x + start.width, 10);
        else expect(result.x).toBe(start.x);
        if (corner.startsWith("n")) expect(result.y + result.height).toBeCloseTo(start.y + start.height, 10);
        else expect(result.y).toBe(start.y);
      }
    }
  });
  it("moves the full rectangle without changing its saved dimensions", () => {
    expect(moveField(start, -1000, -1000)).toEqual({ ...start, x: 0, y: 0 });
    expect(moveField(start, 1000, 1000)).toEqual({ ...start, x: 100 - start.width, y: 100 - start.height });
  });
});


describe("physical signature resize limits and explicit repair", () => {
  const minimum = { width: 25, height: 1.9375 };
  const valid = { x: 30, y: 40, width: 30, height: 8 };
  it.each(corners)("clamps %s resizing to a physical minimum with a valid opposite corner", corner => {
    const dx = corner.endsWith("w") ? 1000 : -1000;
    const dy = corner.startsWith("n") ? 1000 : -1000;
    const result = resizeField(valid, corner, dx, dy, minimum);
    expect(result.width).toBe(minimum.width); expect(result.height).toBe(minimum.height);
    if (corner.endsWith("w")) expect(result.x + result.width).toBe(valid.x + valid.width);
    else expect(result.x).toBe(valid.x);
    if (corner.startsWith("n")) expect(result.y + result.height).toBe(valid.y + valid.height);
    else expect(result.y).toBe(valid.y);
  });
  it("does not silently enlarge invalid untouched axes or move an impossible opposite corner", () => {
    const tiny = { x: 95, y: 99, width: 4, height: 1 };
    expect(resizeField(tiny, "se", 100, 100, minimum)).toEqual(tiny);
    expect(resizeField(tiny, "nw", 0, 0, minimum)).toEqual(tiny);
    const horizontal = resizeField({ x: 20, y: 20, width: 30, height: 1 }, "se", 2, 0, minimum);
    expect(horizontal.height).toBe(1); expect(horizontal.width).toBe(32);
  });
});


describe("explicit signature enlargement geometry", () => {
  const minimum = { width: 25, height: 2 };
  it("preserves left edge and baseline in clear space", () => {
    const original = { x: 20, y: 40, width: 10, height: 1 };
    expect(enlargeField(original, minimum)).toEqual({ x: 20, y: 39, width: 25, height: 2 });
    expect(original).toEqual({ x: 20, y: 40, width: 10, height: 1 });
  });
  it("shifts left only as necessary at the right edge and stays in bounds at the top", () => {
    expect(enlargeField({ x: 90, y: 40, width: 10, height: 1 }, minimum)).toEqual({ x: 75, y: 39, width: 25, height: 2 });
    expect(enlargeField({ x: 20, y: 0, width: 10, height: 1 }, minimum)).toEqual({ x: 20, y: 0, width: 25, height: 2 });
  });
  it("refuses a too-small page or expansion crossing occupied fields/text", () => {
    expect(enlargeField({ x: 0, y: 0, width: 10, height: 1 }, { width: 101, height: 2 })).toBeNull();
    expect(enlargeField({ x: 20, y: 40, width: 10, height: 1 }, minimum, [{ x: 31, y: 39, width: 10, height: 3 }])).toBeNull();
  });
});

describe("compact new signature point geometry", () => {
  const pages = [{ width: 612, height: 792 }, { width: 595.28, height: 841.89 }, { width: 300, height: 400 }, { width: 275.125, height: 405.875 }];
  it.each(pages)("starts at 120 × 24 PDF points on a $width × $height crop, not a fixed percentage", page => {
    const size = newSignatureSize(page)!;
    expect(size.width * page.width / 100).toBeCloseTo(120, 8);
    expect(size.height * page.height / 100).toBeCloseTo(24, 8);
    expect(size.width).not.toBe(28); expect(size.height).not.toBe(7);
    expect(getAvowSignatureSizeIssue({ ...size, type: "signature" }, page)).toBeNull();
  });
  it.each([{ width: 80, height: 20 }, { width: 60, height: 12 }])("fits a small valid $width × $height crop without exceeding it", page => {
    const size = newSignatureSize(page)!;
    expect(size).toEqual({ width: 100, height: 100 });
    expect(getAvowSignatureSizeIssue({ ...size, type: "signature" }, page)).toBeNull();
  });
  it.each([{ width: 59.99, height: 100 }, { width: 100, height: 11.99 }, { width: NaN, height: 200 }, { width: 0, height: 0 }])("refuses an impossible or unknown $width × $height crop", page => {
    expect(newSignatureSize(page)).toBeNull();
  });
  it.each(pages)("allows every corner to reach 60 × 12 points on a $width × $height crop without requiring an oversized box", page => {
    const size = newSignatureSize(page)!;
    const minimum = getAvowSignatureMinimumPercent(page)!;
    const field = { x: 20, y: 20, ...size };
    for (const corner of corners) {
      const resized = resizeField(field, corner, corner.endsWith("w") ? 1000 : -1000, corner.startsWith("n") ? 1000 : -1000, minimum);
      expect(resized.width * page.width / 100).toBeCloseTo(60, 6);
      expect(resized.height * page.height / 100).toBeCloseTo(12, 6);
      expect(getAvowSignatureSizeIssue({ ...resized, type: "signature" }, page)).toBeNull();
      expect(resized.x + resized.width).toBeLessThanOrEqual(100);
      expect(resized.y + resized.height).toBeLessThanOrEqual(100);
    }
  });
});

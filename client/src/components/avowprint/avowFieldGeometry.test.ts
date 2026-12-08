import { describe, expect, it } from "vitest";
import { moveField, resizeField, type FieldCorner } from "./avowFieldGeometry";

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

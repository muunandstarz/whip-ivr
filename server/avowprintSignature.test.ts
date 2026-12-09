import { describe, expect, it } from "vitest";
import {
  AVOW_DRAWN_SIGNATURE_PREFIX as PREFIX,
  AVOW_DRAWN_MAX_LENGTH,
  AVOW_DRAWN_MAX_PATHS,
  AVOW_DRAWN_MAX_POINTS,
  encodeAvowDrawnSignature,
  isAvowDrawnSignature,
  parseAvowDrawnSignature,
  type AvowSignaturePaths,
} from "../shared/avowprintSignature";
const strokes: AvowSignaturePaths = [
  [
    [0.1, 0.6],
    [0.2, 0.2],
    [0.3, 0.7],
    [0.4, 0.3],
    [0.7, 0.5],
  ],
];
describe("bounded AvowPrint vector signature boundary", () => {
  it("roundtrips canonical finite normalized meaningful strokes without changing caller paths", () => {
    const before = JSON.stringify(strokes);
    const encoded = encodeAvowDrawnSignature(strokes);
    expect(encoded.length).toBeLessThanOrEqual(AVOW_DRAWN_MAX_LENGTH);
    expect(parseAvowDrawnSignature(encoded)).toEqual({
      paths: strokes,
      points: 5,
      bounds: { minX: 0.1, minY: 0.2, maxX: 0.7, maxY: 0.7 },
    });
    expect(JSON.stringify(strokes)).toBe(before);
  });
  it.each([
    "avow-draw:v2:[]",
    "AVOW-DRAW:v1:[]",
    " avow-draw:v1:[] ",
    "avow-draw:",
  ])(
    "reserves malformed/unknown versions instead of falling back to text: %s",
    value => {
      expect(isAvowDrawnSignature(value)).toBe(true);
      expect(() => parseAvowDrawnSignature(value)).toThrow();
    }
  );
  it.each([
    "",
    "Ada Lovelace",
    "data:image/png;base64,YWJj",
    "data:image/svg+xml,<svg/>",
    "<svg onload=alert(1) />",
    "https://example.test/signature",
    "javascript:alert(1)",
    PREFIX + '{"paths":[],"__proto__":{"x":1}}',
    PREFIX + "[[[0,0],[1,1],[0,1],[1,0]]];alert(1)",
    PREFIX + '[[[0,0],[1,1],[0,1],[1,0]],{"url":"https://example.test"}]',
    PREFIX + "[[[0,0],[NaN,1],[0,1],[1,0]]]",
    PREFIX + "[[[0,0],[1e300,1],[0,1],[1,0]]]",
    PREFIX + "[[[0,0],[null,1],[0,1],[1,0]]]",
    PREFIX + '[[[0,0],["0.2",1],[0,1],[1,0]]]',
    PREFIX + "[[[0,0],[-0.1,1],[0,1],[1,0]]]",
    PREFIX + "[[[0,0],[1.001,1],[0,1],[1,0]]]",
    PREFIX + "[[[0,0],[0.1234,1],[0,1],[1,0]]]",
    PREFIX + "[[[0,0],[1,1],[0,1],[1,0,0]]]",
    PREFIX + "[[[0,0],[1,1],[0,1],[1,0]]] ",
    PREFIX + "[[[0.0,0],[1,1],[0,1],[1,0]]]",
    PREFIX + "[]",
    PREFIX + "[[[0,0]]]",
    PREFIX + "[[[0,0],[1,1]]]",
    PREFIX + "[[[0,0],[0,0],[0,0],[0,0]]]",
    PREFIX + "[[[0,0],[0.001,0.001],[0.002,0.002],[0.003,0.003]]]",
    PREFIX + "[".repeat(10001),
  ])("rejects invalid data before any renderer or writes: %s", value =>
    expect(() => parseAvowDrawnSignature(value)).toThrow()
  );
  it("bounds path/point counts and rejects non-finite encoder input", () => {
    const tooManyPoints = Array.from(
      { length: AVOW_DRAWN_MAX_POINTS + 1 },
      (_, i) => [i / 1000, i % 2] as [number, number]
    );
    expect(() => encodeAvowDrawnSignature([tooManyPoints])).toThrow();
    expect(() =>
      encodeAvowDrawnSignature(
        Array.from({ length: AVOW_DRAWN_MAX_PATHS + 1 }, () => strokes[0])
      )
    ).toThrow();
    for (const x of [NaN, Infinity, -Infinity, -0, -1, 2])
      expect(() =>
        encodeAvowDrawnSignature([[[x, 0.2], ...strokes[0]]])
      ).toThrow();
  });
  it("does not classify typed names or arbitrary images as vector signatures", () => {
    for (const value of [
      "Ada Lovelace",
      "data:image/png;base64,abc",
      "<svg/>",
      false,
      undefined,
    ])
      expect(isAvowDrawnSignature(value)).toBe(false);
  });
});

import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractPdfHorizontalLines, type PdfHorizontalLine } from "./avowPdfLines";

type Operator = [number, unknown];
const viewport = { width: 612, height: 792, rotation: 0, transform: [1, 0, 0, -1, 0, 792] };
const list = (ops: Operator[]) => ({ fnArray: ops.map(op => op[0]), argsArray: ops.map(op => op[1]) });
const path = (commands: number[], paint = 20, minMax: unknown = [0, 0, 504, 0]): Operator => [91, [paint, [new Float32Array(commands)], minMax]];
const rule = (x = 54, y = 300, right = 558): Operator => path([0, x, y, 1, right, y]);
const rect = (x: number, y: number, width: number, height: number, paint = 22): Operator => path([0, x, y, 1, x+width, y, 1, x+width, y+height, 1, x, y+height, 3], paint);
const extract = (ops: Operator[], view = viewport) => extractPdfHorizontalLines(list(ops), view);
const expectLine = (line: PdfHorizontalLine, left: number, right: number, y: number, thickness: number) => {
  expect(line.left).toBeCloseTo(left, 6); expect(line.right).toBeCloseTo(right, 6);
  expect(line.y).toBeCloseTo(y, 6); expect(line.thickness).toBeCloseTo(thickness, 6);
};

// Exact six constructPath tuples and surrounding graphics state from the actual
// Practice-Affirmation.pdf operator list; Float32Array is the live PDF.js format.
const practicePaths: Operator[] = [
  [10, null], [12, [1, 0, 0, -1, 54, 741.6]], [2, [0.7]],
  path([0, 0, 0, 1, 504, 0, 1, 504, 30.255859375, 1, 0, 30.255859375, 3], 24, [0, 0, 504, 30.255859375]), [11, null],
  ...[
    [54, 464.54532, 504, 0.7], [54, 390.97745, 504, 0.7],
    [54, 325.40958, 234, 0.7], [324, 325.40958, 234, 0.7], [54, 42.840027, 504, 0.6],
  ].flatMap(([x, y, length, width]): Operator[] => [
    [10, null], [12, [1, 0, 0, -1, x, y]], [2, [width]],
    path([0, 0, 0, 1, length, 0], 20, [0, 0, length, 0]), [11, null],
  ]),
];
const expectPractice = (lines: PdfHorizontalLine[]) => {
  expect(lines).toHaveLength(5);
  expectLine(lines[0], 54, 558, 327.45468, 0.7); // Printed name
  expectLine(lines[1], 54, 558, 401.02255, 0.7); // Signature
  expectLine(lines[2], 54, 288, 466.59042, 0.7); // Date
  expectLine(lines[3], 324, 558, 466.59042, 0.7); // Initials (optional)
  expectLine(lines[4], 54, 558, 749.159973, 0.6); // Footer, not a signing blank
};

describe("PDF.js 5.4 native horizontal-rule extraction", () => {
  it("extracts four actual signing rules and the footer, not the decorative header rectangle", () => {
    const result = extract(practicePaths);
    expect(result.limited).toBe(false); expect(result.unsupported).toBe(false); expectPractice(result.lines);
  });

  const realFixture = "/home/ubuntu/avow-favicon-work/practice-v3-native.json";
  it.runIf(existsSync(realFixture))("extracts the complete existing real document operator list without rewriting the fixture", () => {
    const pages = JSON.parse(readFileSync(realFixture, "utf8"));
    expect(pages).toHaveLength(1);
    const result = extractPdfHorizontalLines(pages[0].operators, pages[0].viewport);
    expect(result.limited).toBe(false); expect(result.unsupported).toBe(false); expectPractice(result.lines);
  });

  it("accepts JSON-normalized native arrays as well as live Float32Array paths", () => {
    const normalized = JSON.parse(JSON.stringify(list(practicePaths), (_key, value) => ArrayBuffer.isView(value) ? Array.from(value as Float32Array) : value));
    expectPractice(extractPdfHorizontalLines(normalized, viewport).lines);
  });
  it("does not use misleading minMax bounds as evidence of a line", () => {
    const result = extract([path([0, 10, 30, 1, 200, 60], 20, [54, 300, 558, 300]), rect(54, 300, 504, 30, 24)]);
    expect(result).toEqual({ lines: [], limited: false, unsupported: false });
  });
  it("uses exact path coordinates even with missing or deliberately false minMax", () => {
    const result = extract([path([0, 20, 300, 1, 220, 300], 20, null), path([0, 30, 400, 1, 130, 400], 20, [0, 0, 0, 0])]);
    expectLine(result.lines[0], 20, 220, 492, 1); expectLine(result.lines[1], 30, 130, 392, 1);
  });
  it("deduplicates only exact lines, retaining nearby and different-thickness rules", () => {
    const result = extract([rule(), rule(), rule(54, 301), [2, [0.7]], rule()]);
    expect(result.lines).toHaveLength(3); expect(result.lines[2].thickness).toBe(0.7);
  });
  it("supports multiple standalone subpaths and reversed endpoints", () => {
    const result = extract([path([0, 200, 300, 1, 20, 300, 0, 20, 350, 1, 100, 350])]);
    expectLine(result.lines[0], 20, 200, 492, 1); expectLine(result.lines[1], 20, 100, 442, 1);
  });
  it("ignores diagonal, vertical, curved, tiny, thick, and connected decorative subpaths", () => {
    const result = extract([
      path([0, 20, 300, 1, 100, 301]), path([0, 20, 300, 1, 20, 400]),
      path([0, 20, 300, 2, 40, 300, 80, 300, 100, 300]),
      rule(20, 300, 24), path([0, 20, 300, 1, 100, 300, 1, 100, 400]), [2, [5]], rule(),
    ]);
    expect(result).toEqual({ lines: [], limited: false, unsupported: false });
  });
  it.each([20, 21, 24, 25, 26, 27])("accepts an actual standalone horizontal stroke for paint operation %i", paint => {
    expect(extract([path([0, 20, 300, 1, 100, 300], paint)]).lines).toHaveLength(1);
  });
  it.each([22, 23, 28])("never invents a stroked line for fill/no-paint operation %i", paint => {
    expect(extract([path([0, 20, 300, 1, 100, 300], paint)]).lines).toEqual([]);
  });
  it.each([22, 23])("extracts only thin filled rectangles for fill operation %i", paint => {
    const result = extract([rect(20, 300, 200, 0.75, paint), rect(20, 400, 200, 20, paint), rect(20, 450, 2, 0.5, paint)]);
    expect(result.lines).toHaveLength(1); expectLine(result.lines[0], 20, 220, 491.625, 0.75);
  });
  it("supports implicit closure for filled rectangular rules, not arbitrary polygon bounds", () => {
    const result = extract([
      path([0, 20, 300, 1, 220, 300, 1, 220, 301, 1, 20, 301], 22),
      path([0, 20, 400, 1, 220, 400, 1, 220, 401, 1, 40, 401], 22),
    ]);
    expect(result.lines).toHaveLength(1); expectLine(result.lines[0], 20, 220, 491.5, 1);
  });
  it("rejects stroked rectangles/table borders rather than projecting their minMax", () => {
    expect(extract([rect(20, 300, 200, 40, 20), rect(20, 350, 200, 1, 20), rect(20, 400, 200, 40, 24)]).lines).toEqual([]);
  });

  it("composes crop viewport translation, CTM scaling, and save/restore without mutating inputs", () => {
    const crop = { width: 300, height: 400, rotation: 0, transform: [1, 0, 0, -1, -50, 700] };
    const ops: Operator[] = [[2, [0.5]], [10, null], [12, [2, 0, 0, 3, 80, 100]], rule(0, 100, 100), [11, null], rule(60, 400, 200)];
    const before = JSON.stringify(list(ops)); const result = extract(ops, crop);
    expectLine(result.lines[0], 30, 230, 300, 1.5); expectLine(result.lines[1], 10, 150, 300, 0.5);
    expect(JSON.stringify(list(ops))).toBe(before); expect(crop.transform).toEqual([1, 0, 0, -1, -50, 700]);
  });
  it("supports flipped axis-aligned CTMs and clips to the actual viewport", () => {
    const result = extract([[12, [-1, 0, 0, 1, 700, 0]], rule(0, 300, 1000)]);
    expectLine(result.lines[0], 0, 612, 492, 1);
    expect(extract([rule(700, 300, 900), rule(20, -100, 200)]).lines).toEqual([]);
  });
  it("normalizes hairline width to one scale-1 point and preserves physical nonzero widths", () => {
    const result = extract([[12, [2, 0, 0, 3, 0, 0]], [2, [0]], rule(20, 100, 100), [2, [0.25]], rule(20, 150, 100)]);
    expect(result.lines.map(line => line.thickness)).toEqual([1, 0.75]);
  });
  it.each([1, 2])("includes actual endpoint extension for round/square line cap %i", cap => {
    const result = extract([[2, [2]], [3, [cap]], rule(20, 300, 200)]);
    expectLine(result.lines[0], 19, 201, 492, 2);
  });
  it.each([
    [0, 1, -1, 0, 0, 0], [1, 0, 0.1, 1, 0, 0], [0, 0, 0, 1, 0, 0], [NaN, 0, 0, 1, 0, 0],
  ].map(transform => ({ transform })))("truthfully omits unsupported rotated/sheared/singular/malformed CTM $transform and restores valid state", ({ transform }) => {
    const result = extract([[10, null], [12, transform], rule(), [11, null], rule()]);
    expect(result.unsupported).toBe(true); expect(result.lines).toHaveLength(1);
  });
  it("rejects rotated viewports instead of mixing coordinate systems", () => {
    expect(extract([rule()], { ...viewport, rotation: 90 })).toEqual({ lines: [], limited: false, unsupported: true });
  });

  it.each([29, 30])("applies actual rectangular clipping paths and restores them (clip %i)", clip => {
    const result = extract([[10, null], [clip, null], rect(100, 250, 100, 100, 28), rule(), [11, null], rule()]);
    expect(result.unsupported).toBe(false); expectLine(result.lines[0], 100, 200, 492, 1); expectLine(result.lines[1], 54, 558, 492, 1);
  });
  it("does not emit a clipping rectangle or no-paint path as a rule", () => {
    expect(extract([[29, null], rect(54, 300, 504, 1, 28)]).lines).toEqual([]);
  });
  it("suppresses geometry behind unknown nonrectangular clips until restore", () => {
    const result = extract([[10, null], [29, null], path([0, 0, 0, 1, 100, 0, 1, 50, 100, 3], 28), rule(), [11, null], rule()]);
    expect(result.unsupported).toBe(true); expect(result.lines).toHaveLength(1);
  });
  it("paints a clip-and-stroke path under the old clip before activating its unsupported clip", () => {
    const result = extract([[10, null], [29, null], rule(), rule(54, 350), [11, null]]);
    expect(result.unsupported).toBe(true); expect(result.lines).toHaveLength(1);
  });
  it("never applies later line geometry as a substitute for a malformed pending clipping path", () => {
    const result = extract([[10, null], [29, null], path([0, 20, 300, 1, 200, 300], 99), rule(), [11, null], rule()]);
    expect(result.unsupported).toBe(true); expect(result.lines).toHaveLength(1);
  });
  it("clips visible stroke thickness at a viewport boundary", () => {
    const result = extract([[2, [2]], rule(20, 792, 200)]);
    expectLine(result.lines[0], 20, 200, 0.5, 1);
  });
  it("composes nested Form matrices and bbox clips with ordinary graphics save/restore", () => {
    const result = extract([
      [74, [[2, 0, 0, 1, 30, 100], [0, 0, 100, 400]]],
      [74, [[1, 0, 0, 1, 10, 50], [0, 0, 60, 200]]], rule(0, 100, 100),
      [75, null], rule(0, 200, 100), [75, null], rule(),
    ]);
    expect(result.unsupported).toBe(false); expect(result.lines).toHaveLength(3);
    expectLine(result.lines[0], 50, 170, 542, 1); expectLine(result.lines[1], 30, 230, 492, 1); expectLine(result.lines[2], 54, 558, 492, 1);
  });
  it("does not turn a form bbox into ruled-line evidence", () => {
    expect(extract([[74, [null, [20, 300, 200, 301]]], [75, null]]).lines).toEqual([]);
  });

  it("respects stroke/fill transparency and alpha independently across save/restore", () => {
    const result = extract([
      [10, null], [92, null], rule(), rect(20, 350, 200, 1), [93, null], rect(20, 400, 200, 1), [11, null],
      [9, [[['CA', 0], ['ca', 0]]]], rule(), rect(20, 450, 200, 1),
      [9, [[['CA', 1], ['ca', 1]]]], rule(),
    ]);
    expect(result.unsupported).toBe(false); expect(result.lines).toHaveLength(2);
  });
  it("allows known solid colors to restore transparent paint", () => {
    const result = extract([[92, null], rule(), [58, ['#000000']], rule(), [93, null], rect(20, 400, 200, 1), [59, ['#000000']], rect(20, 450, 200, 1)]);
    expect(result.lines).toHaveLength(2);
  });
  it("omits dashed strokes but not solid fills and resets explicit empty dash arrays", () => {
    const result = extract([[6, [[3, 2], 0]], rule(), rect(20, 350, 200, 1), [6, [[], 0]], rule()]);
    expect(result.unsupported).toBe(true); expect(result.lines).toHaveLength(2);
  });
  it("honors GState line width, cap, and empty dash resets", () => {
    const result = extract([[9, [[['LW', 0.7], ['LC', 0], ['D', [[], 0]], ['BM', 'source-over'], ['SMask', false]]]], rule()]);
    expect(result.unsupported).toBe(false); expect(result.lines[0].thickness).toBe(0.7);
  });
  it.each([
    [53, ['pattern']], [55, ['pattern']], [9, [[['SMask', true]]]], [9, [[['BM', 'multiply']]]], [9, [[['TR', []]]]],
  ] as Operator[])("reports unsupported pattern/mask/blending state %j without guessing rule visibility", (fn, args) => {
    const result = extract([[10, null], [fn, args], rule(), [11, null], rule()]);
    expect(result.unsupported).toBe(true);
    if (fn !== 55) expect(result.lines).toHaveLength(1); // fill-only pattern does not suppress an independent solid stroke
  });
  it("does not infer optional-content visibility from missing configuration", () => {
    const result = extract([[70, ['OC', { id: 'layer' }]], rule(), [71, null], rule()]);
    expect(result.unsupported).toBe(true); expect(result.lines).toHaveLength(1);
  });
  it("does not suppress ordinary marked content", () => {
    const result = extract([[69, ['Span']], [70, ['Artifact', {}]], rule(), [71, null], [71, null]]);
    expect(result.unsupported).toBe(false); expect(result.lines).toHaveLength(1);
  });
  it.each([[76, 77], [80, 81]])("conservatively omits unsupported group/annotation scopes (%i/%i)", (begin, end) => {
    const result = extract([[begin, [{}]], rule(), [end, null], rule()]);
    expect(result.unsupported).toBe(true); expect(result.lines).toHaveLength(1);
  });
  it("ignores ordinary text and images rather than hallucinating glyph or image bounds", () => {
    const result = extract([[31, null], [38, [0]], [42, [12, 0, 0, 12, 54, 300]], [44, [['Printed name']]], [32, null], [85, ['image', 504, 1]], rule()]);
    expect(result.unsupported).toBe(false); expect(result.lines).toHaveLength(1);
  });

  it.each([
    [1, 20, 300], [0, 20], [0, 20, 300, 1, 100], [0, 20, 300, 99, 100, 300],
    [0, 20, NaN, 1, 100, 300], [0, 20, Infinity, 1, 100, 300], [0, 20, 300, 3, 1, 100, 300],
  ].map(commands => ({ commands })))("rejects malformed commands atomically without partial output: $commands", ({ commands }) => {
    const result = extract([path(commands)]);
    expect(result).toEqual({ lines: [], limited: false, unsupported: true });
  });
  it("does not keep an earlier subpath when later commands are malformed", () => {
    expect(extract([path([0, 20, 300, 1, 200, 300, 99])]).lines).toEqual([]);
  });
  it.each([
    [20, [{}], [54, 300, 558, 300]], [20, [], [54, 300, 558, 300]],
    [[13, 14], [54, 300, 558, 300], [54, 300, 558, 300]], [29, [[0, 20, 300, 1, 200, 300]], [20, 300, 200, 300]],
  ].map(tuple => ({ tuple })))("reports cached/legacy/invalid compact formats without minMax fallbacks: $tuple", ({ tuple }) => {
    expect(extract([[91, tuple]])).toEqual({ lines: [], limited: false, unsupported: true });
  });
  it.each([[2, [-1]], [3, [4]], [12, [1, 0]], [9, [[['CA', NaN]]]], [999, null]] as Operator[])("rejects malformed state operator %j", (fn, args) => {
    expect(extract([[fn, args], rule()]).unsupported).toBe(true); expect(extract([[fn, args], rule()]).lines).toEqual([]);
  });
  it("reports malformed operator-array counts, unbalanced state/marking, and pending clips", () => {
    expect(extractPdfHorizontalLines({ fnArray: [91], argsArray: [] }, viewport).unsupported).toBe(true);
    expect(extractPdfHorizontalLines({ fnArray: { length: Infinity }, argsArray: [] }, viewport).unsupported).toBe(true);
    for (const ops of [[[11, null]], [[10, null]], [[29, null]], [[71, null]], [[74, [null, null]], [11, null]]] as Operator[][]) expect(extract(ops).unsupported).toBe(true);
  });
  it.each([0, -1, Infinity, NaN])("rejects invalid viewport dimension %j", width => {
    expect(extract([rule()], { ...viewport, width })).toEqual({ lines: [], limited: false, unsupported: true });
  });
  it("reports an operator cap even when a pathological array-like is sparse", () => {
    const result = extractPdfHorizontalLines({ fnArray: { length: 1e9, 0: 10 }, argsArray: { length: 1e9, 0: null } }, viewport);
    expect(result.limited).toBe(true); expect(result.lines).toEqual([]);
  });
  it("caps per-path command values and never guesses a line from their bounds", () => {
    const result = extract([path(Array(20_001).fill(0))]);
    expect(result.limited).toBe(true); expect(result.lines).toEqual([]);
  });
  it("caps total command values across operators", () => {
    const commands = Array.from({ length: 6_000 }, () => [0, 20, 300]).flat();
    const result = extract(Array.from({ length: 6 }, () => path(commands)));
    expect(result.limited).toBe(true); expect(result.lines).toEqual([]);
  });
  it("caps total segments across otherwise valid paths", () => {
    const commands = [0, 20, 300, ...Array.from({ length: 3_000 }, () => [1, 100, 300]).flat()];
    const result = extract(Array.from({ length: 4 }, () => path(commands)));
    expect(result.limited).toBe(true); expect(result.lines).toEqual([]);
  });
  it("caps output without merging or inventing further lines", () => {
    const commands = Array.from({ length: 1_001 }, (_, n) => [0, 20, 100+n/10, 1, 200, 100+n/10]).flat();
    const result = extract([path(commands)]);
    expect(result.limited).toBe(true); expect(result.lines).toHaveLength(1_000);
  });
  it("caps nested graphics states and marked-content scopes", () => {
    expect(extract(Array.from({ length: 65 }, () => [10, null] as Operator)).limited).toBe(true);
    expect(extract(Array.from({ length: 65 }, () => [69, ['Span']] as Operator)).limited).toBe(true);
  });
  it("caps malformed graphics-state entry expansion", () => {
    const result = extract([[9, [[Array(100_000).fill('CA')]]], rule()]);
    expect(result.unsupported).toBe(true); expect(result.lines).toEqual([]);
  });
});

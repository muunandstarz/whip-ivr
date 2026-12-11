export type PdfHorizontalLine = { left: number; right: number; y: number; thickness: number };

type Matrix = number[];
type Box = [number, number, number, number];
type Point = [number, number];
type Path = { points: Point[]; closed: boolean; curved: boolean };
type State = { matrix: Matrix; width: number; cap: number; dashed: boolean; stroke: boolean; fill: boolean; strokeAlpha: number; fillAlpha: number; blocked: boolean; clip: Box };

// Stable OPS / DrawOPS in the installed pdfjs-dist 5.4.296 build/pdf.mjs.
// No PDF.js runtime import: extraction also works in Node without DOMMatrix.
const MAX_OPS = 50_000, MAX_VALUES = 100_000, MAX_PATH_VALUES = 20_000, MAX_SEGMENTS = 10_000, MAX_LINES = 1_000, MAX_DEPTH = 64;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1e9;
const sequence = (v: unknown): v is ArrayLike<unknown> => Array.isArray(v) || (ArrayBuffer.isView(v) && !(v instanceof DataView));
const matrix = (v: unknown): v is Matrix => sequence(v) && v.length === 6 && Array.from(v).every(finite);
const multiply = (a: Matrix, b: Matrix): Matrix => [a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5]];
const point = (m: Matrix, x: number, y: number): Point => [m[0]*x+m[2]*y+m[4], m[1]*x+m[3]*y+m[5]];
const intersect = (a: Box, b: Box): Box => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const rectangle = (p: Path): Box | undefined => {
  const pts = p.points.length === 5 && p.points[4][0] === p.points[0][0] && p.points[4][1] === p.points[0][1] ? p.points.slice(0, 4) : p.points;
  if (p.curved || pts.length !== 4) return;
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
  const box: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  if (box[0] === box[2] || box[1] === box[3] || new Set(pts.map(q => `${q[0]},${q[1]}`)).size !== 4) return;
  if (pts.every((q, i) => { const r = pts[(i+1)%4]; return (q[0] === r[0]) !== (q[1] === r[1]); })) return box;
};

/**
 * PDF.js 5 compact constructPath: [paintOp, [Float32Array(commands)], minMax].
 * Uses actual commands, never minMax as line evidence. Coordinates are the supplied
 * scale-1 viewport's top-left points (including crop translation). Rectangular clips
 * and nested Forms are supported; unknown clips, patterns, optional-content visibility,
 * groups, annotations, rotated/sheared CTMs and legacy/cached paths are conservative
 * omissions reported as unsupported. Ordinary non-rule geometry is simply ignored.
 * This is not an occlusion renderer: later text/images/opaque artwork are not evaluated.
 */
export function extractPdfHorizontalLines(
  operatorList: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> },
  viewport: { width: number; height: number; rotation?: number; transform: number[] },
): { lines: PdfHorizontalLine[]; limited: boolean; unsupported: boolean } {
  const lines: PdfHorizontalLine[] = [], seen = new Set<string>();
  let limited = false, unsupported = false, values = 0, segments = 0, pendingClip = false;
  const result = () => ({ lines, limited, unsupported });
  if (!finite(viewport.width) || !finite(viewport.height) || viewport.width <= 0 || viewport.height <= 0 || !matrix(viewport.transform) || !finite(viewport.rotation ?? 0) || (viewport.rotation ?? 0) % 360 !== 0) return { lines, limited, unsupported: true };
  let state: State = { matrix: [...viewport.transform], width: 1, cap: 0, dashed: false, stroke: true, fill: true, strokeAlpha: 1, fillAlpha: 1, blocked: false, clip: [0, 0, viewport.width, viewport.height] };
  const stack: { state: State; kind: number }[] = [], marked: boolean[] = [];
  const push = (kind: number) => { if (stack.length >= MAX_DEPTH) { limited = true; return; } stack.push({ state, kind }); state = { ...state }; };
  const pop = (kind: number) => { const saved = stack.pop(); if (!saved || saved.kind !== kind) { unsupported = state.blocked = true; } else state = saved.state; pendingClip = false; };
  const transform = (m: unknown) => {
    if (!matrix(m)) { unsupported = state.blocked = true; return; }
    state.matrix = multiply(state.matrix, m);
    if (!state.matrix.every(finite) || state.matrix[1] !== 0 || state.matrix[2] !== 0 || state.matrix[0] === 0 || state.matrix[3] === 0) unsupported = state.blocked = true;
  };
  transform([1, 0, 0, 1, 0, 0]);
  const emit = (left: number, right: number, y: number, thickness: number) => {
    if (![left, right, y, thickness].every(finite) || thickness <= 0 || thickness > 3 || right-left < 8) return;
    const c = state.clip, top = Math.max(y-thickness/2, c[1]), bottom = Math.min(y+thickness/2, c[3]);
    left = Math.max(left, c[0]); right = Math.min(right, c[2]);
    if (right-left < 8 || bottom <= top) return;
    const clipped = top > y-thickness/2 || bottom < y+thickness/2;
    const line = { left, right, y: clipped ? (top+bottom)/2 : y, thickness: clipped ? bottom-top : thickness }, key = `${left},${right},${clipped ? (top+bottom)/2 : y},${clipped ? bottom-top : thickness}`;
    if (seen.has(key)) return;
    if (lines.length >= MAX_LINES) { limited = true; return; }
    seen.add(key); lines.push(line);
  };
  const parse = (data: unknown): Path[] | undefined => {
    if (!sequence(data) || data.length !== 1 || !sequence(data[0])) { unsupported = true; return; }
    const commands = data[0];
    if (commands.length > MAX_PATH_VALUES || values+commands.length > MAX_VALUES) { limited = true; return; }
    values += commands.length;
    const paths: Path[] = []; let current: Path | undefined;
    for (let i = 0; i < commands.length;) {
      const op = commands[i++], count = op === 0 || op === 1 ? 2 : op === 2 ? 6 : op === 3 ? 0 : -1;
      if (count < 0 || i+count > commands.length) { unsupported = true; return; }
      const coords: number[] = [];
      for (let j = 0; j < count; j++) { const n = commands[i++]; if (!finite(n)) { unsupported = true; return; } coords.push(n); }
      if (op === 0) { current = { points: [point(state.matrix, coords[0], coords[1])], closed: false, curved: false }; paths.push(current); }
      else {
        if (!current || current.closed) { unsupported = true; return; }
        if (++segments > MAX_SEGMENTS) { limited = true; return; }
        if (op === 3) current.closed = true;
        else { if (op === 2) current.curved = true; current.points.push(point(state.matrix, coords[count-2], coords[count-1])); }
      }
    }
    if (paths.some(p => p.points.some(q => !q.every(finite)))) { unsupported = true; return; }
    return paths;
  };
  const length = operatorList.fnArray?.length, argsLength = operatorList.argsArray?.length;
  if (!Number.isSafeInteger(length) || !Number.isSafeInteger(argsLength) || length < 0 || argsLength < 0) return { lines, limited, unsupported: true };
  if (length !== argsLength) unsupported = true;
  const count = Math.min(length, argsLength, MAX_OPS);
  if (length > MAX_OPS) limited = true;
  for (let i = 0; i < count; i++) {
    const fn = operatorList.fnArray[i], raw = operatorList.argsArray[i], a = sequence(raw) ? raw : [];
    if (!Number.isInteger(fn) || fn < 1 || fn > 94) { unsupported = state.blocked = true; continue; }
    if (fn === 10) push(10);
    else if (fn === 11) pop(10);
    else if (fn === 12) transform(a);
    else if (fn === 2 || fn === 3) {
      if (!finite(a[0]) || a[0] < 0 || (fn === 3 && ![0, 1, 2].includes(a[0]))) unsupported = state.blocked = true;
      else if (fn === 2) state.width = a[0]; else state.cap = a[0];
    } else if (fn === 6) {
      if (!sequence(a[0]) || a[0].length > MAX_PATH_VALUES || !finite(a[1])) unsupported = state.blocked = true;
      else { state.dashed = a[0].length > 0; if (state.dashed) unsupported = true; }
    } else if (fn === 9) {
      if (!sequence(a[0])) unsupported = state.blocked = true;
      else if (a[0].length > MAX_DEPTH) { limited = true; break; }
      else for (const entry of Array.from(a[0])) {
        if (!sequence(entry) || entry.length !== 2) { unsupported = state.blocked = true; continue; }
        const key = entry[0], value = entry[1];
        if (key === "LW" || key === "LC" || key === "CA" || key === "ca") {
          if (!finite(value) || value < 0 || ((key === "CA" || key === "ca") && value > 1) || (key === "LC" && ![0, 1, 2].includes(value))) unsupported = state.blocked = true;
          else if (key === "LW") state.width = value; else if (key === "LC") state.cap = value; else if (key === "CA") state.strokeAlpha = value; else state.fillAlpha = value;
        } else if (key === "D") {
          if (!sequence(value) || value.length !== 2 || !sequence(value[0]) || value[0].length > MAX_PATH_VALUES || !finite(value[1])) unsupported = state.blocked = true;
          else { state.dashed = value[0].length > 0; if (state.dashed) unsupported = true; }
        }
        else if ((key === "BM" && value !== "source-over") || (key === "SMask" && value) || key === "TR") unsupported = state.blocked = true;
      }
    } else if (fn === 29 || fn === 30) pendingClip = true;
    else if (fn === 74) {
      push(74); if (a[0] != null) transform(a[0]);
      if (a[1] != null) {
        if (!sequence(a[1]) || a[1].length !== 4 || !Array.from(a[1]).every(finite)) unsupported = state.blocked = true;
        else { const b = Array.from(a[1]) as number[], p = point(state.matrix, b[0], b[1]), q = point(state.matrix, b[2], b[3]); state.clip = intersect(state.clip, [Math.min(p[0],q[0]), Math.min(p[1],q[1]), Math.max(p[0],q[0]), Math.max(p[1],q[1])]); }
      }
    } else if (fn === 75) pop(74);
    else if (fn === 76 || fn === 80) { push(fn); unsupported = state.blocked = true; }
    else if (fn === 77 || fn === 81) pop(fn === 77 ? 76 : 80);
    else if (fn === 69 || fn === 70) { if (marked.length >= MAX_DEPTH) { limited = true; break; } const unknown = fn === 70 && a[0] === "OC"; marked.push(unknown); if (unknown) unsupported = true; }
    else if (fn === 71) { if (!marked.length) unsupported = true; else marked.pop(); }
    else if (fn === 92 || fn === 93) { if (fn === 92) state.stroke = false; else state.fill = false; }
    else if ([52, 56, 58, 60].includes(fn)) state.stroke = true;
    else if ([54, 57, 59, 61].includes(fn)) state.fill = true;
    else if (fn === 53 || fn === 55) { unsupported = true; if (fn === 53) state.stroke = false; else state.fill = false; }
    else if (fn === 91) {
      const paint = a[0];
      if (typeof paint !== "number" || paint < 20 || paint > 28 || !Number.isInteger(paint)) { unsupported = true; if (pendingClip) { state.blocked = true; pendingClip = false; } continue; }
      const paths = parse(a[1]);
      if (!paths) { if (pendingClip) { unsupported = state.blocked = true; pendingClip = false; } if (limited) break; continue; }
      if (!state.blocked && !marked.includes(true)) for (const p of paths) {
        if (paint !== 28 && ![22, 23].includes(paint) && state.stroke && state.strokeAlpha > 0 && !state.dashed && !p.curved && !p.closed && p.points.length === 2) {
          const [s, e] = p.points, thickness = state.width === 0 ? 1 : state.width*Math.abs(state.matrix[3]), cap = state.cap ? thickness/2 : 0;
          if (s[1] === e[1]) emit(Math.min(s[0],e[0])-cap, Math.max(s[0],e[0])+cap, s[1], thickness);
        } else if ([22, 23].includes(paint) && state.fill && state.fillAlpha > 0) {
          const b = rectangle(p);
          if (b && b[2]-b[0] >= 10*(b[3]-b[1])) emit(b[0], b[2], (b[1]+b[3])/2, b[3]-b[1]);
        }
      }
      if (pendingClip) {
        const b = paths.length === 1 ? rectangle(paths[0]) : undefined;
        if (b) state.clip = intersect(state.clip, b); else unsupported = state.blocked = true;
        pendingClip = false;
      }
    } else if ((fn >= 13 && fn <= 28) || fn === 94 || fn === 38 && typeof a[0] === "number" && a[0] >= 4) unsupported = state.blocked = true;
    if (limited && (stack.length >= MAX_DEPTH || lines.length >= MAX_LINES)) break;
  }
  if (stack.length || marked.length || pendingClip) unsupported = true;
  return result();
}

/** Only fixed-format vector coordinates cross the signing boundary. No SVG,
 * bitmap, URL, style, script or arbitrary object is accepted or interpreted. */
export const AVOW_DRAWN_SIGNATURE_PREFIX = "avow-draw:v1:";
export const AVOW_DRAWN_MAX_LENGTH = 10000;
export const AVOW_DRAWN_MAX_PATHS = 32;
export const AVOW_DRAWN_MAX_POINTS = 512;
export const AVOW_DRAWN_MIN_POINTS = 4;
/** Fixed drawing-pad aspect ratio, also used by the PDF renderer. */
export const AVOW_DRAWN_ASPECT = 600 / 180;
export type AvowSignaturePoint = [number, number];
export type AvowSignaturePaths = AvowSignaturePoint[][];
export type AvowDrawnSignature = {
  paths: AvowSignaturePaths;
  points: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};

/** Recognize the entire reserved namespace, not just the valid version. */
export function isAvowDrawnSignature(value: unknown): boolean {
  return typeof value === "string" && /^avow-draw:/i.test(value.trim());
}

function invalid(): never {
  throw new Error(
    "Invalid drawn signature: use bounded normalized vector strokes with meaningful ink."
  );
}

function inspect(raw: unknown): AvowDrawnSignature {
  if (
    !Array.isArray(raw) ||
    raw.length < 1 ||
    raw.length > AVOW_DRAWN_MAX_PATHS
  )
    invalid();
  let points = 0,
    ink = 0,
    minX = 1,
    minY = 1,
    maxX = 0,
    maxY = 0;
  const paths: AvowSignaturePaths = [];
  for (const path of raw) {
    if (
      !Array.isArray(path) ||
      path.length < 2 ||
      path.length > AVOW_DRAWN_MAX_POINTS
    )
      invalid();
    const output: AvowSignaturePoint[] = [];
    let pathInk = 0;
    for (const point of path) {
      if (!Array.isArray(point) || point.length !== 2) invalid();
      const [x, y] = point;
      if (
        ![x, y].every(
          v =>
            typeof v === "number" &&
            Number.isFinite(v) &&
            v >= 0 &&
            v <= 1 &&
            !Object.is(v, -0) &&
            Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-8
        )
      )
        invalid();
      if (++points > AVOW_DRAWN_MAX_POINTS) invalid();
      const previous = output.at(-1);
      if (previous) {
        const distance = Math.hypot(x - previous[0], y - previous[1]);
        if (distance === 0) invalid();
        pathInk += distance;
      }
      output.push([x, y]);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    if (pathInk < 0.005) invalid();
    ink += pathInk;
    paths.push(output);
  }
  if (
    points < AVOW_DRAWN_MIN_POINTS ||
    ink < 0.08 ||
    Math.max(maxX - minX, maxY - minY) < 0.04
  )
    invalid();
  return { paths, points, bounds: { minX, minY, maxX, maxY } };
}

/** Strict server parser. Throws; never treats invalid/unknown encoding as text.
 * Parsing is bounded by serialized length BEFORE JSON.parse. Canonical syntax
 * rules reject duplicate fields, payload keys, excess precision and whitespace. */
export function parseAvowDrawnSignature(value: unknown): AvowDrawnSignature {
  if (
    typeof value !== "string" ||
    value.length > AVOW_DRAWN_MAX_LENGTH ||
    !value.startsWith(AVOW_DRAWN_SIGNATURE_PREFIX)
  )
    invalid();
  const encoded = value.slice(AVOW_DRAWN_SIGNATURE_PREFIX.length);
  if (!encoded || !/^[\[\],0-9.]+$/.test(encoded)) invalid();
  let raw: unknown;
  try {
    raw = JSON.parse(encoded);
  } catch {
    return invalid();
  }
  const result = inspect(raw);
  if (JSON.stringify(result.paths) !== encoded) invalid();
  return result;
}

/** Client encoder takes already normalized/quantized points; no silent clipping,
 * simplification or coercion of untrusted values occurs here. */
export function encodeAvowDrawnSignature(paths: AvowSignaturePaths): string {
  const result = inspect(paths);
  const encoded = AVOW_DRAWN_SIGNATURE_PREFIX + JSON.stringify(result.paths);
  if (encoded.length > AVOW_DRAWN_MAX_LENGTH) invalid();
  return encoded;
}

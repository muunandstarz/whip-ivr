import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont } from "pdf-lib";
import { AVOW_ALLURA_BASE64 } from "./avowprintAlluraData";

export const AVOW_ALLURA_BYTES = Buffer.from(AVOW_ALLURA_BASE64, "base64");
export const AVOW_ALLURA_FEATURES = {
  kern: false,
  liga: false,
  clig: false,
  calt: false,
};
const face = fontkit.create(AVOW_ALLURA_BYTES);
const embedded = new WeakMap<PDFDocument, Promise<PDFFont>>();

export function embedAvowTypedSignatureFont(
  doc: PDFDocument
): Promise<PDFFont> {
  let font = embedded.get(doc);
  if (!font) {
    doc.registerFontkit(fontkit);
    // Full embedding avoids subset-dependent glyph remapping. This small,
    // unmodified, licensed local font is embedded once per new document.
    font = doc.embedFont(AVOW_ALLURA_BYTES, {
      subset: false,
      features: AVOW_ALLURA_FEATURES,
    });
    embedded.set(doc, font);
  }
  return font;
}

/** pdf-lib's custom-font Tj uses glyph advances, NOT GPOS offsets/kerning.
 * Measure those exact emitted advances plus every glyph's actual ink overhang.
 * encodeText alone does NOT reject fontkit's .notdef, so check coverage first.
 * No normalization, substitutions, fallback font, or text-to-image encoding.
 */
export function measureAvowTypedSignature(value: string) {
  for (const char of value) {
    if (!face.hasGlyphForCodePoint(char.codePointAt(0)!))
      throw new Error(
        "AvowPrint: A typed signature contains characters unsupported by the bundled Allura font. Supply a reviewed supported spelling or draw the signature; characters are never silently replaced."
      );
  }
  const run = face.layout(value, AVOW_ALLURA_FEATURES);
  let advance = 0,
    minX = 0,
    maxX = 0,
    minY = Infinity,
    maxY = -Infinity;
  run.glyphs.forEach((glyph, index) => {
    const position = run.positions[index];
    if (!glyph.id)
      throw new Error(
        "AvowPrint: Allura cannot render a typed signature glyph; characters are never silently replaced."
      );
    if (position.xOffset || position.yOffset || position.yAdvance)
      throw new Error(
        "AvowPrint: This typed signature requires glyph positioning unsupported by the PDF renderer. Supply a reviewed supported spelling or draw the signature."
      );
    const ink = glyph.bbox;
    if (ink.maxX > ink.minX && ink.maxY > ink.minY) {
      minX = Math.min(minX, advance + ink.minX);
      maxX = Math.max(maxX, advance + ink.maxX);
      minY = Math.min(minY, ink.minY);
      maxY = Math.max(maxY, ink.maxY);
    }
    advance += glyph.advanceWidth;
  });
  maxX = Math.max(maxX, advance);
  if (!Number.isFinite(minY)) minY = maxY = 0;
  return {
    minX: minX / face.unitsPerEm,
    maxX: maxX / face.unitsPerEm,
    minY: minY / face.unitsPerEm,
    maxY: maxY / face.unitsPerEm,
    width: (maxX - minX) / face.unitsPerEm,
    height: (maxY - minY) / face.unitsPerEm,
  };
}

/** Per-field, short-lived cache only; adopted names are not retained globally. */
export function createAvowTypedSignatureMeasurer() {
  const cache = new Map<string, ReturnType<typeof measureAvowTypedSignature>>();
  return (value: string) => {
    let metrics = cache.get(value);
    if (!metrics) {
      metrics = measureAvowTypedSignature(value);
      cache.set(value, metrics);
    }
    return metrics;
  };
}

type InkLine = {
  value: string;
  metrics: ReturnType<typeof measureAvowTypedSignature>;
};
function typedLines(
  value: string,
  size: number,
  width: number,
  measure: typeof measureAvowTypedSignature
): InkLine[] | undefined {
  const result: InkLine[] = [];
  let line = "";
  for (const char of value) {
    if (measure(line + char).width * size > width + 0.001) {
      if (!line) return;
      result.push({ value: line, metrics: measure(line) });
      line = char;
      if (measure(line).width * size > width + 0.001) return;
    } else line += char;
  }
  result.push({ value: line, metrics: measure(line) });
  return result;
}

export type AvowTypedSignatureAppearance = {
  scriptSize: number;
  scriptLines: InkLine[];
  identitySize: number;
  identityLines: string[];
  height: number;
};

/** This separate appearance is used ONLY after the historical full-name/metadata
 * capacity guard passes. The existing metadata column/fonts are never changed.
 * A quarter-point outer ink inset and gap are positive even in frozen short
 * rectangles; all actual flourish/descender ink is included in the plan.
 */
export function planAvowTypedSignatureAppearance(options: {
  value: string;
  identity: string;
  identityFont: PDFFont;
  identityMaxSize: number;
  width: number;
  height: number;
  wrapIdentity: (size: number) => string[];
  fieldId: string;
  measure?: typeof measureAvowTypedSignature;
}): AvowTypedSignatureAppearance | undefined {
  const measure = options.measure ?? createAvowTypedSignatureMeasurer();
  measure(options.value);
  const identity = options.value !== options.identity;
  for (
    let identitySize = options.identityMaxSize;
    identitySize >= 8;
    identitySize--
  ) {
    const identityLines = identity ? options.wrapIdentity(identitySize) : [];
    const identityHeight = identityLines.length
      ? identityLines.length * options.identityFont.heightAtSize(identitySize) +
        (identityLines.length - 1) * 0.25
      : 0;
    for (let scriptSize = 24; scriptSize >= 8; scriptSize--) {
      const scriptLines = typedLines(
        options.value,
        scriptSize,
        options.width,
        measure
      );
      if (!scriptLines) continue;
      const height =
        scriptLines.reduce(
          (sum, line) => sum + line.metrics.height * scriptSize,
          0
        ) +
        Math.max(0, scriptLines.length - 1) * 0.25 +
        identityHeight +
        (identityLines.length ? 0.25 : 0);
      if (height <= options.height - 0.5 + 0.001)
        return { scriptSize, scriptLines, identitySize, identityLines, height };
    }
  }
  return undefined;
}

/** Mark-only appearance for explicitly versioned NEW requests. One font size
 * scales every glyph uniformly; no wrapping, ellipsis, horizontal distortion or
 * assumptions about ascenders/descenders. Keep the legacy planner above intact. */
export function planAvowCompactTypedSignature(options: {
  value: string;
  width: number;
  height: number;
  fieldId: string;
}) {
  const inset = 0.25;
  const metrics = measureAvowTypedSignature(options.value);
  const fittedSize = Math.min(
    32,
    (options.width - 2 * inset) / metrics.width,
    (options.height - 2 * inset) / metrics.height
  );
  if (
    !Number.isFinite(fittedSize) ||
    metrics.width <= 0 ||
    metrics.height <= 0 ||
    fittedSize < 6 - 1e-9
  )
    throw new Error(
      `AvowPrint: Signature ${options.fieldId} cannot fit its complete adopted mark at 6 pt. Adopt a shorter supported signature mark or ask the sender for a larger box; nothing was clipped or shortened.`
    );
  const size = Math.max(6, fittedSize);
  return {
    size,
    metrics,
    // Relative text origin: compensate for overhang and center the complete ink.
    x: (options.width - metrics.width * size) / 2 - metrics.minX * size,
    y: (options.height - metrics.height * size) / 2 - metrics.minY * size,
  };
}

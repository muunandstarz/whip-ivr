import React, { useEffect, useRef, useState } from "react";
import {
  AVOW_TYPED_SIGNATURE_CLASS_NAME,
  AVOW_TYPED_SIGNATURE_FONT_FAMILY,
} from "./avowTypedSignature";

/** Local font loading only, with no signer text in the load call or any URL.
 * Fit the browser's real SVG glyph box after Allura loads; keep natural glyph
 * proportions instead of textLength/spacingAndGlyphs horizontal distortion.
 */
export function AvowTypedSignatureSvgText({
  value,
  width,
  height,
}: {
  value: string;
  width: number;
  height: number;
}) {
  const text = useRef<SVGTextElement>(null);
  const fallbackSize = Math.max(
    0.1,
    Math.min(
      Math.max(1, height - 4) / 1.75,
      Math.max(1, width - 6) / (Array.from(value).length * 2.2 + 2)
    )
  );
  const [fit, setFit] = useState<{
    key: string;
    size: number;
    x: number;
    y: number;
  }>();
  const key = `${width}:${height}:${value}`;
  const current =
    fit?.key === key
      ? fit
      : {
          size: fallbackSize,
          x: width / 2,
          y: height / 2 + fallbackSize * 0.175,
        };
  useEffect(() => {
    let cancelled = false;
    const measure = () => {
      if (cancelled || !text.current?.getBBox) return;
      try {
        const node = text.current;
        const box = node.getBBox();
        if (!(box.width > 0 && box.height > 0)) return;
        const size = Number(node.getAttribute("font-size"));
        const x = Number(node.getAttribute("x"));
        const y = Number(node.getAttribute("y"));
        const scale = Math.min(
          Math.max(1, width - 6) / box.width,
          Math.max(1, height - 4) / box.height
        );
        setFit({
          key,
          size: size * scale,
          x: width / 2 - (box.x - x + box.width / 2) * scale,
          y: height / 2 - (box.y - y + box.height / 2) * scale,
        });
      } catch {
        // A detached SVG during navigation retains the bounded conservative fit.
      }
    };
    if (document.fonts?.load) {
      void document.fonts.load('24px "Avow Allura"').then(measure, () => {});
    } else measure();
    return () => {
      cancelled = true;
    };
  }, [key, width, height]);
  return (
    <text
      ref={text}
      x={current.x}
      y={current.y}
      textAnchor="middle"
      dominantBaseline="alphabetic"
      fill="#0f172a"
      fontSize={current.size}
      className={AVOW_TYPED_SIGNATURE_CLASS_NAME}
      fontFamily={AVOW_TYPED_SIGNATURE_FONT_FAMILY}
      fontStyle="normal"
    >
      {value}
    </text>
  );
}

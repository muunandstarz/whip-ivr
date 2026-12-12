import type { AvowField } from "@shared/avowprint";
import { getAvowSignatureMinimumPercent, type AvowPageSize } from "@shared/avowprintFieldSize";

export type FieldGeometry = Pick<AvowField, "x" | "y" | "width" | "height">;
export type FieldCorner = "nw" | "ne" | "sw" | "se";
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Only for explicit new placement: never normalize or resize existing fields. */
export function newSignatureSize(pageSize: AvowPageSize): AvowPageSize | null {
  const minimum = getAvowSignatureMinimumPercent(pageSize);
  if (!minimum || minimum.width > 100 || minimum.height > 100) return null;
  return {
    width: Math.max(minimum.width, Math.min(100, 120 / pageSize.width * 100)),
    height: Math.max(minimum.height, Math.min(100, 24 / pageSize.height * 100)),
  };
}

/** Deltas are percentages from the pointer's start, not from the field's origin. */
export function moveField(start: FieldGeometry, dx: number, dy: number): FieldGeometry {
  return { ...start, x: clamp(start.x + dx, 0, 100 - start.width), y: clamp(start.y + dy, 0, 100 - start.height) };
}

/** Anchor the opposite corner; company signatures may supply a physical minimum. */
export function resizeField(start: FieldGeometry, corner: FieldCorner, dx: number, dy: number, minimum = { width: 1, height: 1 }): FieldGeometry {
  if (dx === 0 && dy === 0) return { ...start };
  const right = start.x + start.width;
  const bottom = start.y + start.height;
  const west = corner.endsWith("w");
  const north = corner.startsWith("n");
  // Existing invalid boxes are not repaired as a side effect of touching a corner.
  // If the fixed opposite corner has insufficient room, retain that axis until
  // the sender moves the field or explicitly chooses enlargement.
  const minWidth = Math.max(1, minimum.width);
  const minHeight = Math.max(1, minimum.height);
  const widthFits = minWidth <= (west ? right : 100 - start.x);
  const heightFits = minHeight <= (north ? bottom : 100 - start.y);
  const x = west && widthFits && dx !== 0 ? clamp(start.x + dx, 0, right - minWidth) : start.x;
  const y = north && heightFits && dy !== 0 ? clamp(start.y + dy, 0, bottom - minHeight) : start.y;
  return {
    x, y,
    width: !widthFits || dx === 0 ? start.width : west ? Math.max(minWidth, right - x) : clamp(start.width + dx, minWidth, 100 - start.x),
    height: !heightFits || dy === 0 ? start.height : north ? Math.max(minHeight, bottom - y) : clamp(start.height + dy, minHeight, 100 - start.y),
  };
}

/** Explicit enlargement preserves the baseline and left edge whenever in bounds. */
export function enlargeField(start: FieldGeometry, minimum: { width: number; height: number }, occupied: readonly FieldGeometry[] = []): FieldGeometry | null {
  const width = Math.max(start.width, minimum.width);
  const height = Math.max(start.height, minimum.height);
  if (![width, height].every(value => Number.isFinite(value) && value > 0 && value <= 100)) return null;
  const next = { x: clamp(start.x, 0, 100 - width), y: clamp(start.y + start.height - height, 0, 100 - height), width, height };
  const overlap = (a: FieldGeometry, b: FieldGeometry) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  // Do not enlarge through another field or newly cover native printed text.
  if (occupied.some(box => overlap(next, box) > overlap(start, box) + 1e-8)) return null;
  return next;
}

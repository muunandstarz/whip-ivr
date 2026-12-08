import type { AvowField } from "@shared/avowprint";

export type FieldGeometry = Pick<AvowField, "x" | "y" | "width" | "height">;
export type FieldCorner = "nw" | "ne" | "sw" | "se";
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Deltas are percentages from the pointer's start, not from the field's origin. */
export function moveField(start: FieldGeometry, dx: number, dy: number): FieldGeometry {
  return { ...start, x: clamp(start.x + dx, 0, 100 - start.width), y: clamp(start.y + dy, 0, 100 - start.height) };
}

/** Anchor the opposite corner, prevent inversion, and keep a minimum 1% size. */
export function resizeField(start: FieldGeometry, corner: FieldCorner, dx: number, dy: number): FieldGeometry {
  const right = start.x + start.width;
  const bottom = start.y + start.height;
  const west = corner.endsWith("w");
  const north = corner.startsWith("n");
  const x = west ? clamp(start.x + dx, 0, right - 1) : start.x;
  const y = north ? clamp(start.y + dy, 0, bottom - 1) : start.y;
  return {
    x, y,
    width: west ? Math.max(1, start.width + (start.x - x)) : clamp(start.width + dx, 1, 100 - start.x),
    height: north ? Math.max(1, start.height + (start.y - y)) : clamp(start.height + dy, 1, 100 - start.y),
  };
}

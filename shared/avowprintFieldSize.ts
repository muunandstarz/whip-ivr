import type { AvowField } from "./avowprint";

// New placements use the compact, mark-only appearance. Historical requests
// retain their frozen appearance policy in the native signing engine.
export const AVOW_SIGNATURE_MIN_WIDTH_POINTS = 60;
export const AVOW_SIGNATURE_MIN_HEIGHT_POINTS = 12;
// Percent -> points can lose a few binary ulps at an exact minimum. This is
// numerical noise only (one billionth of a point), not a readability allowance.
const POINT_ROUND_TRIP_EPSILON = 1e-9;
export type AvowPageSize = { width: number; height: number };
export type AvowFieldSizeValidation = {
  src: string;
  fieldsKey: string;
  pending: boolean;
  issues: Array<{ fieldId: string; page: number; message: string }>;
};

/** Match new compact requests' crop-box point check; never change a saved field. */
export function getAvowSignatureSizeIssue(
  field: Pick<AvowField, "type" | "width" | "height">,
  pageSize: AvowPageSize,
): string | null {
  if (field.type !== "signature") return null;
  if (![pageSize.width, pageSize.height].every(value => Number.isFinite(value) && value > 0))
    return "The signature field's PDF page size could not be checked. Retry the preview before continuing.";
  const width = pageSize.width * field.width / 100;
  const height = pageSize.height * field.height / 100;
  if (!Number.isFinite(width) || !Number.isFinite(height))
    return "This signature field's size could not be checked. Adjust its dimensions before continuing.";
  const needsWidth = width + POINT_ROUND_TRIP_EPSILON < AVOW_SIGNATURE_MIN_WIDTH_POINTS;
  const needsHeight = height + POINT_ROUND_TRIP_EPSILON < AVOW_SIGNATURE_MIN_HEIGHT_POINTS;
  if (needsWidth || needsHeight) {
    const detail = needsWidth && needsHeight ? "This box needs more width and height."
      : needsWidth ? "This box needs more width; its height is already sufficient."
      : "This box needs more height; its width is already sufficient.";
    return `Signature fields need at least ${AVOW_SIGNATURE_MIN_WIDTH_POINTS} by ${AVOW_SIGNATURE_MIN_HEIGHT_POINTS} PDF points for a readable AvowPrint record. ${detail}`;
  }
  return null;
}

/** Round upward, not to the nearest percent: serialized geometry must pass native's strict comparison. */
export function getAvowSignatureMinimumPercent(pageSize: AvowPageSize): AvowPageSize | null {
  if (![pageSize.width, pageSize.height].every(value => Number.isFinite(value) && value > 0)) return null;
  const up = (points: number, extent: number) => Math.ceil(points * 100 / extent * 1e8) / 1e8;
  return { width: up(AVOW_SIGNATURE_MIN_WIDTH_POINTS, pageSize.width), height: up(AVOW_SIGNATURE_MIN_HEIGHT_POINTS, pageSize.height) };
}

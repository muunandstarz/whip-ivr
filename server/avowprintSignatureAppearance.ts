/** Frozen server-owned policy. Missing means the historical inline appearance;
 * never infer a new policy from field dimensions or silently accept a future one. */
export type AvowSignatureAppearance = "compact-v2";

export function assertAvowSignatureAppearance(
  value: unknown
): asserts value is AvowSignatureAppearance | undefined {
  if (value !== undefined && value !== "compact-v2")
    throw new Error("AvowPrint: Unsupported signature appearance policy. This request cannot be rendered safely.");
}

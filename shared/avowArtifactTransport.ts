/** Native private PDF response window, independent of 4 MiB upload chunks.
 * 20 MiB leaves room below 30/32 MiB gateways even with base64-sized overhead.
 * Each window still requires fresh native authorization and integrity checks.
 */
export const AVOW_ARTIFACT_RANGE_BYTES = 20 * 1024 * 1024;

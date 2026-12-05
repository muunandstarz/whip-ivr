export type ToolAsset = { key: string; sha256: string; bytes: number; mime: "video/mp4" | "text/vtt" | "text/markdown" };
export type ToolAssetSet = { version: string; video: ToolAsset; captions: ToolAsset; transcript: ToolAsset };
/** Parent supplies final corrected PRIVATE storage keys + hashes/sizes after approval.
 * Never expose keys in the shared/client catalog. No superseded recording is linked.
 */
export const TOOL_ASSETS: Record<string, ToolAssetSet> = {
  "tools-driveplus": {
    version: "driveplus-corrected-20261205-v1",
    video: { key: "private/DrivePlus-for-Claims_c67d2ca0.mp4", sha256: "0d3c5f2990c3cd5340752aaa261a2a1a5819dfd1920ab383f06bc2e1f96a9111", bytes: 10403007, mime: "video/mp4" },
    captions: { key: "private/DrivePlus-for-Claims_849a8d0d.vtt", sha256: "bb0b23fded8bed74edd635b12b77df02c93c216efbec19c192dc11ee864ea954", bytes: 6906, mime: "text/vtt" },
    transcript: { key: "private/DrivePlus-script_548ba114.md", sha256: "90cec05d8f5a32f3f67ee8d0364be066c4154a51eb1d37f41f814d2eb2377514", bytes: 5940, mime: "text/markdown" },
  },
};
export function validToolAsset(asset: ToolAsset) {
  return /^private\/[A-Za-z0-9_./-]+$/.test(asset.key) && !asset.key.includes("..") && !asset.key.includes("//") &&
    /^[a-f0-9]{64}$/.test(asset.sha256) && Number.isSafeInteger(asset.bytes) && asset.bytes > 0 && asset.bytes <= 250_000_000;
}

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
  "tools-snapsheet-queues-details": {
    version: "snapsheet-queues-details-20261205-v1",
    video: { key: "private/tools-snapsheet-queues-details_9f12f979.mp4", sha256: "75303c008d571a42bd07452e298c4a6cb74c528337c61537d4fca7d8da71ac9f", bytes: 5405396, mime: "video/mp4" },
    captions: { key: "private/tools-snapsheet-queues-details_00a61a26.vtt", sha256: "f072889bac75ceeab918d5d30bf0bba5557e2c1838a78facf08864b1c6be7053", bytes: 2968, mime: "text/vtt" },
    transcript: { key: "private/tools-snapsheet-queues-details_ec4320c5.md", sha256: "dd2d5f98f2a7889b9314383bce04b01ff7d0250154f2dd9dc441f6796a1a6f40", bytes: 1998, mime: "text/markdown" },
  },
  "tools-snapsheet-exposures": {
    version: "snapsheet-exposures-20261205-v1",
    video: { key: "private/tools-snapsheet-exposures_c41f9d89.mp4", sha256: "59550c8bf1335665cf6f7e00aeb81a90a7fbb156d488626d6223ca6ec5357d06", bytes: 5567920, mime: "video/mp4" },
    captions: { key: "private/tools-snapsheet-exposures_8e3d86f2.vtt", sha256: "aba2a295d2d1a1a074ccbd46484a44ffa0e747478a511712e4c07e8561534ded", bytes: 3077, mime: "text/vtt" },
    transcript: { key: "private/tools-snapsheet-exposures_1153bcb9.md", sha256: "09b30dad194cf389c27f4fcb601147e024ed07f76bebf5658c5bae5797627955", bytes: 2064, mime: "text/markdown" },
  },
  "tools-snapsheet-notes": {
    version: "snapsheet-notes-20261205-v1",
    video: { key: "private/tools-snapsheet-notes_53adfcbf.mp4", sha256: "bf12a9a99fd013dd51ba1ffb59318b4954312badd6293a1c29bd90df5a0b892d", bytes: 4134143, mime: "video/mp4" },
    captions: { key: "private/tools-snapsheet-notes_edecf396.vtt", sha256: "71e5fea31ba0e165253bf92c0c0d821917eae260cf28746bc30002a4edd61447", bytes: 2331, mime: "text/vtt" },
    transcript: { key: "private/tools-snapsheet-notes_a7b7327e.md", sha256: "d44c3255d00cc62443e38585c7c8710ff615d5ba6ce84fb117c684cf6e0d7827", bytes: 1595, mime: "text/markdown" },
  },
  "tools-snapsheet-financials": {
    version: "snapsheet-financials-20261205-v1",
    video: { key: "private/tools-snapsheet-financials_55126d29.mp4", sha256: "c6aa3980871a707bddfbf321ac0213f64aa5c985ad76cf7d4a83603801b5299b", bytes: 5090139, mime: "video/mp4" },
    captions: { key: "private/tools-snapsheet-financials_4c1086fd.vtt", sha256: "c2030700d2ca63ea2394375e92de020cbdb277a0292e5b8935d649bab3d193fc", bytes: 3187, mime: "text/vtt" },
    transcript: { key: "private/tools-snapsheet-financials_85b4b2ff.md", sha256: "4ebe9d9d27511db6162ec43d2c859f2cb3c73613656c3665c75d1b01b5c9744c", bytes: 2190, mime: "text/markdown" },
  },
  "tools-snapsheet-email": {
    version: "snapsheet-email-20261205-v1",
    video: { key: "private/tools-snapsheet-email_e3e5f196.mp4", sha256: "515f9643439729680f6e78a12ad0508596e64fa0c6fd2eb7436f69f455afb872", bytes: 7916600, mime: "video/mp4" },
    captions: { key: "private/tools-snapsheet-email_a2dffa3f.vtt", sha256: "6ea0000f889b71a7db84c0d41ba0b0de36fba950602c94db8240908748a219a7", bytes: 4601, mime: "text/vtt" },
    transcript: { key: "private/tools-snapsheet-email_ebf3d747.md", sha256: "d7bcdd157e56ec0e98c6417ee7524a90f4d3b92bedc1f47117353ae50eb515fc", bytes: 2956, mime: "text/markdown" },
  },
  "tools-slack": {
    version: "slack-20261205-v1",
    video: { key: "private/tools-slack_d5f31bfc.mp4", sha256: "b6efdad61fc2a691c71cdf36cc964995fe079c48c5205f191354eb949dba1522", bytes: 9143545, mime: "video/mp4" },
    captions: { key: "private/tools-slack_b43aaf29.vtt", sha256: "27e132d321709bcfa1d6c339d144e274d6dfb530f3ea3a286d39faa5c1c935e4", bytes: 5484, mime: "text/vtt" },
    transcript: { key: "private/tools-slack_6814108e.md", sha256: "74076071564c54fe24e50a3a3a6eaf442d8c597d9aaadd6661a70a6be1fe29f9", bytes: 3838, mime: "text/markdown" },
  },
  "tools-claims-desk": {
    version: "claims-desk-20261206-v2",
    video: { key: "private/tools-claims-desk_4f7a854e.mp4", sha256: "35256d9951d8e94dc06da5e842ff60ac6c7efe1a82541ab1b6b05411dd13fcf0", bytes: 10540351, mime: "video/mp4" },
    captions: { key: "private/tools-claims-desk_35a91176.vtt", sha256: "adc224b515110b71ad4fff7dec59e062fcbd05ab64b67e03feb35a721bb8d212", bytes: 6363, mime: "text/vtt" },
    transcript: { key: "private/tools-claims-desk_446f6d1b.md", sha256: "9bf8e802b5c5e788fd0af82b0ee0194b94e2d5dd50e7a01214b309407625fd02", bytes: 4471, mime: "text/markdown" },
  },
  "tools-claims-pulse": {
    version: "claims-pulse-20261206-v1",
    video: { key: "private/tools-claims-pulse_ccbdf67f.mp4", sha256: "767887516a7ef477f4bc6978b1d2d591af89bdb72af2b1416c2f2f48d8cfca81", bytes: 15323969, mime: "video/mp4" },
    captions: { key: "private/tools-claims-pulse_ad3184b2.vtt", sha256: "b4c2ed387ffcf246cdb32c7caf4ff494f3a70f7ef69821e3fcd997a63e980cba", bytes: 8457, mime: "text/vtt" },
    transcript: { key: "private/tools-claims-pulse_55c528bf.md", sha256: "796cc981cb7a7269ba1223c167f29c850b6422d8071836eda984781cc0cf7e13", bytes: 6239, mime: "text/markdown" },
  },
};
export function validToolAsset(asset: ToolAsset) {
  return /^private\/[A-Za-z0-9_./-]+$/.test(asset.key) && !asset.key.includes("..") && !asset.key.includes("//") &&
    /^[a-f0-9]{64}$/.test(asset.sha256) && Number.isSafeInteger(asset.bytes) && asset.bytes > 0 && asset.bytes <= 250_000_000;
}

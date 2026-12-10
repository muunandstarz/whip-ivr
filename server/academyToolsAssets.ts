export type ToolAsset = { key: string; sha256: string; bytes: number; mime: "video/mp4" | "text/vtt" | "text/markdown" };
export type ToolAssetSet = { version: string; video: ToolAsset; captions: ToolAsset; transcript: ToolAsset };
/** Parent supplies final corrected PRIVATE storage keys + hashes/sizes after approval.
 * Never expose keys in the shared/client catalog. No superseded recording is linked.
 */
export const TOOL_ASSETS: Record<string, ToolAssetSet> = {
  "tools-fnol-reporting": {
    "version": "fnol-reporting-20261209-v1",
    "video": {
      "key": "private/3171af40-f449-11f1-a274-c9aa67edf078_ac94aa7f.mp4",
      "sha256": "70300c2da53f744ec2833f1f5288b3a1e17bc319b197ff22767f5cf2fdf5b4f7",
      "bytes": 20114495,
      "mime": "video/mp4"
    },
    "captions": {
      "key": "private/academy-revisions/fnol-reporting-20261209-v1/FNOL-reporting-tool_45f12cb0.vtt",
      "sha256": "72bcf25f38d9a0aa0cfed5c911e731655ddb8890613db6f58d01c800157b84e9",
      "bytes": 7920,
      "mime": "text/vtt"
    },
    "transcript": {
      "key": "private/academy-revisions/fnol-reporting-20261209-v1/FNOL-reporting-tool_ff258017.md",
      "sha256": "cc4aaad47db54643b6eac50c9cf6967c71a7d1eafdd23f9256b615c29a80ecd6",
      "bytes": 5949,
      "mime": "text/markdown"
    }
  },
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
    "version": "snapsheet-exposures-20261207-v2",
    "video": {
      "key": "private/academy-revisions/snapsheet-exposures-20261207-v2/tools-snapsheet-exposures_be18b585.mp4",
      "sha256": "fbf8d2ee0a0c3fa9b8c69ff9d21fe5349fa59851b062c0c400bacb382133e404",
      "bytes": 2797599,
      "mime": "video/mp4"
    },
    "captions": {
      "key": "private/academy-revisions/snapsheet-exposures-20261207-v2/tools-snapsheet-exposures_13d8587b.vtt",
      "sha256": "b5a0f639ff064bc1d907125c106e4124cb6c2c2cfa7ff59f3ca5a09ca41309db",
      "bytes": 2723,
      "mime": "text/vtt"
    },
    "transcript": {
      "key": "private/academy-revisions/snapsheet-exposures-20261207-v2/tools-snapsheet-exposures_46d5c1de.md",
      "sha256": "764ad6eb5c52d4c289f071631350fa415f8027c34730d9da128af0b39a006d6d",
      "bytes": 2524,
      "mime": "text/markdown"
    }
  },
  "tools-snapsheet-notes": {
    version: "snapsheet-notes-20261205-v1",
    video: { key: "private/tools-snapsheet-notes_53adfcbf.mp4", sha256: "bf12a9a99fd013dd51ba1ffb59318b4954312badd6293a1c29bd90df5a0b892d", bytes: 4134143, mime: "video/mp4" },
    captions: { key: "private/tools-snapsheet-notes_edecf396.vtt", sha256: "71e5fea31ba0e165253bf92c0c0d821917eae260cf28746bc30002a4edd61447", bytes: 2331, mime: "text/vtt" },
    transcript: { key: "private/tools-snapsheet-notes_a7b7327e.md", sha256: "d44c3255d00cc62443e38585c7c8710ff615d5ba6ce84fb117c684cf6e0d7827", bytes: 1595, mime: "text/markdown" },
  },
  "tools-snapsheet-financials": {
    "version": "snapsheet-financials-20261207-v2",
    "video": {
      "key": "private/academy-revisions/snapsheet-financials-20261207-v2/tools-snapsheet-financials_adb811b5.mp4",
      "sha256": "5eedce2c1099cadd1a5e3ec22546772ef4c9fc6e18664c57b0f0542ccc5aad33",
      "bytes": 11119535,
      "mime": "video/mp4"
    },
    "captions": {
      "key": "private/academy-revisions/snapsheet-financials-20261207-v2/tools-snapsheet-financials_476f73b2.vtt",
      "sha256": "55165dd90435384470705cd45948e379d8b29e779914dd6d1e5eb28133e0b0cb",
      "bytes": 8740,
      "mime": "text/vtt"
    },
    "transcript": {
      "key": "private/academy-revisions/snapsheet-financials-20261207-v2/tools-snapsheet-financials_a805e1ae.md",
      "sha256": "728f6bc5741cd74cd47972f8e9e61b5655a92b4291f8021f97d3c240e3a1c42e",
      "bytes": 6356,
      "mime": "text/markdown"
    }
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
    version: "claims-pulse-20261206-v2",
    video: { key: "private/tools-claims-pulse_177c70e4.mp4", sha256: "7f1d4e4c6cbfd0e5b24a4f412d9925441880f29e287c492d20f3007f09d990bb", bytes: 18733956, mime: "video/mp4" },
    captions: { key: "private/tools-claims-pulse_89387840.vtt", sha256: "3b2947b3af66f8d84d14bdaabf9740d588715963c3b2b3204fb958cfa22ef90b", bytes: 9779, mime: "text/vtt" },
    transcript: { key: "private/tools-claims-pulse_ff8940af.md", sha256: "f6f873b35aeca3a62af39139904bc0dd15088efbd2aefa4cc0b885644c5fcb03", bytes: 6970, mime: "text/markdown" },
  },
};
export function validToolAsset(asset: ToolAsset) {
  return /^private\/[A-Za-z0-9_./-]+$/.test(asset.key) && !asset.key.includes("..") && !asset.key.includes("//") &&
    /^[a-f0-9]{64}$/.test(asset.sha256) && Number.isSafeInteger(asset.bytes) && asset.bytes > 0 && asset.bytes <= 250_000_000;
}

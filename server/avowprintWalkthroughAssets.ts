import type { ToolAssetSet } from './academyToolsAssets';

/** Approved, byte-verified private media. Keys remain server-only. */
export const WALKTHROUGH_ASSETS: Record<string, ToolAssetSet> = {
  "total-loss": {
    "version": "avowprint-20261208-v1",
    "video": {
      "key": "private/avowprint-walkthroughs/20261208/Total-Loss-Walkthrough_a3bbb481.mp4",
      "sha256": "c24ec4357a9fbd6acda8f7b6b87e6969720d16e939a6310f9cc0916851435ba3",
      "bytes": 15789617,
      "mime": "video/mp4"
    },
    "captions": {
      "key": "private/avowprint-walkthroughs/20261208/Total-Loss-Walkthrough_72756da3.vtt",
      "sha256": "084991d3439c92956ef07e9c5202e2eb801e6d2ede29d6282ed14cebe1a1740b",
      "bytes": 7296,
      "mime": "text/vtt"
    },
    "transcript": {
      "key": "private/avowprint-walkthroughs/20261208/Total-Loss-Walkthrough_48ce3e85.md",
      "sha256": "af292a987c33fafa2986d9231656f950207bde714f9af2683a1cf40a3bc5a5ac",
      "bytes": 5509,
      "mime": "text/markdown"
    }
  },
  "standalone": {
    "version": "avowprint-20261208-v1",
    "video": {
      "key": "private/avowprint-walkthroughs/20261208/Standalone-AvowPrint_bb8696e2.mp4",
      "sha256": "e588691cf0092c5314073aa968eca10af1c03696ff994ec90d7330ce1f4cda45",
      "bytes": 9390308,
      "mime": "video/mp4"
    },
    "captions": {
      "key": "private/avowprint-walkthroughs/20261208/Standalone-AvowPrint_5306580c.vtt",
      "sha256": "994adf8b32a228722ca760a68574f579ed5c381b599aecb1e0be463df66a4d59",
      "bytes": 5384,
      "mime": "text/vtt"
    },
    "transcript": {
      "key": "private/avowprint-walkthroughs/20261208/Standalone-AvowPrint_8ab3430b.md",
      "sha256": "9ad05c3b337d4560008b0f5d29355a1c9154013774609f0ced61218da16ce985",
      "bytes": 4187,
      "mime": "text/markdown"
    }
  }
};

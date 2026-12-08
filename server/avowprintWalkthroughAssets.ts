import type { ToolAssetSet } from './academyToolsAssets';

/** Approved, byte-verified private media. Keys remain server-only. */
export const WALKTHROUGH_ASSETS: Record<string, ToolAssetSet> = {
  "total-loss": {
    "version": "avowprint-20261208-v2",
    "video": {
      "key": "private/avowprint-walkthroughs/20261208-v2/Total-Loss-Walkthrough_624e6226.mp4",
      "sha256": "caebe84a77272b4c3bc87fc8431be8483b3d65d7d0abc64c7c423d83ae96227c",
      "bytes": 18188455,
      "mime": "video/mp4"
    },
    "captions": {
      "key": "private/avowprint-walkthroughs/20261208-v2/Total-Loss-Walkthrough_5d12ad43.vtt",
      "sha256": "472fb5799219364377f6f4e354e1d50183a4d73419223aa157c354f20a999193",
      "bytes": 8322,
      "mime": "text/vtt"
    },
    "transcript": {
      "key": "private/avowprint-walkthroughs/20261208-v2/Total-Loss-Walkthrough_6ce7f099.md",
      "sha256": "cb5dbf7b3aa62d61ab7b53c3a6b26774eb03ee844d494a36bc3be0a5d4322950",
      "bytes": 6246,
      "mime": "text/markdown"
    }
  },
  "standalone": {
    "version": "avowprint-20261208-v2",
    "video": {
      "key": "private/avowprint-walkthroughs/20261208-v2/Standalone-AvowPrint_558aeded.mp4",
      "sha256": "969baf07bf7fbc2a70372443c5519d23188f27640b60dd91a650ad7a10fd6236",
      "bytes": 9034346,
      "mime": "video/mp4"
    },
    "captions": {
      "key": "private/avowprint-walkthroughs/20261208-v2/Standalone-AvowPrint_d85c229b.vtt",
      "sha256": "6670e1d5a7d3f0e4716bfa0fc9bb80299f5d430e31e108a600d238a1eb980bb4",
      "bytes": 4976,
      "mime": "text/vtt"
    },
    "transcript": {
      "key": "private/avowprint-walkthroughs/20261208-v2/Standalone-AvowPrint_17ed184b.md",
      "sha256": "929ee6f2dde26f6a28044e320552b1488778321955be82d72225554025c6f993",
      "bytes": 3930,
      "mime": "text/markdown"
    }
  }
};

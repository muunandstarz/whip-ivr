/** Server-only approved source assets. Never accept caller-supplied keys or URLs here. */
export const tlSettlementAssets = {
  "stationery": {
    "key": "avowprint-approved-source/v1/letter-stationery_133f4387.pdf",
    "sha256": "aceef798ca887d66b09917f655b45c770f5a7d65e774c4cf15dc45687ca99526",
    "size": 51938
  },
  "marylandPoa": {
    "key": "avowprint-approved-source/v1/maryland-vr470_3fdf3046.pdf",
    "sha256": "ea0a14d044775016b08ded76e5bb5378bf4dddbcb72f5675914588756a2d94c7",
    "size": 144735
  },
  "regularFont": {
    "key": "avowprint-approved-source/v1/LiberationSans-Regular_a8388351.ttf",
    "sha256": "4659bc0c58c5028dd488ec928d41d9265db43d9b669fc14ca8b0832daca7b144",
    "size": 410820
  },
  "boldFont": {
    "key": "avowprint-approved-source/v1/LiberationSans-Bold_6b5006eb.ttf",
    "sha256": "3973aa5054fb467dd5627245d3dc82e37bf16fe075756156a570455871351582",
    "size": 414568
  }
} as const;

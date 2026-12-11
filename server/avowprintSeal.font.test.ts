import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import sharp from "sharp";
import { PDFDocument, PDFPage } from "pdf-lib";
import type { AvowField } from "../shared/avowprint";
import { encodeAvowDrawnSignature } from "../shared/avowprintSignature";
import {
  assembleAvowCompletion,
  makeSelfIssuedAvowCertificate,
  validateAvowFieldValues,
  type AvowCompletionInput,
} from "./avowprintSeal";
import {
  AVOW_ALLURA_BYTES,
  AVOW_ALLURA_FEATURES,
  measureAvowTypedSignature,
} from "./avowprintTypedSignature";

const NOW = Date.UTC(2026, 11, 7, 17, 0, 0, 123);
const sha = (value: Uint8Array | string) =>
  createHash("sha256").update(value).digest("hex");
let key: Awaited<ReturnType<typeof makeSelfIssuedAvowCertificate>>;
let original: Buffer;
let temporary: string;
let counter = 0;
const meta = [
  "Electronically signed via AvowPrint",
  "2026-12-07 17:00:00.123 UTC",
  "ID: Wm0iX-9Z-Wm0iX-9Z-Wm0iX-9Z",
];

beforeAll(async () => {
  key = await makeSelfIssuedAvowCertificate({
    commonName: "TEST ONLY Allura appearance fixture",
    now: NOW,
  });
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  original = Buffer.from(await doc.save());
  temporary = mkdtempSync(join(tmpdir(), "avow-allura-fixture-"));
}, 30_000);
afterAll(() => {
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

function fixture(
  value: string,
  actor = value,
  width = 160.6,
  height = 15.84
): AvowCompletionInput {
  const fields: AvowField[] = [
    {
      id: "signature",
      recipientId: "synthetic-signer",
      type: "signature",
      page: 1,
      x: 10,
      y: 50,
      width: (width / 612) * 100,
      height: (height / 792) * 100,
      required: true,
      label: "NONBINDING SYNTHETIC SIGNATURE",
    },
  ];
  return {
    original,
    sourceSha256: sha(original),
    avowId: meta[2].slice(4),
    title: "NONBINDING TEST ONLY Allura appearance",
    completedAt: NOW,
    recipients: [
      {
        id: "synthetic-signer",
        name: actor,
        email: "synthetic@example.test",
        role: "signer",
        authentication: "email-link",
        authenticatedAt: NOW - 2,
        consentedAt: NOW - 1,
        signedAt: NOW,
      },
    ],
    fields,
    submissions: [
      {
        recipientId: "synthetic-signer",
        values: { signature: value },
        signedAt: NOW,
        receiptSha256: sha("SYNTHETIC immutable test-only receipt"),
      },
    ],
    events: [],
    ...key,
    trust: "self-issued",
  };
}
function preflight(input: AvowCompletionInput) {
  return validateAvowFieldValues({
    original: input.original,
    avowId: input.avowId,
    recipient: input.recipients[0],
    fields: input.fields,
    values: input.submissions[0].values,
    signedAt: NOW,
  });
}
function marks(spy: MockInstance<PDFPage["drawText"]>) {
  const start = spy.mock.calls.findIndex(
    ([value]) => value === "Certificate of Completion"
  );
  return spy.mock.calls
    .slice(0, start < 0 ? undefined : start)
    .map(([value, options]) => ({
      value,
      font: options!.font!.name,
      size: options!.size,
      x: options!.x,
      y: options!.y,
    }));
}
function save(bytes: Uint8Array) {
  const file = join(temporary, `synthetic-${counter++}.pdf`);
  writeFileSync(file, bytes);
  return file;
}
async function assertRasterInside(file: string, width: number, height: number) {
  const prefix = file.replace(/\.pdf$/, "");
  // Independent renderer, 4 pixels per PDF point. No clipping operators or
  // generated signature images are used by the production renderer.
  execFileSync("pdftoppm", [
    "-f",
    "1",
    "-singlefile",
    "-r",
    "288",
    "-png",
    file,
    prefix,
  ]);
  const { data, info } = await sharp(`${prefix}.png`)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const x1 = 612 * 0.1 * 4,
    x2 = x1 + width * 4;
  const y1 = 792 * 0.5 * 4,
    y2 = y1 + height * 4;
  let dark = 0,
    outside = 0;
  for (let y = Math.floor(y1 - 20); y < Math.ceil(y2 + 20); y++)
    for (let x = Math.floor(x1 - 20); x < Math.ceil(x2 + 20); x++) {
      const offset = (y * info.width + x) * info.channels;
      if (Math.min(data[offset], data[offset + 1], data[offset + 2]) >= 245)
        continue;
      dark++;
      // Permit only the subpixel rounding of a mathematical boundary, not ink
      // overflow. The positive 0.25 pt outer ink inset is one whole raster pixel.
      if (x + 1 < x1 || x > x2 || y + 1 < y1 || y > y2) outside++;
    }
  expect(dark).toBeGreaterThan(50);
  expect(outside).toBe(0);
}

describe("bundled Allura new-PDF signature appearance", () => {
  it("uses identical unmodified font bytes in browser and production server and includes the full license", () => {
    expect(
      AVOW_ALLURA_BYTES.equals(
        readFileSync(
          new URL(
            "../client/public/fonts/allura/Allura-Regular.ttf",
            import.meta.url
          )
        )
      )
    ).toBe(true);
    expect(sha(AVOW_ALLURA_BYTES)).toBe(
      "9c142b2e515832c0dfc4ff8b8ea18f40314943bf937b72e2b23c4661bac14cc6"
    );
    expect(
      readFileSync(new URL("./fonts/allura/OFL.txt", import.meta.url), "utf8")
    ).toBe(
      readFileSync(
        new URL("../client/public/fonts/allura/OFL.txt", import.meta.url),
        "utf8"
      )
    );
    expect(fontkit.create(AVOW_ALLURA_BYTES).postscriptName).toBe(
      "Allura-Regular"
    );
    expect(AVOW_ALLURA_FEATURES).toEqual({
      kern: false,
      liga: false,
      clig: false,
      calt: false,
    });
  });

  it.each([
    { value: "gyp JQ", actor: "gyp JQ", width: 160.6, height: 15.84 },
    {
      value: "Casey Morgan Example",
      actor: "Taylor Avery Example",
      width: 159.99999999999997,
      height: 19,
    },
    {
      value: "Casey Morgan Example",
      actor: "Taylor Avery Example",
      width: 160.6,
      height: 15.84,
    },
    {
      value: "José O’Connor-Smith",
      actor: "José O’Connor-Smith",
      width: 300,
      height: 42,
    },
    {
      value: "Alexandra Morgan Example",
      actor: "Alexandra Morgan Example",
      width: 160.6,
      height: 15.84,
    },
  ])(
    "embeds Allura and matches exact preflight/final marks without clipping: $value / $width × $height",
    async ({ value, actor, width, height }) => {
      const input = fixture(value, actor, width, height);
      const evidence = JSON.stringify(input);
      const text = vi.spyOn(PDFPage.prototype, "drawText");
      const lines = vi.spyOn(PDFPage.prototype, "drawLine");
      const images = vi.spyOn(PDFPage.prototype, "drawImage");
      let result: Awaited<ReturnType<typeof assembleAvowCompletion>>;
      try {
        await expect(preflight(input)).resolves.toBeUndefined();
        const before = marks(text);
        text.mockClear();
        result = await assembleAvowCompletion(input);
        expect(marks(text)).toEqual(before);
        const script = before.filter(m => m.font === "Allura-Regular");
        expect(script.map(m => m.value).join("")).toBe(value);
        expect(script.every(m => m.size! >= 8)).toBe(true);
        expect(
          before.filter(m => meta.includes(m.value)).map(m => m.value)
        ).toEqual(meta);
        expect(
          before
            .filter(m => meta.includes(m.value))
            .every(m => m.font !== "Allura-Regular" && m.size! >= 4)
        ).toBe(true);
        const identity = before.filter(
          m => m.font !== "Allura-Regular" && !meta.includes(m.value)
        );
        expect(identity.map(m => m.value).join("")).toBe(
          value === actor ? "" : actor
        );
        expect(identity.every(m => m.size! >= 8)).toBe(true);
        expect(lines).not.toHaveBeenCalled();
        // Only the appended completion certificate's existing wordmark is an image.
        expect(images).toHaveBeenCalledTimes(1);
        for (const mark of script) {
          const ink = measureAvowTypedSignature(mark.value);
          expect(mark.x! + ink.minX * mark.size!).toBeGreaterThanOrEqual(61.2);
          expect(mark.x! + ink.maxX * mark.size!).toBeLessThanOrEqual(
            61.2 + width + 0.001
          );
          expect(mark.y! + ink.minY * mark.size!).toBeGreaterThanOrEqual(
            396 - height - 0.001
          );
          expect(mark.y! + ink.maxY * mark.size!).toBeLessThanOrEqual(396);
        }
      } finally {
        text.mockRestore();
        lines.mockRestore();
        images.mockRestore();
      }
      expect(JSON.stringify(input)).toBe(evidence);
      const file = save(result!.bytes);
      expect(execFileSync("pdffonts", [file], { encoding: "utf8" })).toMatch(
        /Allura-Regular\S*\s+CID TrueType\s+Identity-H\s+yes\s+no\s+yes/
      );
      const extracted = execFileSync(
        "pdftotext",
        ["-raw", "-f", "1", "-l", "1", file, "-"],
        { encoding: "utf8" }
      );
      for (const line of meta) expect(extracted).toContain(line);
      expect(extracted.replace(/\s/g, "")).toContain(value.replace(/\s/g, ""));
      if (value !== actor)
        expect(extracted.replace(/\s/g, "")).toContain(
          actor.replace(/\s/g, "")
        );
      await assertRasterInside(file, width, height);
      const output = await PDFDocument.load(result!.bytes, {
        updateMetadata: false,
      });
      expect(output.getPage(0).getCropBox()).toEqual({
        x: 0,
        y: 0,
        width: 612,
        height: 792,
      });
      expect(result!.sha256).toBe(sha(result!.bytes));
      const range =
        /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(
          result!.bytes.toString("latin1")
        )!;
      expect(+range[3] + +range[4]).toBe(result!.bytes.length);
    }
  );

  it("checks fontkit coverage explicitly instead of silently encoding .notdef", async () => {
    const face = fontkit.create(AVOW_ALLURA_BYTES);
    expect(face.layout("Ж").glyphs[0].id).toBe(0);
    expect(() => measureAvowTypedSignature("Ж")).toThrow(
      /unsupported by the bundled Allura.*never silently replaced/
    );
    expect(() => measureAvowTypedSignature("\u{1f642}")).toThrow(
      /unsupported by the bundled Allura/
    );
    // Existing WinAnsi identity/source validation still applies first. V3 does
    // NOT broaden accepted names just because Allura happens to cover a glyph.
    const input = fixture("Ada Ж", "Ada Lovelace", 300, 42);
    const text = vi.spyOn(PDFPage.prototype, "drawText");
    try {
      await expect(preflight(input)).rejects.toThrow(
        /unsupported.*never silently replaced/
      );
      await expect(assembleAvowCompletion(input)).rejects.toThrow(
        /unsupported.*never silently replaced/
      );
      expect(text).not.toHaveBeenCalled();
    } finally {
      text.mockRestore();
    }
  });

  it("keeps strict initial text encoding and existing native PDF initial marks", async () => {
    const input = fixture("Ada Lovelace", "Ada Lovelace", 300, 42);
    input.fields.push({
      ...input.fields[0],
      id: "initials",
      type: "initials",
      y: 70,
      width: 10,
      height: 3,
    });
    input.submissions[0].values.initials = "AL";
    const text = vi.spyOn(PDFPage.prototype, "drawText");
    try {
      await preflight(input);
      expect(marks(text).find(m => m.value === "AL")!.font).toBe("Helvetica");
      text.mockClear();
      await assembleAvowCompletion(input);
      expect(marks(text).find(m => m.value === "AL")!.font).toBe("Helvetica");
    } finally {
      text.mockRestore();
    }
    input.submissions[0].values.initials = encodeAvowDrawnSignature([
      [
        [0, 0],
        [0.2, 0.8],
        [0.5, 0.1],
        [1, 1],
      ],
    ]);
    await expect(preflight(input)).rejects.toThrow(
      /Drawn signatures are only allowed in signature fields/
    );
  });

  it("preserves native drawn and retained legacy PNG appearances without embedding Allura", async () => {
    const drawing = encodeAvowDrawnSignature([
      [
        [0, 0],
        [0.2, 0.8],
        [0.5, 0.1],
        [1, 1],
      ],
    ]);
    const generated = await sharp({
      create: { width: 120, height: 36, channels: 4, background: "#000000" },
    })
      .png()
      .toBuffer();
    // The retained-appearance fixture deliberately includes only the strict
    // critical chunks allowed by existing validation (Sharp adds ancillary pHYs).
    const chunks = [generated.subarray(0, 8)];
    for (let offset = 8; offset < generated.length; ) {
      const end = offset + generated.readUInt32BE(offset) + 12;
      if (
        ["IHDR", "IDAT", "IEND"].includes(
          generated.toString("ascii", offset + 4, offset + 8)
        )
      )
        chunks.push(generated.subarray(offset, end));
      offset = end;
    }
    const pngBytes = Buffer.concat(chunks);
    const png = `data:image/png;base64,${pngBytes.toString("base64")}`;
    for (const value of [drawing, png]) {
      const input = fixture(value, "Ada Lovelace", 300, 60);
      const text = vi.spyOn(PDFPage.prototype, "drawText");
      const lines = vi.spyOn(PDFPage.prototype, "drawLine");
      const images = vi.spyOn(PDFPage.prototype, "drawImage");
      try {
        await preflight(input);
        const before = marks(text);
        const originalLines = lines.mock.calls.map(([options]) => options);
        const originalImages = images.mock.calls.map(([, options]) => options);
        text.mockClear();
        lines.mockClear();
        images.mockClear();
        const result = await assembleAvowCompletion(input);
        expect(marks(text)).toEqual(before);
        expect(before.every(m => m.font !== "Allura-Regular")).toBe(true);
        expect(lines.mock.calls.map(([options]) => options)).toEqual(
          originalLines
        );
        expect(
          images.mock.calls
            .slice(0, originalImages.length)
            .map(([, options]) => options)
        ).toEqual(originalImages);
        expect(lines.mock.calls.length).toBe(value === drawing ? 3 : 0);
        expect(images.mock.calls.length).toBe(value === png ? 2 : 1);
        expect(
          execFileSync("pdffonts", [save(result.bytes)], { encoding: "utf8" })
        ).not.toContain("Allura");
      } finally {
        text.mockRestore();
        lines.mockRestore();
        images.mockRestore();
      }
    }
  });

  it("still fails closed before any marks when historical name/metadata capacity or source bounds cannot fit", async () => {
    for (const input of [
      fixture("W".repeat(256)),
      fixture("Ada Lovelace", "Ada Lovelace", 149, 15.84),
      fixture("Ada Lovelace", "Ada Lovelace", 160.6, 15.4),
    ]) {
      const snapshot = JSON.stringify(input);
      const text = vi.spyOn(PDFPage.prototype, "drawText");
      try {
        await expect(preflight(input)).rejects.toThrow(
          /does not fit|needs at least 150 × 15.5/
        );
        await expect(assembleAvowCompletion(input)).rejects.toThrow(
          /does not fit|needs at least 150 × 15.5/
        );
        expect(text).not.toHaveBeenCalled();
        expect(JSON.stringify(input)).toBe(snapshot);
      } finally {
        text.mockRestore();
      }
    }
  });
});

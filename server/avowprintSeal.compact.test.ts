import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, PDFFont, PDFPage, StandardFonts } from "pdf-lib";
import type { AvowField } from "../shared/avowprint";
import { encodeAvowDrawnSignature } from "../shared/avowprintSignature";
import { measureAvowTypedSignature } from "./avowprintTypedSignature";
import {
  assembleAvowCompletion,
  makeSelfIssuedAvowCertificate,
  validateAvowFieldValues,
  type AvowCompletionInput,
} from "./avowprintSeal";

const NOW = Date.UTC(2026, 11, 7, 17, 0, 0, 123);
const WIDTH = 612,
  HEIGHT = 792;
const RECTANGLES = [
  { width: 159.99999999999997, height: 19 },
  { width: 160.6, height: 15.84 },
];
const PHRASE = "Electronically signed via AvowPrint";
const UTC = "2026-12-07 17:00:00.123 UTC";
const sha = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");
const drawing = encodeAvowDrawnSignature([
  [
    [0, 0],
    [0.1, 0.7],
    [0.4, 0.2],
    [0.7, 1],
    [1, 0.4],
  ],
  [
    [0, 0.9],
    [0.5, 0.8],
    [1, 0.9],
  ],
]);
const names = [
  { actor: "Taylor Avery Example", adopted: "Casey Morgan Example" },
  { actor: "Taylor Morgan Example", adopted: "Taylor Waverly Example" },
  { actor: "Alexandra Morgan Example", adopted: "Morgan Alexandra Example" },
];
const ids = [
  "AbCdEfGhIjKlMnOpQrStUvWx",
  "W".repeat(24),
  "mW0iX_9Z-mW0iX_9Z-mW0iX_9",
];
let key: Awaited<ReturnType<typeof makeSelfIssuedAvowCertificate>>;
let original: Buffer;
let temporary: string;
let counter = 0;

beforeAll(async () => {
  key = await makeSelfIssuedAvowCertificate({
    commonName: "TEST ONLY compact native signature seal",
    now: NOW,
  });
  temporary = mkdtempSync(join(tmpdir(), "avow-compact-native-"));
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 2; i++) {
    const page = doc.addPage([WIDTH, HEIGHT]);
    page.drawText(`SYNTHETIC NONBINDING FROZEN ORIGINAL ${i + 1}`, {
      x: 40,
      y: 740,
      font,
      size: 12,
    });
  }
  original = Buffer.from(await doc.save());
}, 30_000);
afterAll(() => {
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

function fixture(
  actor: string,
  value: string,
  avowId: string
): AvowCompletionInput {
  const fields: AvowField[] = RECTANGLES.map((r, index) => ({
    id: `signature-${index}`,
    recipientId: "synthetic-signer",
    type: "signature",
    page: index + 1,
    x: 10,
    y: 50,
    width: (r.width / WIDTH) * 100,
    height: (r.height / HEIGHT) * 100,
    required: true,
    label: "Synthetic narrow signature",
  }));
  return {
    original,
    sourceSha256: sha(original),
    avowId,
    title: "Synthetic compact signature regression",
    completedAt: NOW,
    recipients: [
      {
        id: "synthetic-signer",
        name: actor,
        email: "signer@example.test",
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
        values: Object.fromEntries(fields.map(f => [f.id, value])),
        signedAt: NOW,
        receiptSha256: sha("synthetic immutable receipt"),
      },
    ],
    events: [
      {
        type: "consented",
        occurredAt: NOW - 1,
        description: "Synthetic explicit consent.",
      },
    ],
    p12: key.p12,
    passphrase: key.passphrase,
    certificatePem: key.certificatePem,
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
function words(bytes: Buffer) {
  const path = join(temporary, `compact-${counter++}.pdf`);
  writeFileSync(path, bytes);
  const bbox = execFileSync("pdftotext", ["-bbox", path, "-"], {
    encoding: "utf8",
  });
  return Array.from(bbox.matchAll(/<page\b[^>]*>([\s\S]*?)<\/page>/g))
    .slice(0, 2)
    .map(page =>
      Array.from(
        page[1].matchAll(
          /<word xMin="([^"]+)" yMin="([^"]+)" xMax="([^"]+)" yMax="([^"]+)">([^<]*)<\/word>/g
        )
      )
        .map(w => ({ x1: +w[1], y1: +w[2], x2: +w[3], y2: +w[4], text: w[5] }))
        // Allura's global ascender/descent box is intentionally much larger than
        // a particular name's ink. Include that empty space when extracting text;
        // verify actual script ink separately instead of calling it clipping.
        .filter(w => w.y1 > HEIGHT * 0.5 - 30)
    );
}
function width(font: PDFFont, text: string, size: number) {
  return Array.from(text).reduce(
    (sum, char) => sum + font.widthOfTextAtSize(char, size),
    0
  );
}

for (const profile of names)
  for (const avowId of ids)
    for (const method of [
      "draw",
      "type-identical",
      "type-different",
    ] as const) {
      it(`fits both frozen short rectangles: ${profile.actor.length}-character actor, ${method}, ID ${ids.indexOf(avowId)}`, async () => {
        const value =
          method === "draw"
            ? drawing
            : method === "type-identical"
              ? profile.actor
              : profile.adopted;
        const input = fixture(profile.actor, value, avowId);
        const savedOriginal = Buffer.from(input.original);
        const savedEvidence = JSON.stringify({
          fields: input.fields,
          recipients: input.recipients,
          submissions: input.submissions,
          events: input.events,
        });
        await expect(preflight(input)).resolves.toBeUndefined();
        const text = vi.spyOn(PDFPage.prototype, "drawText");
        const line = vi.spyOn(PDFPage.prototype, "drawLine");
        const image = vi.spyOn(PDFPage.prototype, "drawImage");
        let result: Awaited<ReturnType<typeof assembleAvowCompletion>>;
        try {
          result = await assembleAvowCompletion(input);
          const certificateStart = text.mock.calls.findIndex(
            ([value]) => value === "Certificate of Completion"
          );
          expect(certificateStart).toBeGreaterThan(0);
          const calls = text.mock.calls.slice(0, certificateStart);
          expect(calls.length).toBeGreaterThanOrEqual(8);
          const nameCalls = calls.filter(
            ([value]) =>
              value !== PHRASE && value !== UTC && value !== `ID: ${avowId}`
          );
          const expectedNames = (
            method === "type-different"
              ? profile.adopted + profile.actor
              : profile.actor
          ).repeat(2);
          expect(nameCalls.map(([value]) => value).join("")).toBe(
            expectedNames
          );
          for (const [value, options] of calls) {
            const metadata =
              value === PHRASE || value === UTC || value === `ID: ${avowId}`;
            expect(options!.size).toBeGreaterThanOrEqual(metadata ? 4 : 8);
            if (metadata) expect(options!.size).toBeLessThanOrEqual(5);
            expect(options!.opacity ?? 1).toBe(1);
            expect(options!.rotate?.angle ?? 0).toBe(0);
          }
          const scriptCalls = calls.filter(
            ([, options]) => options!.font!.name === "Allura-Regular"
          );
          expect(scriptCalls.length > 0).toBe(method !== "draw");
          let appearancePage = -1;
          const callPages = calls.map(([value]) => {
            if (value === PHRASE) appearancePage++;
            return appearancePage;
          });
          const inkBoxes = calls.map(([value, options]) => {
            const size = options!.size!,
              font = options!.font!;
            if (font.name === "Allura-Regular") {
              const m = measureAvowTypedSignature(value);
              return {
                x1: options!.x! + m.minX * size,
                x2: options!.x! + m.maxX * size,
                y1: options!.y! + m.minY * size,
                y2: options!.y! + m.maxY * size,
              };
            }
            return {
              x1: options!.x!,
              x2: options!.x! + width(font, value, size),
              y1:
                options!.y! +
                font.heightAtSize(size, { descender: false }) -
                font.heightAtSize(size),
              y2: options!.y! + font.heightAtSize(size, { descender: false }),
            };
          });
          inkBoxes.forEach((ink, index) => {
            const r = RECTANGLES[callPages[index]];
            expect(ink.x1).toBeGreaterThanOrEqual(WIDTH * 0.1 - 0.001);
            expect(ink.x2).toBeLessThanOrEqual(WIDTH * 0.1 + r.width + 0.001);
            expect(ink.y1).toBeGreaterThanOrEqual(
              HEIGHT * 0.5 - r.height - 0.001
            );
            expect(ink.y2).toBeLessThanOrEqual(HEIGHT * 0.5 + 0.001);
            if (calls[index][1]!.font!.name === "Allura-Regular") {
              inkBoxes.forEach((other, otherIndex) => {
                if (
                  index === otherIndex ||
                  callPages[index] !== callPages[otherIndex]
                )
                  return;
                expect(
                  Math.min(ink.x2, other.x2) - Math.max(ink.x1, other.x1) >
                    0.001 &&
                    Math.min(ink.y2, other.y2) - Math.max(ink.y1, other.y1) >
                      0.001
                ).toBe(false);
              });
            }
          });
          // Only the appended certificate header uses an image. Human stamps
          // remain native text/vector marks in their unchanged source rectangles.
          expect(image).toHaveBeenCalledTimes(result.pages - 2);
          image.mock.calls.forEach(([, options]) => {
            expect(options!.x).toBe(42);
            expect(options!.y).toBe(742);
            expect(options!.width).toBe(170);
          });
          expect(line).toHaveBeenCalledTimes(method === "draw" ? 12 : 0);
          if (method === "draw") {
            line.mock.calls.forEach(([options], index) => {
              const rectangle = RECTANGLES[Math.floor(index / 6)];
              for (const point of [options.start!, options.end!]) {
                expect(point.x - options.thickness! / 2).toBeGreaterThanOrEqual(
                  WIDTH * 0.1
                );
                expect(point.x + options.thickness! / 2).toBeLessThanOrEqual(
                  WIDTH * 0.1 + rectangle.width
                );
                expect(point.y - options.thickness! / 2).toBeGreaterThanOrEqual(
                  HEIGHT * 0.5 - rectangle.height
                );
                expect(point.y + options.thickness! / 2).toBeLessThanOrEqual(
                  HEIGHT * 0.5
                );
              }
            });
          }
        } finally {
          text.mockRestore();
          line.mockRestore();
          image.mockRestore();
        }
        const extracted = words(result!.bytes);
        expect(extracted).toHaveLength(2);
        extracted.forEach((pageWords, index) => {
          const r = RECTANGLES[index];
          const sorted = [...pageWords].sort((a, b) =>
            Math.abs(a.y1 - b.y1) > 0.3 ? a.y1 - b.y1 : a.x1 - b.x1
          );
          const allText = sorted.map(w => w.text).join(" ");
          expect(allText).toContain(PHRASE);
          expect(allText).toContain(UTC);
          expect(allText).toContain(`ID: ${avowId}`);
          // Search the left column independently so interleaved metadata reading
          // order cannot conceal missing or clipped name text.
          const metadataX = Math.min(
            ...pageWords.filter(w => w.text === "Electronically").map(w => w.x1)
          );
          const left = sorted
            .filter(w => w.x1 < metadataX - 0.05)
            .map(w => w.text)
            .join("");
          const expectedNames =
            method === "type-different"
              ? profile.adopted + profile.actor
              : profile.actor;
          expect(left).toBe(expectedNames.replace(/ /g, ""));
          // Standard native text boxes remain authoritative for the drawn branch.
          // Cursive's global font metrics include substantial empty space; its
          // actual glyph bounds above, and raster tests, cover typed no-clipping.
          if (method !== "draw") return;
          for (const w of pageWords) {
            expect(w.x1).toBeGreaterThanOrEqual(WIDTH * 0.1 - 0.01);
            expect(w.x2).toBeLessThanOrEqual(WIDTH * 0.1 + r.width + 0.01);
            expect(w.y1).toBeGreaterThanOrEqual(HEIGHT * 0.5 - 0.01);
            expect(w.y2).toBeLessThanOrEqual(HEIGHT * 0.5 + r.height + 0.01);
          }
          // No two separate words overlap in both dimensions. This checks the
          // tight two-name fallback as well as the metadata/name column boundary.
          for (let i = 0; i < pageWords.length; i++)
            for (const b of pageWords.slice(i + 1)) {
              const a = pageWords[i];
              expect(
                Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 0.05 &&
                  Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 0.05
              ).toBe(false);
            }
        });
        expect(Buffer.from(input.original).equals(savedOriginal)).toBe(true);
        expect(input.sourceSha256).toBe(sha(savedOriginal));
        expect(
          JSON.stringify({
            fields: input.fields,
            recipients: input.recipients,
            submissions: input.submissions,
            events: input.events,
          })
        ).toBe(savedEvidence);
        const doc = await PDFDocument.load(result!.bytes, {
          updateMetadata: false,
        });
        for (const page of doc.getPages().slice(0, 2)) {
          expect(page.getCropBox()).toEqual({
            x: 0,
            y: 0,
            width: WIDTH,
            height: HEIGHT,
          });
          expect(page.getMediaBox()).toEqual({
            x: 0,
            y: 0,
            width: WIDTH,
            height: HEIGHT,
          });
          expect(page.getRotation().angle).toBe(0);
        }
      });
    }

describe("compact fallback safeguards", () => {
  it("retains historical metadata font, sizes, spacing and coordinates while using bounded Allura for a typed name", async () => {
    const input = fixture(
      "Ada Lovelace",
      "Ada Lovelace",
      "AVOW-1234567890ABCDEF"
    );
    const text = vi.spyOn(PDFPage.prototype, "drawText");
    const embed = vi.spyOn(PDFDocument.prototype, "embedFont");
    try {
      await preflight(input);
      expect(embed.mock.calls[0][0]).toBe(StandardFonts.Helvetica);
      expect(
        embed.mock.calls.filter(([font]) => font instanceof Uint8Array)
      ).toHaveLength(1);
      expect(text).toHaveBeenCalledTimes(8);
      for (let index = 0; index < 2; index++) {
        const calls = text.mock.calls.slice(index * 4, index * 4 + 4);
        const rectangle = RECTANGLES[index];
        const font = calls[0][1]!.font!;
        const meta = [PHRASE, UTC, `ID: ${input.avowId}`];
        const metadataWidth = Math.max(...meta.map(s => width(font, s, 5)));
        calls.slice(0, 3).forEach(([value, options], i) => {
          expect(value).toBe(meta[i]);
          expect(options!.size).toBe(5);
          expect(options!.font!.name).toBe("Helvetica");
          expect(options!.x).toBeCloseTo(
            WIDTH * 0.1 + rectangle.width - metadataWidth - 0.5,
            10
          );
          expect(options!.y).toBeCloseTo(
            HEIGHT * 0.5 -
              0.5 -
              font.heightAtSize(5, { descender: false }) -
              i * 4.9,
            10
          );
        });
        expect(calls[3][0]).toBe("Ada Lovelace");
        expect(calls[3][1]!.size).toBeGreaterThanOrEqual(8);
        expect(calls[3][1]!.font!.name).toBe("Allura-Regular");
        expect(calls[3][1]!.x).toBeCloseTo(WIDTH * 0.1 + 0.5, 10);
        const ink = measureAvowTypedSignature("Ada Lovelace");
        expect(calls[3][1]!.y).toBeCloseTo(
          HEIGHT * 0.5 - 0.25 - ink.maxY * calls[3][1]!.size!,
          10
        );
      }
    } finally {
      text.mockRestore();
      embed.mockRestore();
    }
  });

  for (const impossible of ["name", "id"] as const)
    it(`fails clearly on impossible ${impossible} without emitting signature marks or changing evidence`, async () => {
      const actor = impossible === "name" ? "W".repeat(256) : names[0].actor;
      const input = fixture(
        actor,
        actor,
        impossible === "id" ? "W".repeat(128) : ids[0]
      );
      const snapshot = JSON.stringify(input);
      const text = vi.spyOn(PDFPage.prototype, "drawText");
      try {
        await expect(preflight(input)).rejects.toThrow(
          /does not fit.*8 pt.*4 pt minimum/
        );
        expect(text).not.toHaveBeenCalled();
      } finally {
        text.mockRestore();
      }
      await expect(assembleAvowCompletion(input)).rejects.toThrow(
        /does not fit.*nothing was clipped or truncated/
      );
      expect(JSON.stringify(input)).toBe(snapshot);
    });
});

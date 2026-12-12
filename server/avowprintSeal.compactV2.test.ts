import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { PDFDocument, PDFPage } from "pdf-lib";
import { AVOW_CONSENT } from "../shared/avowprintNative";
import { AVOW_DRAWN_ASPECT, encodeAvowDrawnSignature } from "../shared/avowprintSignature";
import { measureAvowTypedSignature, planAvowCompactTypedSignature } from "./avowprintTypedSignature";
import {
  assembleAvowCompletion,
  makeSelfIssuedAvowCertificate,
  reserveAvowCompletionPages,
  validateAvowFieldValues,
  type AvowCompletionInput,
} from "./avowprintSeal";

const NOW = Date.UTC(2026, 11, 12, 4, 0, 0, 123);
const sha = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const AUTHORITY = "Alexandria Catherine Jasmine-Lane Acosta-Montgomery Worthington-Smythe";
const drawing = encodeAvowDrawnSignature([
  [[0, 0], [0.1, 0.7], [0.4, 0.2], [0.7, 1], [1, 0.4]],
  [[0, 0.9], [0.5, 0.8], [1, 0.9]],
]);
let key: Awaited<ReturnType<typeof makeSelfIssuedAvowCertificate>>;
let temporary: string;
let counter = 0;

beforeAll(async () => {
  key = await makeSelfIssuedAvowCertificate({ commonName: "TEST ONLY compact-v2 ephemeral fixture", now: NOW });
  temporary = mkdtempSync(join(tmpdir(), "avow-compact-v2-"));
}, 30_000);
afterAll(() => { if (temporary) rmSync(temporary, { recursive: true, force: true }); });

async function fixture(value = "Jasmine Lane Acosta", width = 60, height = 12, crop = false): Promise<AvowCompletionInput> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 595]);
  if (crop) page.setCropBox(30, 40, 300, 400);
  const box = page.getCropBox();
  const original = Buffer.from(await doc.save());
  return {
    original, sourceSha256: sha(original), avowId: "AP0123456789012345678901", title: "SYNTHETIC NONBINDING compact signature",
    completedAt: NOW, signatureAppearance: "compact-v2",
    consent: { version: "2026-12-07-v1", text: AVOW_CONSENT, sha256: sha(AVOW_CONSENT) },
    recipients: [{ id: "signer", name: AUTHORITY, email: "synthetic@example.test", role: "signer", authentication: "email-link", authenticatedAt: NOW - 2, consentedAt: NOW - 1, signedAt: NOW }],
    fields: [{ id: "compact-signature", recipientId: "signer", type: "signature", page: 1, x: 10, y: 50, width: width / box.width * 100, height: height / box.height * 100, required: true, label: "Test signature" }],
    submissions: [{ recipientId: "signer", values: { "compact-signature": value }, signedAt: NOW, receiptSha256: sha("synthetic immutable receipt") }],
    events: [], ...key, trust: "self-issued",
  };
}
function preflight(input: AvowCompletionInput) {
  return validateAvowFieldValues({
    original: input.original, avowId: input.avowId, signatureAppearance: input.signatureAppearance, consent: input.consent,
    recipient: input.recipients[0], fields: input.fields, values: input.submissions[0].values, signedAt: NOW,
  });
}
function file(bytes: Uint8Array) {
  const path = join(temporary, `compact-${counter++}.pdf`);
  writeFileSync(path, bytes);
  return path;
}
function extract(path: string, args: string[] = []) {
  return execFileSync("pdftotext", [...args, path, "-"], { encoding: "utf8" });
}
function marks(text: MockInstance<PDFPage["drawText"]>) {
  const firstCertificate = text.mock.calls.findIndex(([value]) => value === "Certificate of Completion");
  return text.mock.calls.slice(0, firstCertificate < 0 ? undefined : firstCertificate).map(([value, options]) => ({
    value, x: options!.x!, y: options!.y!, size: options!.size!, font: options!.font!.name,
  }));
}
async function rasterInside(path: string, width: number, height: number, crop: boolean) {
  const prefix = path.replace(/\.pdf$/, "");
  execFileSync("pdftoppm", ["-cropbox", "-f", "1", "-singlefile", "-r", "288", "-png", path, prefix], { stdio: "pipe" });
  const { data, info } = await sharp(`${prefix}.png`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const pageWidth = crop ? 300 : 420, pageHeight = crop ? 400 : 595;
  const x1 = pageWidth * 0.1 * 4, x2 = x1 + width * 4;
  const y1 = pageHeight * 0.5 * 4, y2 = y1 + height * 4;
  let dark = 0, outside = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const offset = (y * info.width + x) * info.channels;
    if (Math.min(data[offset], data[offset + 1], data[offset + 2]) >= 245) continue;
    dark++;
    if (x + 1 < x1 || x > x2 || y + 1 < y1 || y > y2) outside++;
  }
  expect(dark).toBeGreaterThan(50);
  expect(outside).toBe(0);
}

describe("explicit compact-v2 mark-only native appearance", () => {
  it.each([
    { value: "Jasmine Lane Acosta", width: 60, height: 12, crop: false },
    { value: "JasmineLaneAcosta", width: 60, height: 12, crop: true },
    { value: "Jasmine-Lane Acosta", width: 60, height: 12, crop: false },
    { value: "Jasmine Lane Acosta-Montgomery", width: 90, height: 12, crop: false },
    { value: "Alexandria-Montgomery Worthington-Smythe", width: 120, height: 20, crop: false },
    { value: "gyp JQ", width: 60, height: 12, crop: false },
  ])("fits complete natural Allura ink at $width × $height: $value", async ({ value, width, height, crop }) => {
    const input = await fixture(value, width, height, crop);
    const frozen = JSON.stringify(input);
    const text = vi.spyOn(PDFPage.prototype, "drawText");
    let result: Awaited<ReturnType<typeof assembleAvowCompletion>>;
    try {
      await expect(preflight(input)).resolves.toBeUndefined();
      const before = marks(text);
      expect(before).toHaveLength(1);
      expect(before[0]).toMatchObject({ value, font: "Allura-Regular" });
      expect(before[0].size).toBeGreaterThanOrEqual(6);
      const cropBox = (await PDFDocument.load(input.original)).getPage(0).getCropBox();
      const mark = before[0], metrics = measureAvowTypedSignature(value);
      const left = cropBox.x + cropBox.width * 0.1, top = cropBox.y + cropBox.height * 0.5;
      expect(mark.x + metrics.minX * mark.size).toBeGreaterThanOrEqual(left);
      expect(mark.x + metrics.maxX * mark.size).toBeLessThanOrEqual(left + width + 1e-9);
      expect(mark.y + metrics.minY * mark.size).toBeGreaterThanOrEqual(top - height);
      expect(mark.y + metrics.maxY * mark.size).toBeLessThanOrEqual(top);
      text.mockClear();
      result = await assembleAvowCompletion(input);
      expect(marks(text)).toEqual(before);
    } finally { text.mockRestore(); }
    expect(JSON.stringify(input)).toBe(frozen);
    const path = file(result!.bytes);
    const sourceText = extract(path, ["-raw", "-f", "1", "-l", "1"]);
    expect(sourceText.replace(/\s/g, "")).toBe(value.replace(/\s/g, ""));
    expect(sourceText).not.toContain("Electronically signed");
    expect(sourceText).not.toContain(input.avowId);
    const certificate = extract(path, ["-raw", "-f", "2"]).replace(/\s+/g, " ");
    for (const detail of [AUTHORITY, "synthetic@example.test", input.avowId, input.sourceSha256, "compact-v2", "Signature field: compact-signature | Page: 1", "Frozen rectangle (% of page CropBox, top-left origin)", `width=${input.fields[0].width}`, "Adopted mark kind: typed signature.", `Complete adopted typed mark: ${value}`, "2026-12-12 04:00:00.123 UTC", AVOW_CONSENT, input.consent!.sha256, input.submissions[0].receiptSha256])
      expect(certificate).toContain(detail);
    const range = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(result!.bytes.toString("latin1"))!;
    expect(+range[3] + +range[4]).toBe(result!.bytes.length);
    await rasterInside(path, width, height, crop);
  });

  it.each([[60, 12], [90, 12], [120, 20]])("fits full drawn ink uniformly at %s × %s without an inline name column", async (width, height) => {
    const input = await fixture(drawing, width, height);
    const text = vi.spyOn(PDFPage.prototype, "drawText"), lines = vi.spyOn(PDFPage.prototype, "drawLine");
    let result: Awaited<ReturnType<typeof assembleAvowCompletion>>;
    try {
      await preflight(input);
      expect(marks(text)).toEqual([]);
      const before = structuredClone(lines.mock.calls.map(([options]) => options));
      expect(before).toHaveLength(6);
      text.mockClear(); lines.mockClear();
      result = await assembleAvowCompletion(input);
      expect(marks(text)).toEqual([]);
      expect(lines.mock.calls.map(([options]) => options)).toEqual(before);
      // Uniform ink geometry preserves the canonical drawing pad's aspect.
      const xs = before.flatMap(line => [line.start!.x, line.end!.x]);
      const ys = before.flatMap(line => [line.start!.y, line.end!.y]);
      expect((Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys))).toBeCloseTo(AVOW_DRAWN_ASPECT, 10);
    } finally { text.mockRestore(); lines.mockRestore(); }
    const path = file(result!.bytes), certificate = extract(path, ["-f", "2"]).replace(/\s+/g, " ");
    expect(extract(path, ["-f", "1", "-l", "1"]).trim()).toBe("");
    expect(certificate).toContain(AUTHORITY);
    expect(certificate).toContain("hand-drawn vector ink");
    expect(certificate).toContain(sha(drawing));
    expect(certificate).not.toContain("avow-draw:");
    await rasterInside(path, width, height, false);
  });

  it("uses the new 6 pt floor rather than the old 8 pt metadata-capacity floor", () => {
    const value = "Jasmine Lane Acosta-Montgomery";
    const plan = planAvowCompactTypedSignature({ value, width: 90, height: 12, fieldId: "test" });
    expect(plan.size).toBeGreaterThanOrEqual(6);
    expect(plan.size).toBeLessThan(8);
  });

  it.each([
    { value: "W".repeat(256), pattern: /6 pt.*shorter supported signature mark.*larger box/ },
    { value: "Ada Ж", pattern: /unsupported by the bundled Allura/ },
    { value: "A\u0301", pattern: /positioning unsupported/ },
  ])("rejects impossible or unsupported complete mark before retention: $value", async ({ value, pattern }) => {
    const input = await fixture(value);
    const frozen = JSON.stringify(input);
    await expect(preflight(input)).rejects.toThrow(pattern);
    await expect(assembleAvowCompletion(input)).rejects.toThrow(pattern);
    expect(JSON.stringify(input)).toBe(frozen);
  });

  it.each([[59.99, 12], [60, 11.99]])("rejects actual frozen geometry %s × %s instead of silently resizing", async (width, height) => {
    const input = await fixture("Ada", width, height, true), frozen = JSON.stringify(input);
    await expect(preflight(input)).rejects.toThrow(/at least 60 by 12 PDF points/);
    await expect(assembleAvowCompletion(input)).rejects.toThrow(/at least 60 by 12 PDF points/);
    expect(JSON.stringify(input)).toBe(frozen);
  });

  it.each(["compact-v3", "legacy", "", null])("fails closed on unrecognized policy %s in preflight, final assembly and reservation", async policy => {
    const input = await fixture();
    (input as any).signatureAppearance = policy;
    await expect(preflight(input)).rejects.toThrow(/Unsupported signature appearance policy/);
    await expect(assembleAvowCompletion(input)).rejects.toThrow(/Unsupported signature appearance policy/);
    await expect(reserveAvowCompletionPages(input)).rejects.toThrow(/Unsupported signature appearance policy/);
  });

  it("does not reinterpret a historical missing policy as compact even for a 60 × 12 box", async () => {
    const input = await fixture(); delete input.signatureAppearance;
    await expect(preflight(input)).rejects.toThrow(/at least 150 × 15.5/);
    await expect(assembleAvowCompletion(input)).rejects.toThrow(/at least 150 × 15.5/);
  });

  it("reserves conservative certificate continuations for every future complete mark rather than empty values", async () => {
    const input = await fixture("W".repeat(256));
    input.fields = Array.from({ length: 200 }, (_, index) => ({ ...input.fields[0], id: `signature-${index}`, page: index + 1 }));
    const legacy = await reserveAvowCompletionPages({ ...input, signatureAppearance: undefined });
    const compact = await reserveAvowCompletionPages(input);
    expect(compact).toBeGreaterThan(legacy + 30);
    expect(compact).toBeLessThan(200);
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash, X509Certificate } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFPage,
  PDFRef,
  PDFString,
  StandardFonts,
  degrees,
} from "pdf-lib";
import { SignPdf } from "@signpdf/signpdf";
import sharp from "sharp";
import {
  encodeAvowDrawnSignature,
  AVOW_DRAWN_SIGNATURE_PREFIX,
} from "../shared/avowprintSignature";
import {
  assembleAvowCompletion,
  makeSelfIssuedAvowCertificate,
  validateAvowFieldValues,
  validateAvowSignablePdf,
  type AvowCompletionInput,
} from "./avowprintSeal";
import type { AvowField } from "../shared/avowprint";
import { AVOWPRINT_WORDMARK_PNG_BASE64 } from "./avowprintBrandAsset";

const NOW = Date.UTC(2026, 11, 7, 17, 0, 0, 123);
const sha = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");
let key: Awaited<ReturnType<typeof makeSelfIssuedAvowCertificate>>;
let temporary: string;
let fileCounter = 0;

beforeAll(async () => {
  // Test-only ephemeral key material; never committed or persisted outside tmp.
  key = await makeSelfIssuedAvowCertificate({
    commonName: "TEST ONLY AvowPrint ephemeral seal",
    now: NOW,
  });
  temporary = mkdtempSync(join(tmpdir(), "avow-seal-test-"));
}, 30_000);
afterAll(() => {
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

async function original(
  options: {
    pages?: number;
    crop?: boolean;
    rotate?: boolean;
    compressed?: boolean;
    setup?: (doc: PDFDocument) => void;
  } = {}
) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < (options.pages ?? 1); i++) {
    const page = doc.addPage([612, 792]);
    page.drawText(`SYNTHETIC frozen original page ${i + 1}`, {
      x: 54,
      y: 740,
      font,
      size: 12,
    });
    if (options.crop) {
      page.setMediaBox(-20, -30, 700, 900);
      page.setCropBox(30, 40, 500, 700);
    }
    if (options.rotate) page.setRotation(degrees(90));
  }
  options.setup?.(doc);
  return Buffer.from(
    await doc.save({ useObjectStreams: options.compressed ?? true })
  );
}
const field = (overrides: Partial<AvowField> = {}): AvowField => ({
  id: "signature",
  recipientId: "recipient-1",
  type: "signature",
  page: 1,
  x: 10,
  y: 20,
  width: 65,
  height: 12,
  required: true,
  label: "Owner signature",
  ...overrides,
});
async function fixture(
  options: Parameters<typeof original>[0] = {}
): Promise<AvowCompletionInput> {
  const bytes = await original(options);
  return {
    original: bytes,
    sourceSha256: sha(bytes),
    avowId: "AVOW-1234567890ABCDEF",
    title: "Synthetic agreement",
    completedAt: NOW,
    recipients: [
      {
        id: "recipient-1",
        name: "Ada Lovelace",
        email: "ada@example.test",
        role: "signer",
        authentication: "email",
        authenticatedAt: NOW - 3000,
        consentedAt: NOW - 2000,
        signedAt: NOW - 1000,
        ip: "192.0.2.10",
        timeZone: "America/New_York",
      },
    ],
    fields: [field()],
    submissions: [
      {
        recipientId: "recipient-1",
        values: { signature: "Ada Lovelace" },
        signedAt: NOW - 1000,
        receiptSha256: sha("synthetic immutable receipt"),
      },
    ],
    events: [
      {
        type: "consented",
        occurredAt: NOW - 2000,
        description: "Explicit electronic signature consent recorded.",
      },
    ],
    p12: key.p12,
    passphrase: key.passphrase,
    certificatePem: key.certificatePem,
    trust: "self-issued",
  };
}

/** Independent verifier: enforce exact PDF ByteRange envelope, then ask the
 * OpenSSL CMS implementation to verify the detached signature and signed bytes.
 * The EOF check is essential: CMS alone cannot detect data OUTSIDE ByteRange.
 * -noverify bypasses issuer trust only, NOT digest/signature verification.
 */
function externalVerify(bytes: Buffer, requireWholeArtifact = true): boolean {
  const match = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(
    bytes.toString("latin1")
  );
  if (!match) return false;
  const [start, firstLength, secondStart, secondLength] = match
    .slice(1)
    .map(Number);
  if (
    start !== 0 ||
    firstLength <= 0 ||
    secondStart <= firstLength ||
    secondLength <= 0 ||
    secondStart + secondLength > bytes.length
  )
    return false;
  if (requireWholeArtifact && secondStart + secondLength !== bytes.length)
    return false;
  const excluded = bytes.subarray(firstLength, secondStart).toString("ascii");
  if (!/^<[a-fA-F0-9]+>$/.test(excluded)) return false;
  const padded = Buffer.from(excluded.slice(1, -1), "hex");
  // Parse DER sequence length; don't strip trailing zero bytes from real DER.
  if (padded[0] !== 0x30) return false;
  let headerLength = 2,
    contentLength = padded[1];
  if (contentLength & 0x80) {
    const octets = contentLength & 0x7f;
    if (!octets || octets > 4) return false;
    headerLength += octets;
    contentLength = 0;
    for (let i = 0; i < octets; i++)
      contentLength = contentLength * 256 + padded[2 + i];
  }
  const prefix = join(temporary, `verify-${fileCounter++}`);
  writeFileSync(
    `${prefix}.der`,
    padded.subarray(0, headerLength + contentLength)
  );
  writeFileSync(
    `${prefix}.bin`,
    Buffer.concat([
      bytes.subarray(0, firstLength),
      bytes.subarray(secondStart, secondStart + secondLength),
    ])
  );
  try {
    execFileSync(
      "openssl",
      [
        "cms",
        "-verify",
        "-binary",
        "-inform",
        "DER",
        "-in",
        `${prefix}.der`,
        "-content",
        `${prefix}.bin`,
        "-noverify",
        "-out",
        `${prefix}.verified`,
      ],
      { stdio: "pipe" }
    );
    return true;
  } catch {
    return false;
  }
}
function extract(bytes: Buffer, args: string[] = []) {
  const path = join(temporary, `text-${fileCounter++}.pdf`);
  writeFileSync(path, bytes);
  return execFileSync("pdftotext", [...args, path, "-"], { encoding: "utf8" });
}

function crc32(bytes: Buffer) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, content: Buffer) {
  const header = Buffer.alloc(4);
  header.writeUInt32BE(content.length);
  const payload = Buffer.concat([Buffer.from(type), content]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(payload));
  return Buffer.concat([header, payload, crc]);
}
function png(
  options: {
    width?: number;
    height?: number;
    trailer?: boolean;
    badCrc?: boolean;
  } = {}
) {
  const width = options.width ?? 80,
    height = options.height ?? 20;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const scanlines = Buffer.alloc((width * 4 + 1) * height, 0xff);
  for (let row = 0; row < height; row++) {
    scanlines[row * (width * 4 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const pos = row * (width * 4 + 1) + 1 + x * 4;
      scanlines[pos] = 0;
      scanlines[pos + 1] = 0;
      scanlines[pos + 2] = 0;
    }
  }
  const bytes = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(scanlines)),
    pngChunk("IEND", Buffer.alloc(0)),
    ...(options.trailer ? [Buffer.from("polyglot")] : []),
  ]);
  if (options.badCrc) bytes[29] ^= 1;
  return `data:image/png;base64,${bytes.toString("base64")}`;
}

describe("AvowPrint organizational final seal", () => {
  it("seals real handwritten vector ink once, preserves earlier typed appearance and verifies whole artifact integrity", async () => {
    const input = await fixture();
    input.recipients.push({
      ...input.recipients[0],
      id: "drawn-signer",
      name: "Grace Hopper",
      email: "grace@example.test",
    });
    input.fields.push(
      field({ id: "drawn", recipientId: "drawn-signer", y: 40 })
    );
    input.submissions.push({
      recipientId: "drawn-signer",
      values: { drawn: "Grace Hopper" },
      signedAt: NOW - 1000,
      receiptSha256: sha("synthetic drawn receipt"),
    });
    const typed = await assembleAvowCompletion(input);
    const drawing = encodeAvowDrawnSignature([
      [
        [0.06, 0.7],
        [0.12, 0.1],
        [0.23, 0.8],
        [0.31, 0.25],
        [0.39, 0.67],
        [0.52, 0.33],
        [0.64, 0.6],
        [0.83, 0.35],
      ],
      [
        [0.16, 0.87],
        [0.4, 0.84],
        [0.65, 0.83],
        [0.9, 0.78],
      ],
    ]);
    input.submissions[1].values.drawn = drawing;
    const savedSource = Buffer.from(input.original),
      savedEntries = JSON.stringify(input.submissions);
    const lines = vi.spyOn(
      (await import("pdf-lib")).PDFPage.prototype,
      "drawLine"
    );
    const save = vi.spyOn(PDFDocument.prototype, "save"),
      sign = vi.spyOn(SignPdf.prototype, "sign");
    let result: Awaited<ReturnType<typeof assembleAvowCompletion>>;
    try {
      result = await assembleAvowCompletion(input);
      expect(lines).toHaveBeenCalledTimes(10);
      expect(lines.mock.invocationCallOrder.at(-1)).toBeLessThan(
        save.mock.invocationCallOrder[0]
      );
      expect(save).toHaveBeenCalledTimes(1);
      expect(sign).toHaveBeenCalledTimes(1);
      expect(save.mock.invocationCallOrder[0]).toBeLessThan(
        sign.mock.invocationCallOrder[0]
      );
      expect(result.bytes).toBe(await sign.mock.results[0].value);
      for (const [line] of lines.mock.calls)
        for (const point of [line.start, line.end]) {
          expect(point!.x).toBeGreaterThan(61.2);
          expect(point!.x).toBeLessThan(61.2 + 250);
          expect(point!.y).toBeGreaterThan(792 * 0.6 - 25);
          expect(point!.y).toBeLessThan(792 * 0.6);
        }
    } finally {
      lines.mockRestore();
      save.mockRestore();
      sign.mockRestore();
    }
    expect(Buffer.from(input.original).equals(savedSource)).toBe(true);
    expect(JSON.stringify(input.submissions)).toBe(savedEntries);
    expect(input.sourceSha256).toBe(sha(savedSource));
    expect(externalVerify(result!.bytes)).toBe(true);
    expect(result!.sha256).toBe(sha(result!.bytes));
    const content = extract(result!.bytes);
    expect(content).toContain("Ada Lovelace");
    expect(content).toContain("Grace Hopper");
    expect(content.match(/Electronically signed via AvowPrint/g)).toHaveLength(
      2
    );
    expect(content).toContain(input.sourceSha256);
    expect(content).toContain("Certificate of Completion");
    expect(content).not.toContain("avow-draw:");
    expect(content).not.toContain(drawing.slice(13));
    const loaded = await PDFDocument.load(result!.bytes, {
      updateMetadata: false,
    });
    const certification = loaded.catalog
      .lookup(PDFName.of("Perms"), PDFDict)
      .lookup(PDFName.of("DocMDP"), PDFDict);
    expect(
      certification
        .lookup(PDFName.of("Reference"), PDFArray)
        .lookup(0, PDFDict)
        .lookup(PDFName.of("TransformParams"), PDFDict)
        .lookup(PDFName.of("P"), PDFNumber)
        .asNumber()
    ).toBe(1);
    expect(loaded.getForm().getFields()).toHaveLength(1);
    const raster = async (bytes: Buffer, label: string) => {
      const path = join(temporary, label);
      writeFileSync(`${path}.pdf`, bytes);
      execFileSync(
        "pdftoppm",
        [
          "-r",
          "72",
          "-f",
          "1",
          "-l",
          "1",
          "-singlefile",
          "-png",
          `${path}.pdf`,
          path,
        ],
        { stdio: "pipe" }
      );
      return readFileSync(`${path}.png`);
    };
    const typedPng = await raster(typed.bytes, "typed-before-drawn"),
      drawnPng = await raster(result!.bytes, "actual-vector-ink");
    // Earlier recipient's visible signature region is pixel-identical.
    const earlier = { left: 61, top: 158, width: 399, height: 96 };
    expect(
      (await sharp(typedPng).extract(earlier).raw().toBuffer()).equals(
        await sharp(drawnPng).extract(earlier).raw().toBuffer()
      )
    ).toBe(true);
    const ink = await sharp(drawnPng)
      .extract({ left: 62, top: 318, width: 200, height: 22 })
      .removeAlpha()
      .raw()
      .toBuffer();
    expect(Array.from(ink).filter(value => value < 100).length).toBeGreaterThan(
      100
    );
    const changed = Buffer.from(result!.bytes);
    const marker = changed.indexOf(
      "Organizational seal of completed AvowPrint records"
    );
    expect(marker).toBeGreaterThan(0);
    changed[marker] ^= 1;
    expect(externalVerify(changed)).toBe(false);
    expect(
      externalVerify(
        Buffer.concat([result!.bytes, Buffer.from("\n% appended edit")])
      )
    ).toBe(false);
  });

  it("preflights valid drawn strokes and rejects invalid encodings or encodings in non-signature fields", async () => {
    const input = await fixture();
    const preflight = () =>
      validateAvowFieldValues({
        original: input.original,
        avowId: input.avowId,
        recipient: input.recipients[0],
        fields: input.fields,
        values: input.submissions[0].values,
        signedAt: input.submissions[0].signedAt,
      });
    input.submissions[0].values.signature = encodeAvowDrawnSignature([
      [
        [0.1, 0.6],
        [0.2, 0.2],
        [0.3, 0.7],
        [0.4, 0.3],
        [0.7, 0.5],
      ],
    ]);
    await expect(preflight()).resolves.toBeUndefined();
    for (const invalid of [
      "avow-draw:v2:[]",
      AVOW_DRAWN_SIGNATURE_PREFIX + "[]",
      AVOW_DRAWN_SIGNATURE_PREFIX +
        '[[[0,0],[1,1],[0,1],[1,0]],{"svg":"<svg/>"}]',
    ]) {
      input.submissions[0].values.signature = invalid;
      await expect(preflight()).rejects.toThrow(/drawn signature/i);
    }
    input.submissions[0].values.signature = "Ada Lovelace";
    input.fields.push(field({ id: "text", type: "text", y: 60 }));
    input.submissions[0].values.text = encodeAvowDrawnSignature([
      [
        [0.1, 0.6],
        [0.2, 0.2],
        [0.3, 0.7],
        [0.4, 0.3],
      ],
    ]);
    await expect(preflight()).rejects.toThrow(
      /only allowed in signature fields/
    );
  });

  it("creates only explicit ephemeral RSA2048 key material with SHA256 certificate fingerprint", () => {
    expect(key.p12.length).toBeGreaterThan(1000);
    expect(key.passphrase.length).toBeGreaterThan(32);
    const cert = new X509Certificate(key.certificatePem);
    expect(cert.publicKey.asymmetricKeyDetails?.modulusLength).toBe(2048);
    expect(cert.verify(cert.publicKey)).toBe(true);
    expect(key.fingerprint).toBe(sha(cert.raw));
    expect(key.expiresAt).toBeGreaterThan(NOW);
  });

  it("seals every original and certificate page, independently verifies, detects content tampering AND appended bytes", async () => {
    const input = await fixture({ pages: 2 });
    const savedOriginal = Buffer.from(input.original),
      savedEvidence = JSON.stringify(input.submissions);
    const result = await assembleAvowCompletion(input);
    expect(result.pages).toBeGreaterThan(2);
    expect(result.sha256).toBe(sha(result.bytes));
    expect(result.certificateFingerprint).toBe(key.fingerprint);
    expect(Buffer.from(input.original).equals(savedOriginal)).toBe(true);
    expect(JSON.stringify(input.submissions)).toBe(savedEvidence);
    expect(externalVerify(result.bytes)).toBe(true);
    const loaded = await PDFDocument.load(result.bytes, {
      updateMetadata: false,
    });
    expect(loaded.getPageCount()).toBe(result.pages);
    const fields = loaded.getForm().getFields();
    expect(fields.map(f => f.constructor.name)).toEqual(["PDFSignature"]);
    const path = join(temporary, "pdfsig-valid.pdf");
    writeFileSync(path, result.bytes);
    const pdfsig = execFileSync("pdfsig", [path], { encoding: "utf8" });
    expect(pdfsig).toContain("Signature is Valid");
    expect(pdfsig).toContain("Total document signed");
    expect(pdfsig).toMatch(
      /Unknown issuer|issuer is unknown|not trusted|self.signed/i
    );
    const content = extract(result.bytes);
    expect(content).toContain("SYNTHETIC frozen original page 1");
    expect(content).toContain("SYNTHETIC frozen original page 2");
    expect(content).toContain("Electronically signed via AvowPrint");
    expect(content).toContain(input.avowId);
    expect(content).toContain("Ada Lovelace");
    expect(content).toContain("UTC");
    expect(content).toContain("Certificate of Completion");
    expect(content).toContain(input.sourceSha256);
    expect(content).toContain(input.submissions[0].receiptSha256);
    expect(content).toContain("email-link access only");
    expect(content).toContain("does not independently prove legal identity");
    expect(content).toContain("self-issued");
    expect(content).toContain("not individual PKI certificates");
    expect(content).toContain("192.0.2.10");
    expect(content).not.toContain(key.passphrase);
    const tampered = Buffer.from(result.bytes);
    const marker = tampered.indexOf(
      Buffer.from("Organizational seal of completed AvowPrint records")
    );
    expect(marker).toBeGreaterThan(0);
    tampered[marker] ^= 1;
    expect(externalVerify(tampered)).toBe(false);
    const appended = Buffer.concat([
      result.bytes,
      Buffer.from("\n% unauthorized appended revision\n"),
    ]);
    // The prior revision still has valid crypto: must also enforce full coverage.
    expect(externalVerify(appended, false)).toBe(true);
    expect(externalVerify(appended)).toBe(false);
    // Even a benign pdf-lib rewrite invalidates the PKI seal, hence assembly once.
    const rewritten = Buffer.from(
      await loaded.save({ useObjectStreams: false })
    );
    expect(externalVerify(rewritten)).toBe(false);
  });

  it("certifies P=1 with one catalog-bound signature, a read-only locked widget and no editable human fields", async () => {
    const input = await fixture();
    input.fields.push(
      field({ id: "text", type: "text", y: 60, height: 5 }),
      field({ id: "checkbox", type: "checkbox", y: 75, width: 4, height: 3 })
    );
    Object.assign(input.submissions[0].values, {
      text: "Static human field content",
      checkbox: true,
    });
    const result = await assembleAvowCompletion(input);
    const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
    const acroForm = doc.catalog.lookup(PDFName.of("AcroForm"), PDFDict);
    const fields = acroForm.lookup(PDFName.of("Fields"), PDFArray);
    expect(fields.size()).toBe(1);
    const fieldRef = fields.get(0);
    expect(fieldRef).toBeInstanceOf(PDFRef);
    const widget = fields.lookup(0, PDFDict);
    expect(widget.lookup(PDFName.of("FT"), PDFName).decodeText()).toBe("Sig");
    expect(widget.lookup(PDFName.of("Ff"), PDFNumber).asNumber() & 1).toBe(1);
    // PRINT remains set; Locked and LockedContents protect the invisible widget.
    expect(widget.lookup(PDFName.of("F"), PDFNumber).asNumber()).toBe(
      4 | 128 | 512
    );
    expect(
      widget.lookup(PDFName.of("Rect"), PDFArray).asArray().map(String)
    ).toEqual(["0", "0", "0", "0"]);
    expect(acroForm.lookup(PDFName.of("SigFlags"), PDFNumber).asNumber()).toBe(
      3
    );
    const signatureRef = widget.get(PDFName.of("V"));
    expect(signatureRef).toBeInstanceOf(PDFRef);
    const permissions = doc.catalog.lookup(PDFName.of("Perms"), PDFDict);
    // Certification MUST point to the same signed dictionary, not a second seal.
    expect(permissions.get(PDFName.of("DocMDP"))).toBe(signatureRef);
    const signature = doc.context.lookup(signatureRef, PDFDict);
    expect(signature.lookup(PDFName.of("Type"), PDFName).decodeText()).toBe(
      "Sig"
    );
    const references = signature.lookup(PDFName.of("Reference"), PDFArray);
    expect(references.size()).toBe(1);
    const reference = references.lookup(0, PDFDict);
    expect(reference.lookup(PDFName.of("Type"), PDFName).decodeText()).toBe(
      "SigRef"
    );
    expect(
      reference.lookup(PDFName.of("TransformMethod"), PDFName).decodeText()
    ).toBe("DocMDP");
    const parameters = reference.lookup(PDFName.of("TransformParams"), PDFDict);
    expect(parameters.lookup(PDFName.of("Type"), PDFName).decodeText()).toBe(
      "TransformParams"
    );
    expect(parameters.lookup(PDFName.of("P"), PDFNumber).asNumber()).toBe(1);
    // /V /1.2 is a name; a numeric 1.2 is not a conforming transform version.
    expect(parameters.lookup(PDFName.of("V"), PDFName).decodeText()).toBe(
      "1.2"
    );
    const indirect = doc.context.enumerateIndirectObjects();
    expect(
      indirect.filter(
        ([, object]) =>
          object instanceof PDFDict && object.has(PDFName.of("ByteRange"))
      )
    ).toHaveLength(1);
    expect(
      indirect.filter(
        ([, object]) =>
          object instanceof PDFDict && object.has(PDFName.of("FT"))
      )
    ).toHaveLength(1);
    expect(
      doc
        .getForm()
        .getFields()
        .map(f => [f.constructor.name, f.isReadOnly()])
    ).toEqual([["PDFSignature", true]]);
    const certificatePage = doc.getPage(1);
    expect(widget.get(PDFName.of("P"))).toBe(certificatePage.ref);
    expect(
      certificatePage.node.lookup(PDFName.of("Annots"), PDFArray).asArray()
    ).toEqual([fieldRef]);
    expect(doc.isEncrypted).toBe(false);
    expect(doc.context.trailerInfo.Encrypt).toBeUndefined();
    expect(extract(result.bytes)).toContain("Static human field content");
    // The certification graph and field/annotation flags are already inside the
    // signed ranges: independent OpenSSL verification succeeds after locking.
    expect(externalVerify(result.bytes)).toBe(true);
  });

  it("detects an in-place relaxation of signed DocMDP P=1 to P=2 or P=3", async () => {
    const { bytes } = await assembleAvowCompletion(await fixture());
    const policy =
      /\/Type\s*\/TransformParams\s*\/P\s+(1)\s*\/V\s*\/1\.2\b/.exec(
        bytes.toString("latin1")
      );
    expect(policy).not.toBeNull();
    const offset =
      policy!.index +
      policy![0].indexOf("/P") +
      /\/P\s+/.exec(policy![0])![0].length;
    for (const relaxed of [2, 3]) {
      const tampered = Buffer.from(bytes);
      tampered[offset] = String(relaxed).charCodeAt(0);
      expect(tampered.length).toBe(bytes.length);
      const doc = await PDFDocument.load(tampered, { updateMetadata: false });
      const signature = doc.catalog
        .lookup(PDFName.of("Perms"), PDFDict)
        .lookup(PDFName.of("DocMDP"), PDFDict);
      const params = signature
        .lookup(PDFName.of("Reference"), PDFArray)
        .lookup(0, PDFDict)
        .lookup(PDFName.of("TransformParams"), PDFDict);
      expect(params.lookup(PDFName.of("P"), PDFNumber).asNumber()).toBe(
        relaxed
      );
      expect(externalVerify(tampered, false)).toBe(false);
      expect(externalVerify(tampered)).toBe(false);
    }
    expect(externalVerify(bytes)).toBe(true);
  });

  it("rejects a valid appended incremental catalog revision under the whole-artifact check", async () => {
    const { bytes } = await assembleAvowCompletion(await fixture());
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const root = doc.context.trailerInfo.Root as PDFRef;
    const previous = Array.from(
      bytes.toString("latin1").matchAll(/startxref\s+(\d+)\s+%%EOF/g)
    ).at(-1)![1];
    doc.catalog.set(PDFName.of("Lang"), PDFString.of("unauthorized-update"));
    // A genuine incremental update: replace only the catalog via a new xref
    // and /Prev chain, leaving the earlier CMS and signed revision untouched.
    const objectOffset = bytes.length + 1;
    const revision = `\n${root.objectNumber} ${root.generationNumber} obj\n${doc.catalog.toString()}\nendobj\n`;
    const xrefOffset = bytes.length + Buffer.byteLength(revision, "latin1");
    const tail = `xref\n${root.objectNumber} 1\n${String(objectOffset).padStart(10, "0")} ${String(root.generationNumber).padStart(5, "0")} n \ntrailer\n<< /Size ${doc.context.largestObjectNumber + 1} /Root ${root.toString()} /Prev ${previous} >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    const appended = Buffer.concat([
      bytes,
      Buffer.from(revision + tail, "latin1"),
    ]);
    const changed = await PDFDocument.load(appended, { updateMetadata: false });
    expect(
      changed.catalog.lookup(PDFName.of("Lang"), PDFString).decodeText()
    ).toBe("unauthorized-update");
    expect(externalVerify(appended, false)).toBe(true);
    expect(externalVerify(appended)).toBe(false);
    expect(sha(appended)).not.toBe(sha(bytes));
  });

  it("saves and locks before signing, then returns the exact signed Buffer without rewriting it", async () => {
    const input = await fixture();
    const save = vi.spyOn(PDFDocument.prototype, "save");
    const sign = vi.spyOn(SignPdf.prototype, "sign");
    try {
      const result = await assembleAvowCompletion(input);
      expect(save).toHaveBeenCalledTimes(1);
      expect(sign).toHaveBeenCalledTimes(1);
      expect(save.mock.invocationCallOrder[0]).toBeLessThan(
        sign.mock.invocationCallOrder[0]
      );
      const prepared = sign.mock.calls[0][0] as Buffer;
      const unsigned = await PDFDocument.load(prepared, {
        updateMetadata: false,
      });
      const signature = unsigned.catalog
        .lookup(PDFName.of("Perms"), PDFDict)
        .lookup(PDFName.of("DocMDP"), PDFDict);
      const params = signature
        .lookup(PDFName.of("Reference"), PDFArray)
        .lookup(0, PDFDict)
        .lookup(PDFName.of("TransformParams"), PDFDict);
      expect(params.lookup(PDFName.of("P"), PDFNumber).asNumber()).toBe(1);
      expect(unsigned.getForm().getFields()[0].isReadOnly()).toBe(true);
      const signed = await sign.mock.results[0].value;
      expect(result.bytes).toBe(signed);
      expect(result.sha256).toBe(sha(signed));
      expect(externalVerify(result.bytes)).toBe(true);
    } finally {
      save.mockRestore();
      sign.mockRestore();
    }
  });

  it("renders all completed signer records, every supported field type and missing evidence without inventing identity proof", async () => {
    const input = await fixture();
    input.recipients.push(
      {
        id: "recipient-2",
        name: "Grace Hopper",
        email: "grace@example.test",
        role: "signer",
        authentication: "email",
      },
      {
        id: "copy",
        name: "Copy Recipient",
        email: "copy@example.test",
        role: "cc",
        authentication: "email",
      }
    );
    input.fields.push(
      field({ id: "signature2", recipientId: "recipient-2", y: 35 }),
      field({ id: "initials", type: "initials", y: 50, height: 3 }),
      field({ id: "name", type: "name", y: 55, height: 3 }),
      field({ id: "date", type: "date", y: 60, height: 3 }),
      field({ id: "text", type: "text", y: 65, height: 5 }),
      field({ id: "checkbox", type: "checkbox", y: 75, width: 4, height: 3 })
    );
    Object.assign(input.submissions[0].values, {
      initials: "AL",
      name: "Ada Lovelace",
      date: "2026-12-07",
      text: "Reviewed synthetic field text",
      checkbox: true,
    });
    input.submissions.push({
      recipientId: "recipient-2",
      values: { signature2: "Grace Hopper" },
      signedAt: NOW - 500,
      receiptSha256: sha("grace receipt"),
    });
    const result = await assembleAvowCompletion(input),
      content = extract(result.bytes);
    expect(externalVerify(result.bytes)).toBe(true);
    expect(content.match(/Electronically signed via AvowPrint/g)).toHaveLength(
      2
    );
    for (const value of [
      "Grace Hopper",
      "AL",
      "2026-12-07",
      "Reviewed synthetic field text",
      "Available IP: unavailable",
      "Consent recorded: unavailable",
      "Authenticated: unavailable",
      "Copy-only recipient",
    ])
      expect(content).toContain(value);
  });

  it("fits synthetic 332.3 × 19 and 160.6 × 15.84 pt source signature lines with full ID, exact phrase and UTC", async () => {
    const input = await fixture({ pages: 2 });
    input.recipients[0].name = "Giovanni Cabrera";
    input.submissions[0].values.signature = "Giovanni Cabrera";
    input.fields = [
      field({
        x: 7,
        y: 80,
        width: (332.3 / 612) * 100,
        height: (19 / 792) * 100,
      }),
      field({
        id: "poa",
        page: 2,
        x: 7,
        y: 80,
        width: (160.6 / 612) * 100,
        height: (15.84 / 792) * 100,
      }),
    ];
    input.submissions[0].values.poa = "Giovanni Cabrera";
    input.fields.push(
      field({
        id: "letter-date",
        type: "date",
        x: 65.83,
        y: 80,
        width: 25.34,
        height: (19 / 792) * 100,
      }),
      field({
        id: "letter-name",
        type: "name",
        x: 7,
        y: 84.8,
        width: 54.29,
        height: (18 / 792) * 100,
      }),
      field({
        id: "poa-date",
        type: "date",
        page: 2,
        x: 35.88,
        y: 80,
        width: 11.88,
        height: (15.84 / 792) * 100,
      })
    );
    Object.assign(input.submissions[0].values, {
      "letter-date": "2026-12-07",
      "letter-name": "Giovanni Cabrera",
      "poa-date": "2026-12-07",
    });
    const result = await assembleAvowCompletion(input);
    const bbox = extract(result.bytes, ["-bbox"]);
    expect(externalVerify(result.bytes)).toBe(true);
    // Check extracted PDF text bounding boxes, not a screenshot of customer docs.
    const pages = Array.from(
      bbox.matchAll(/<page width="[^"]+" height="[^"]+">([\s\S]*?)<\/page>/g)
    );
    for (let index = 0; index < 2; index++) {
      const f = input.fields[index],
        x = (612 * f.x) / 100,
        y = (792 * f.y) / 100,
        width = (612 * f.width) / 100,
        height = (792 * f.height) / 100;
      const words = Array.from(
        pages[index][1].matchAll(
          /<word xMin="([^"]+)" yMin="([^"]+)" xMax="([^"]+)" yMax="([^"]+)">([^<]*)<\/word>/g
        )
      ).filter(
        w =>
          Number(w[2]) > y - 1 &&
          Number(w[2]) < y + height &&
          Number(w[1]) < x + width
      );
      expect(words.map(w => w[5]).join(" ")).toContain(input.avowId);
      const metadata = words
        .filter(w => Number(w[1]) > x + 70)
        .sort(
          (a, b) => Number(a[2]) - Number(b[2]) || Number(a[1]) - Number(b[1])
        );
      expect(metadata.map(w => w[5]).join(" ")).toContain(
        "Electronically signed via AvowPrint"
      );
      expect(words.map(w => w[5]).join(" ")).toContain("UTC");
      for (const word of words) {
        expect(Number(word[1])).toBeGreaterThanOrEqual(x - 0.05);
        expect(Number(word[2])).toBeGreaterThanOrEqual(y - 0.05);
        expect(Number(word[3])).toBeLessThanOrEqual(x + width + 0.05);
        expect(Number(word[4])).toBeLessThanOrEqual(y + height + 0.05);
      }
    }
  });

  it("preflights one recipient's exact appearance before committing immutable evidence", async () => {
    const input = await fixture();
    input.fields[0].width = (160.6 / 612) * 100;
    input.fields[0].height = (15.84 / 792) * 100;
    const preflight = () =>
      validateAvowFieldValues({
        original: input.original,
        avowId: input.avowId,
        recipient: input.recipients[0],
        fields: input.fields,
        values: input.submissions[0].values,
        signedAt: input.submissions[0].signedAt,
      });
    await expect(preflight()).resolves.toBeUndefined();
    input.recipients[0].name =
      "A very long immutable signer name that cannot fit this source rectangle";
    input.submissions[0].values.signature = input.recipients[0].name;
    await expect(preflight()).rejects.toThrow(/does not fit/);
    input.recipients[0].name = "Ada Lovelace";
    input.submissions[0].values.signature = png();
    await expect(preflight()).rejects.toThrow(/does not fit/);
  });

  it("maps normalized top-left fields to nonzero CropBox origin", async () => {
    const input = await fixture({ crop: true });
    const result = await assembleAvowCompletion(input);
    const text = extract(result.bytes, ["-bbox"]);
    const word =
      /<word xMin="([^"]+)" yMin="([^"]+)" xMax="([^"]+)" yMax="([^"]+)">Ada<\/word>/.exec(
        text
      )!;
    // pdftotext default coordinates are relative to MediaBox, whose x=-20.
    expect(Number(word[1])).toBeCloseTo(30 + 500 * 0.1 + 20 + 0.5, 1);
    expect(externalVerify(result.bytes)).toBe(true);
  });

  it("strictly validates a synthetic PNG and rejects other formats, URLs, invalid CRCs, huge dimensions and trailing bytes", async () => {
    const input = await fixture();
    input.submissions[0].values.signature = png();
    const result = await assembleAvowCompletion(input);
    expect(externalVerify(result.bytes)).toBe(true);
    expect(extract(result.bytes)).toContain("Ada Lovelace");
    for (const invalid of [
      "data:image/svg+xml;base64,PHN2Zz4=",
      "https://example.test/signature.png",
      "<svg />",
      "data:image/png;base64,YWJj",
      png({ width: 2049 }),
      png({ trailer: true }),
      png({ badCrc: true }),
    ]) {
      input.submissions[0].values.signature = invalid;
      await expect(assembleAvowCompletion(input)).rejects.toThrow(
        /PNG|remote|Signature/i
      );
    }
  });

  it("embeds the exact offline official wordmark once, with a two-sided header on every certificate page", async () => {
    const input = await fixture();
    input.events = Array.from({ length: 40 }, (_, i) => ({
      type: "synthetic_brand_audit",
      occurredAt: NOW - 10000 + i,
      description: `Unchanged evidence ${i}: ${"recorded UTC evidence ".repeat(5)}`,
    }));
    const snapshot = JSON.stringify(input);
    const png = Buffer.from(AVOWPRINT_WORDMARK_PNG_BASE64, "base64");
    expect(png.length).toBe(59604);
    expect(sha(png)).toBe(
      "a19c2b0e28b00acc011535d65fa6640e624d953592107a2db69d0ffadbafdf54"
    );
    const embed = vi.spyOn(PDFDocument.prototype, "embedPng");
    const images = vi.spyOn(PDFPage.prototype, "drawImage");
    const text = vi.spyOn(PDFPage.prototype, "drawText");
    const sign = vi.spyOn(SignPdf.prototype, "sign");
    const network = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(
        new Error("Network forbidden in native certificate regression")
      );
    let result: Awaited<ReturnType<typeof assembleAvowCompletion>>;
    try {
      result = await assembleAvowCompletion(input);
      const certificateCount = result.pages - 1;
      expect(certificateCount).toBeGreaterThan(1);
      expect(embed).toHaveBeenCalledTimes(1);
      expect(
        Buffer.from(embed.mock.calls[0][0] as Uint8Array).equals(png)
      ).toBe(true);
      expect(network).not.toHaveBeenCalled();
      expect(images).toHaveBeenCalledTimes(certificateCount);
      images.mock.calls.forEach(([image, options], i) => {
        expect(image).toBe(images.mock.calls[0][0]);
        expect([image.width, image.height]).toEqual([1129, 192]);
        expect(options).toMatchObject({ x: 42, y: 742, width: 170 });
        expect(options!.height! / options!.width!).toBeCloseTo(192 / 1129, 12);
        expect(images.mock.invocationCallOrder[i]).toBeLessThan(
          sign.mock.invocationCallOrder[0]
        );
      });
      const headings = text.mock.calls.filter(
        ([value]) => value === "Certificate of Completion"
      );
      expect(headings).toHaveLength(certificateCount);
      headings.forEach(([, options]) => {
        expect(options).toMatchObject({ y: 750, size: 16 });
        expect(options!.x).toBeGreaterThan(230);
        const width = Array.from("Certificate of Completion").reduce(
          (sum, char) => sum + options!.font!.widthOfTextAtSize(char, 16),
          0
        );
        expect(options!.x! + width).toBeCloseTo(570, 8);
      });
      expect(
        text.mock.calls.find(
          ([value]) => value === `AvowPrint ID: ${input.avowId}`
        )?.[1]?.y
      ).toBe(714);
      expect(sign).toHaveBeenCalledTimes(1);
    } finally {
      embed.mockRestore();
      images.mockRestore();
      text.mockRestore();
      sign.mockRestore();
      network.mockRestore();
    }
    expect(JSON.stringify(input)).toBe(snapshot);
    expect(externalVerify(result!.bytes)).toBe(true);
    const content = extract(result!.bytes).replace(/\s+/g, " ");
    for (const event of input.events)
      expect(content).toContain(event.description);
  });

  it("paginates detailed completion evidence without overlap, and seals the full certificate", async () => {
    const input = await fixture();
    input.events = Array.from({ length: 180 }, (_, i) => ({
      type: "synthetic_audit",
      occurredAt: NOW - 10000 + i,
      description: `Synthetic event ${i}: ${"reviewed evidence ".repeat(10)}`,
    }));
    const result = await assembleAvowCompletion(input);
    expect(result.pages).toBeGreaterThan(5);
    expect(externalVerify(result.bytes)).toBe(true);
    const text = extract(result.bytes);
    expect(text).toContain("Synthetic event 179");
    expect(text.replace(/\s+/g, " ")).toContain(
      "One organizational PKCS7 seal covers the assembled document and every page of this completion certificate."
    );
    const bbox = extract(result.bytes, ["-bbox"]);
    const pages = Array.from(bbox.matchAll(/<page[^>]*>([\s\S]*?)<\/page>/g));
    for (const p of pages.slice(1)) {
      const words = Array.from(
        p[1].matchAll(
          /<word xMin="([^"]+)" yMin="([^"]+)" xMax="([^"]+)" yMax="([^"]+)"/g
        )
      );
      for (const w of words) {
        expect(Number(w[1])).toBeGreaterThanOrEqual(41.9);
        expect(Number(w[3])).toBeLessThanOrEqual(570.1);
        expect(Number(w[2])).toBeGreaterThan(20);
        expect(Number(w[4])).toBeLessThan(775);
      }
    }
  });

  it("fails closed on field overflow, overlap, unknown fields, missing/invalid values and inconsistent evidence", async () => {
    const cases: ((input: AvowCompletionInput) => void)[] = [
      input => {
        input.fields[0].height = 1;
      },
      input => {
        input.fields[0].width = 10;
      },
      input => {
        input.fields[0].width = (160.6 / 612) * 100;
        input.fields[0].height = (15.84 / 792) * 100;
        input.recipients[0].name =
          "An impossible immutable recipient name that exceeds all available source line space ".repeat(3);
        input.submissions[0].values.signature = input.recipients[0].name;
      },
      input => {
        input.fields.push(field({ id: "overlap", type: "text" }));
        input.submissions[0].values.overlap = "overlap";
      },
      input => {
        input.submissions[0].values.other = "unknown field";
      },
      input => {
        input.submissions[0].values.signature = "";
      },
      input => {
        input.submissions[0].values.signature = true;
      },
      input => {
        input.submissions[0].receiptSha256 = "not a receipt hash";
      },
      input => {
        input.sourceSha256 = sha("different original");
      },
      input => {
        input.recipients[0].signedAt = NOW;
      },
      input => {
        input.recipients[0].consentedAt = NOW;
      },
      input => {
        input.events[0].occurredAt = NOW + 1;
      },
      input => {
        input.events[0].description = "token=raw-secret-do-not-render";
      },
      input => {
        input.fields.push(
          field({ id: "large", type: "text", y: 60, height: 2 })
        );
        input.submissions[0].values.large = "Too much text ".repeat(500);
      },
      input => {
        input.fields.push(
          field({ id: "date", type: "date", y: 60, height: 3 })
        );
        input.submissions[0].values.date = "2026-02-30";
      },
      input => {
        input.fields.push(
          field({ id: "check", type: "checkbox", y: 60, width: 3, height: 3 })
        );
        input.submissions[0].values.check = false;
      },
      input => {
        input.submissions[0].values.signature = "名字";
      },
    ];
    for (const mutate of cases) {
      const input = await fixture();
      mutate(input);
      await expect(assembleAvowCompletion(input)).rejects.toThrow();
    }
  });

  it("rejects mismatched cert, wrong passphrase, expired certificate and unsupported auth instead of producing misleading seals", async () => {
    const other = await makeSelfIssuedAvowCertificate({
      commonName: "TEST ONLY other seal",
      now: NOW,
    });
    for (const mutate of [
      (i: AvowCompletionInput) => {
        i.certificatePem = other.certificatePem;
      },
      (i: AvowCompletionInput) => {
        i.passphrase = "wrong";
      },
      (i: AvowCompletionInput) => {
        i.completedAt = NOW + 400 * 86400000;
      },
      (i: AvowCompletionInput) => {
        i.recipients[0].authentication = "government-verified";
      },
    ]) {
      const input = await fixture();
      mutate(input);
      await expect(assembleAvowCompletion(input)).rejects.toThrow();
    }
  });

  it("validates parsed PDF model: reject rotation (including inherited), active content, forms and existing signatures in compressed objects", async () => {
    expect(await validateAvowSignablePdf(await original())).toEqual({
      pages: 1,
    });
    await expect(
      validateAvowSignablePdf(await original({ rotate: true }))
    ).rejects.toThrow(/Rotated/);
    const setups: ((doc: PDFDocument) => void)[] = [
      doc => {
        const parent = doc.context.lookup(
          doc.getPage(0).node.get(PDFName.of("Parent"))!,
          PDFDict
        );
        parent.set(PDFName.of("Rotate"), PDFNumber.of(90));
      },
      doc => {
        doc.catalog.set(
          PDFName.of("OpenAction"),
          doc.context.obj({
            S: "JavaScript",
            JS: PDFString.of("app.alert('test')"),
          })
        );
      },
      doc => {
        doc.getForm().createTextField("source-form");
      },
      doc => {
        const sig = doc.context.obj({
          Type: "Sig",
          ByteRange: [0, 10, 20, 30],
          Contents: PDFHexString.of("00"),
        });
        doc.context.register(sig);
      },
      doc => {
        const sig = doc.context.obj({
          FT: "Sig",
          T: PDFString.of("ExistingSignature"),
        });
        doc.context.register(sig);
      },
      doc => {
        const annotation = doc.context.obj({
          Subtype: "Link",
          A: { S: "URI", URI: PDFString.of("https://example.test") },
        });
        doc.getPage(0).node.addAnnot(doc.context.register(annotation));
      },
    ];
    for (const setup of setups)
      await expect(
        validateAvowSignablePdf(await original({ setup, compressed: true }))
      ).rejects.toThrow();
    const input = await fixture();
    const completed = await assembleAvowCompletion(input);
    await expect(validateAvowSignablePdf(completed.bytes)).rejects.toThrow(
      /digitally signed/
    );
  });

  it("rejects PDFs outside page/byte limits and reserves space for certificate within the 250-page ceiling", async () => {
    await expect(
      validateAvowSignablePdf(Buffer.from("not a pdf"))
    ).rejects.toThrow(/PDF/);
    await expect(
      validateAvowSignablePdf(await original({ pages: 251 }))
    ).rejects.toThrow(/250/);
    const input = await fixture({ pages: 250 });
    await expect(assembleAvowCompletion(input)).rejects.toThrow(/250/);
    const oversized = new Uint8Array(150 * 1024 * 1024 + 1);
    await expect(validateAvowSignablePdf(oversized)).rejects.toThrow(/150 MB/);
  });
});

import { describe, expect, it } from "vitest";
import {
  WORKSPACE_DOC_MIME,
  MAX_WORKSPACE_DOC_BYTES,
  MAX_WORKSPACE_DOC_EXPANDED_BYTES,
  MAX_WORKSPACE_DOC_ENTRIES,
  isLegacyWord,
  inspectWorkspaceWord,
  workspaceWordPdf,
  validateWorkspaceDoc,
} from "./avowWorkspaceDoc";
import { workspaceNativePdf } from "./avowWorkspaceDocx";

// Pure synthetic CFB/FIB fixtures. Nothing here invokes or mocks the native
// converter: validateWorkspaceDoc must be the same admission used by both APIs.
const FREE = 0xffffffff, END = 0xfffffffe, FAT = 0xfffffffd, DIFAT = 0xfffffffc;
const sectorAt = (sid: number) => 512 + sid * 512;
const directoryAt = sectorAt(16);
const fatAt = sectorAt(17);
function entry(bytes: Buffer, index: number, name: string, type: number, start: number, size: number) {
  const p = directoryAt + index * 128, encoded = Buffer.from(`${name}\0`, "utf16le");
  encoded.copy(bytes, p); bytes.writeUInt16LE(encoded.length, p + 64);
  bytes[p + 66] = type; bytes[p + 67] = 1;
  for (const offset of [68, 72, 76]) bytes.writeUInt32LE(FREE, p + offset);
  bytes.writeUInt32LE(start, p + 116); bytes.writeBigUInt64LE(BigInt(size), p + 120);
}
function binaryWord(text = "Synthetic static Word content.", unicode = false) {
  // FAT is sector 17, not sector zero: FAT entries are indexed by the FAT
  // sector's ordinal in DIFAT, never by its physical sector identifier.
  const bytes = Buffer.alloc(sectorAt(18));
  Buffer.from("d0cf11e0a1b11ae1", "hex").copy(bytes);
  bytes.writeUInt16LE(0x003e, 0x18); bytes.writeUInt16LE(3, 0x1a);
  bytes.writeUInt16LE(0xfffe, 0x1c); bytes.writeUInt16LE(9, 0x1e); bytes.writeUInt16LE(6, 0x20);
  bytes.writeUInt32LE(1, 0x2c); bytes.writeUInt32LE(16, 0x30);
  bytes.writeUInt32LE(4096, 0x38); bytes.writeUInt32LE(END, 0x3c);
  bytes.writeUInt32LE(END, 0x44);
  for (let i = 0; i < 109; i++) bytes.writeUInt32LE(i === 0 ? 17 : FREE, 0x4c + i * 4);
  for (let i = 0; i < 128; i++) bytes.writeUInt32LE(FREE, fatAt + i * 4);
  for (let i = 0; i < 16; i++) bytes.writeUInt32LE(i === 7 || i === 15 ? END : i + 1, fatAt + i * 4);
  bytes.writeUInt32LE(END, fatAt + 16 * 4); bytes.writeUInt32LE(FAT, fatAt + 17 * 4);
  entry(bytes, 0, "Root Entry", 5, END, 0);
  entry(bytes, 1, "WordDocument", 2, 0, 4096);
  entry(bytes, 2, "0Table", 2, 8, 4096);
  bytes.writeUInt32LE(1, directoryAt + 76); bytes.writeUInt32LE(2, directoryAt + 128 + 72);
  const word = sectorAt(0), encoded = Buffer.from(text, unicode ? "utf16le" : "latin1");
  bytes.writeUInt16LE(0xa5ec, word); bytes.writeUInt16LE(0x00c1, word + 2);
  bytes.writeUInt16LE(0x0409, word + 6); bytes.writeUInt16LE(0x00bf, word + 12);
  bytes.writeInt32LE(2048, word + 0x18); bytes.writeInt32LE(2048 + encoded.length, word + 0x1c);
  bytes.writeUInt16LE(14, word + 32); bytes.writeUInt16LE(22, word + 62);
  bytes.writeUInt32LE(text.length, word + 64 + 3 * 4); bytes.writeUInt16LE(93, word + 152);
  bytes.writeUInt32LE(0, word + 154 + 33 * 8); bytes.writeUInt32LE(21, word + 154 + 33 * 8 + 4);
  const clx = sectorAt(8); bytes[clx] = 2; bytes.writeUInt32LE(16, clx + 1);
  bytes.writeUInt32LE(0, clx + 5); bytes.writeUInt32LE(text.length, clx + 9);
  bytes.writeUInt32LE(unicode ? 2048 : 0x40000000 + 4096, clx + 15);
  encoded.copy(bytes, word + 2048);
  return bytes;
}
function miniWord() {
  const bytes = binaryWord(), word = Buffer.from(bytes.subarray(sectorAt(0), sectorAt(0) + 2048)), table = Buffer.from(bytes.subarray(sectorAt(8), sectorAt(8) + 64));
  const length = bytes.readUInt32LE(sectorAt(0) + 0x1c) - 2048;
  bytes.subarray(sectorAt(0) + 2048, sectorAt(0) + 2048 + length).copy(word, 1024);
  word.writeUInt32LE(1024, 0x18); word.writeUInt32LE(1024 + length, 0x1c);
  table.writeUInt32LE(0x40000000 + 2048, 15);
  bytes.fill(0, sectorAt(0), sectorAt(8)); word.copy(bytes, sectorAt(0)); table.copy(bytes, sectorAt(0) + 2048);
  for (let i = 0; i < 128; i++) bytes.writeUInt32LE(FREE, fatAt + i * 4);
  for (let i = 0; i < 5; i++) bytes.writeUInt32LE(i === 4 ? END : i + 1, fatAt + i * 4);
  bytes.writeUInt32LE(END, fatAt + 8 * 4); bytes.writeUInt32LE(END, fatAt + 16 * 4); bytes.writeUInt32LE(FAT, fatAt + 17 * 4);
  bytes.fill(0xff, sectorAt(8), sectorAt(8) + 512);
  for (let i = 0; i < 33; i++) bytes.writeUInt32LE(i === 31 || i === 32 ? END : i + 1, sectorAt(8) + i * 4);
  bytes.writeUInt32LE(8, 0x3c); bytes.writeUInt32LE(1, 0x40);
  bytes.writeUInt32LE(0, directoryAt + 116); bytes.writeBigUInt64LE(2112n, directoryAt + 120);
  bytes.writeBigUInt64LE(2048n, directoryAt + 128 + 120);
  bytes.writeUInt32LE(32, directoryAt + 256 + 116); bytes.writeBigUInt64LE(64n, directoryAt + 256 + 120);
  return bytes;
}
function fragmentedWord(text: string, unicode: boolean) {
  const bytes = binaryWord(text, unicode), split = 6, clx = sectorAt(8);
  bytes.writeUInt32LE(33, sectorAt(0) + 154 + 33 * 8 + 4); bytes.writeUInt32LE(28, clx + 1);
  bytes.fill(0, clx + 5, clx + 33);
  bytes.writeUInt32LE(split, clx + 9); bytes.writeUInt32LE(text.length, clx + 13);
  bytes.writeUInt32LE(unicode ? 2048 : 0x40000000 + 4096, clx + 19);
  bytes.writeUInt32LE(unicode ? 2048 + split * 2 : 0x40000000 + (2048 + split) * 2, clx + 27);
  return bytes;
}
function mutated(change: (bytes: Buffer) => void) { const bytes = binaryWord(); change(bytes); return bytes; }
function rejected(bytes: Buffer) { expect(() => validateWorkspaceDoc(bytes)).toThrow(); }

// Malformed assertions also run on a known-valid baseline in this file. A
// blanket rejector therefore cannot make the security cases falsely pass.
describe("legacy Word pure bounded binary admission", () => {
  it("exports exact legacy MIME, signature detection and immutable resource bounds", () => {
    expect(WORKSPACE_DOC_MIME).toBe("application/msword");
    expect(MAX_WORKSPACE_DOC_BYTES).toBe(20 * 1024 * 1024);
    expect(MAX_WORKSPACE_DOC_EXPANDED_BYTES).toBe(100 * 1024 * 1024);
    expect(MAX_WORKSPACE_DOC_ENTRIES).toBe(2000);
    expect(isLegacyWord(binaryWord())).toBe(true);
    for (const bytes of [Buffer.alloc(0), Buffer.from("%PDF-1.7"), Buffer.from("PK\x03\x04"), Buffer.from("{\\rtf1 synthetic}"), Buffer.alloc(7)]) expect(isLegacyWord(bytes)).toBe(false);
    // Signature detection is routing only, not admission.
    expect(isLegacyWord(Buffer.from("d0cf11e0a1b11ae1", "hex"))).toBe(true);
    rejected(Buffer.from("d0cf11e0a1b11ae1", "hex"));
  });

  it("admits static CFB with a nonzero physical FAT sector and never changes caller bytes", () => {
    const bytes = binaryWord(), before = Buffer.from(bytes);
    expect(() => validateWorkspaceDoc(bytes)).not.toThrow(); expect(bytes).toEqual(before);
    expect(bytes.readUInt32LE(0x4c)).toBe(17);
  });

  it("admits a FAT sector supplied through bounded DIFAT extension", () => {
    const bytes = Buffer.concat([binaryWord(), Buffer.alloc(512, 0xff)]);
    bytes.writeUInt32LE(FREE, 0x4c); bytes.writeUInt32LE(18, 0x44); bytes.writeUInt32LE(1, 0x48);
    bytes.writeUInt32LE(17, sectorAt(18)); bytes.writeUInt32LE(END, sectorAt(18) + 508);
    bytes.writeUInt32LE(DIFAT, fatAt + 18 * 4);
    expect(() => validateWorkspaceDoc(bytes)).not.toThrow();
  });

  it("admits exact bounded miniFAT chains for static Word and table streams", () => {
    expect(() => validateWorkspaceDoc(miniWord())).not.toThrow();
  });

  it.each([
    ["miniFAT cycle", (b: Buffer) => b.writeUInt32LE(0, sectorAt(8) + 4)],
    ["mini stream sharing", (b: Buffer) => b.writeUInt32LE(0, directoryAt + 256 + 116)],
    ["miniFAT index outside FAT", (b: Buffer) => b.writeUInt32LE(128, sectorAt(8) + 4)],
    ["mini sector outside root", (b: Buffer) => b.writeUInt32LE(33, directoryAt + 256 + 116)],
    ["mini chain shorter than declared", (b: Buffer) => b.writeUInt32LE(END, sectorAt(8))],
    ["mini chain longer than declared", (b: Buffer) => b.writeUInt32LE(32, sectorAt(8) + 31 * 4)],
    ["miniFAT sector shares root", (b: Buffer) => b.writeUInt32LE(0, 0x3c)],
    ["miniFAT count outside file", (b: Buffer) => b.writeUInt32LE(19, 0x40)],
    ["root mini-stream not 64-byte aligned", (b: Buffer) => b.writeBigUInt64LE(2111n, directoryAt + 120)],
  ] as const)("rejects %s", (_name, change) => { const bytes = miniWord(); change(bytes); rejected(bytes); });

  it.each([
    ["empty", () => Buffer.alloc(0)],
    ["non-Word", () => Buffer.from("Synthetic non-Word original")],
    ["truncated header", () => binaryWord().subarray(0, 511)],
    ["partial final sector", () => binaryWord().subarray(0, -1)],
    ["original over 20 MiB", () => Buffer.alloc(MAX_WORKSPACE_DOC_BYTES + 1)],
  ] as const)("rejects %s original before conversion", (_name, make) => rejected(make()));

  it.each([
    ["wrong byte order", (b: Buffer) => b.writeUInt16LE(0xfeff, 0x1c)],
    ["unsupported sector shift", (b: Buffer) => b.writeUInt16LE(12, 0x1e)],
    ["wrong mini-sector shift", (b: Buffer) => b.writeUInt16LE(7, 0x20)],
    ["wrong mini cutoff", (b: Buffer) => b.writeUInt32LE(8192, 0x38)],
    ["FAT count mismatch", (b: Buffer) => b.writeUInt32LE(2, 0x2c)],
    ["FAT sector outside file", (b: Buffer) => b.writeUInt32LE(18, 0x4c)],
    ["directory outside file", (b: Buffer) => b.writeUInt32LE(18, 0x30)],
    ["directory cycle", (b: Buffer) => b.writeUInt32LE(16, fatAt + 16 * 4)],
    ["Word chain cycle", (b: Buffer) => b.writeUInt32LE(0, fatAt + 4)],
    ["Word chain outside file", (b: Buffer) => b.writeUInt32LE(18, fatAt + 4)],
    ["Word chain enters FAT", (b: Buffer) => b.writeUInt32LE(17, fatAt + 4)],
    ["Word stream claims unavailable bytes", (b: Buffer) => b.writeBigUInt64LE(4097n, directoryAt + 128 + 120)],
    ["Word stream over expanded bound", (b: Buffer) => b.writeBigUInt64LE(BigInt(MAX_WORKSPACE_DOC_EXPANDED_BYTES + 1), directoryAt + 128 + 120)],
    ["unsafe integer stream size", (b: Buffer) => b.writeBigUInt64LE(0xffffffffffffffffn, directoryAt + 128 + 120)],
    ["regular stream sector sharing", (b: Buffer) => b.writeUInt32LE(0, directoryAt + 256 + 116)],
    ["root mini-stream sector sharing", (b: Buffer) => { b.writeUInt32LE(0, directoryAt + 116); b.writeBigUInt64LE(4096n, directoryAt + 120); }],
    ["directory tree cycle", (b: Buffer) => b.writeUInt32LE(1, directoryAt + 128 + 72)],
    ["directory child outside file", (b: Buffer) => b.writeUInt32LE(4, directoryAt + 76)],
    ["unreachable table entry", (b: Buffer) => b.writeUInt32LE(FREE, directoryAt + 128 + 72)],
    ["odd directory name size", (b: Buffer) => b.writeUInt16LE(3, directoryAt + 128 + 64)],
    ["missing WordDocument stream", (b: Buffer) => { b.fill(0, directoryAt + 128, directoryAt + 128 + 64); Buffer.from("NotWord\0", "utf16le").copy(b, directoryAt + 128); b.writeUInt16LE(16, directoryAt + 128 + 64); }],
    ["wrong FIB magic", (b: Buffer) => b.writeUInt16LE(0, sectorAt(0))],
    ["unsupported FIB version", (b: Buffer) => b.writeUInt16LE(0, sectorAt(0) + 2)],
    ["negative FIB text start", (b: Buffer) => b.writeInt32LE(-1, sectorAt(0) + 24)],
    ["negative FIB text end", (b: Buffer) => b.writeInt32LE(-1, sectorAt(0) + 28)],
    ["reversed FIB text interval", (b: Buffer) => b.writeUInt32LE(2047, sectorAt(0) + 28)],
    ["FIB text end outside stream", (b: Buffer) => b.writeUInt32LE(4097, sectorAt(0) + 28)],
    ["piece before FIB text interval", (b: Buffer) => b.writeUInt32LE(2049, sectorAt(0) + 24)],
    ["piece past FIB text interval", (b: Buffer) => b.writeUInt32LE(b.readUInt32LE(sectorAt(0) + 28) - 1, sectorAt(0) + 28)],
    ["main story smaller than CLX coverage", (b: Buffer) => b.writeUInt32LE(1, sectorAt(0) + 64 + 3 * 4)],
    ["main story larger than CLX coverage", (b: Buffer) => b.writeUInt32LE(2000, sectorAt(0) + 64 + 3 * 4)],
    ["negative main story", (b: Buffer) => b.writeUInt32LE(0xffffffff, sectorAt(0) + 64 + 3 * 4)],
    ["zero main story", (b: Buffer) => b.writeUInt32LE(0, sectorAt(0) + 64 + 3 * 4)],
    ["terminal CP consumes undeclared zero byte", (b: Buffer) => b.writeUInt32LE(b.readUInt32LE(sectorAt(8) + 9) + 1, sectorAt(8) + 9)],
    ["consistent logical CP still reads beyond physical text interval", (b: Buffer) => {
      const count = b.readUInt32LE(sectorAt(8) + 9) + 1;
      b.writeUInt32LE(count, sectorAt(8) + 9); b.writeUInt32LE(count, sectorAt(0) + 64 + 3 * 4);
    }],
    ["encrypted FIB", (b: Buffer) => b.writeUInt16LE(0x0100, sectorAt(0) + 0x0a)],
    ["obfuscated FIB", (b: Buffer) => b.writeUInt16LE(0x8000, sectorAt(0) + 0x0a)],
    ["selected table absent", (b: Buffer) => b.writeUInt16LE(0x0200, sectorAt(0) + 0x0a)],
    ["wrong FIB short-array count", (b: Buffer) => b.writeUInt16LE(13, sectorAt(0) + 32)],
    ["wrong FIB long-array count", (b: Buffer) => b.writeUInt16LE(23, sectorAt(0) + 62)],
    ["legacy macro story", (b: Buffer) => b.writeUInt32LE(1, sectorAt(0) + 64 + 6 * 4)],
    ["CLX outside selected table", (b: Buffer) => b.writeUInt32LE(4096, sectorAt(0) + 154 + 33 * 8)],
    ["truncated CLX", (b: Buffer) => b.writeUInt32LE(4, sectorAt(0) + 154 + 33 * 8 + 4)],
    ["wrong CLX marker", (b: Buffer) => { b[sectorAt(8)] = 3; }],
    ["wrong piece table size", (b: Buffer) => b.writeUInt32LE(17, sectorAt(8) + 1)],
    ["nonzero first character position", (b: Buffer) => b.writeUInt32LE(1, sectorAt(8) + 5)],
    ["reversed character positions", (b: Buffer) => b.writeUInt32LE(0, sectorAt(8) + 9)],
    ["character count exceeds bound", (b: Buffer) => b.writeUInt32LE(5_000_001, sectorAt(8) + 9)],
    ["piece outside Word stream", (b: Buffer) => b.writeUInt32LE(0x40000000 + 8192, sectorAt(8) + 15)],
    ["odd compressed piece address", (b: Buffer) => b.writeUInt32LE(0x40000000 + 4097, sectorAt(8) + 15)],
    ["reserved piece address flag", (b: Buffer) => b.writeUInt32LE(0xc0001000, sectorAt(8) + 15)],
  ] as const)("rejects malformed CFB/FIB: %s", (_name, change) => rejected(mutated(change)));

  it.each(["VBA", "Macros", "ObjectPool", "ActiveX", "EncryptedPackage", "_xmlsignatures"])("rejects unsafe storage/stream %s", name => {
    rejected(mutated(b => { entry(b, 3, name, 2, END, 0); b.writeUInt32LE(3, directoryAt + 256 + 72); }));
  });

  it("rejects duplicate FAT sectors and cyclic/truncated DIFAT chains", () => {
    rejected(mutated(b => { b.writeUInt32LE(2, 0x2c); b.writeUInt32LE(17, 0x50); }));
    const cyclic = Buffer.concat([binaryWord(), Buffer.alloc(512, 0xff)]);
    cyclic.writeUInt32LE(18, 0x44); cyclic.writeUInt32LE(2, 0x48); cyclic.writeUInt32LE(18, sectorAt(18) + 508);
    cyclic.writeUInt32LE(DIFAT, fatAt + 18 * 4); rejected(cyclic);
    rejected(mutated(b => { b.writeUInt32LE(18, 0x44); b.writeUInt32LE(1, 0x48); }));
  });

  it.each([false, true])("admits passive scalar fields and ordinary prose (UTF-16LE=%s)", unicode => {
    for (const field of ["PAGE", "PAGE \\* roman", "NUMPAGES \\* MERGEFORMAT", "PAGE \\# \"0\"", "DATE \\@ yyyy", "DATE \\@ \"MMMM d, yyyy\" \\* MERGEFORMAT", "TIME \\@ \"HH:mm:ss\"", "TIME"]) expect(() => validateWorkspaceDoc(binaryWord(`Synthetic \x13 ${field} \x141\x15.`, unicode))).not.toThrow();
    expect(() => validateWorkspaceDoc(binaryWord("Synthetic prose discusses LINK, OBJECT, DDE and INCLUDETEXT without a Word field.", unicode))).not.toThrow();
  });

  it.each([false, true])("rejects active and unknown fields in actual field delimiters (UTF-16LE=%s)", unicode => {
    for (const field of ["DDEAUTO synthetic inert", "INCLUDETEXT synthetic.invalid", "INCLUDEPICTURE synthetic.invalid", "DATABASE synthetic", "LINK synthetic", "HYPERLINK https://synthetic.invalid", "MACROBUTTON synthetic", "EMBED synthetic", "UNKNOWN synthetic"]) rejected(binaryWord(`Synthetic \x13 ${field} \x14inert\x15.`, unicode));
  });

  it.each([false, true])("validates fields across genuine CLX piece boundaries (UTF-16LE=%s)", unicode => {
    expect(() => validateWorkspaceDoc(fragmentedWord("\x13 PAGE \x141\x15", unicode))).not.toThrow();
    rejected(fragmentedWord("\x13 INCLUDETEXT synthetic.invalid \x14inert\x15", unicode));
  });

  it.each([false, true])("rejects scalar URL operands and unsupported switches across logical pieces (UTF-16LE=%s)", unicode => {
    for (const field of ["PAGE https://synthetic.invalid", "PAGE \\* https://synthetic.invalid", "PAGE \\@ yyyy", "PAGE \\*", "DATE \\@ \"https://synthetic.invalid\"", "DATE \\@ \"unterminated"]) rejected(fragmentedWord(`\x13 ${field} \x141\x15`, unicode));
    rejected(fragmentedWord("\x13 DDEAUTO synthetic inert \x14cached\x15", unicode));
  });

  it.each([4, 5, 7, 8, 9, 10])("requires exact coverage of supported story index %s including final separator", index => {
    const bytes = binaryWord("Main\rOther\r\r"), word = sectorAt(0);
    bytes.writeUInt32LE(5, word + 64 + 3 * 4); bytes.writeUInt32LE(6, word + 64 + index * 4);
    expect(() => validateWorkspaceDoc(bytes)).not.toThrow();
    for (const count of [0, 5, 7, 0xffffffff, 5_000_001]) {
      const changed = Buffer.from(bytes); changed.writeUInt32LE(count, word + 64 + index * 4); rejected(changed);
    }
  });

  it("admits multiple supported stories only with their exact summed terminal CP", () => {
    const bytes = binaryWord("Main\rFoot\rHead\r\r"), word = sectorAt(0);
    bytes.writeUInt32LE(5, word + 64 + 3 * 4); bytes.writeUInt32LE(5, word + 64 + 4 * 4); bytes.writeUInt32LE(5, word + 64 + 5 * 4);
    expect(() => validateWorkspaceDoc(bytes)).not.toThrow();
    bytes.writeUInt32LE(5_000_000, word + 64 + 4 * 4); rejected(bytes);
  });

  it.each([0x00c1, 0x00d9, 0x0101, 0x010c, 0x0112])("preserves supported nFib %s without treating the FIB length as fcMin", nFib => {
    for (const unicode of [false, true]) {
      const bytes = binaryWord("Synthetic\r", unicode); bytes.writeUInt16LE(nFib, sectorAt(0) + 2);
      expect(() => validateWorkspaceDoc(bytes)).not.toThrow();
      const changed = Buffer.from(bytes); changed.writeUInt32LE(changed.readUInt32LE(sectorAt(0) + 28) - 1, sectorAt(0) + 28); rejected(changed);
    }
  });

  it.each([false, true])("rejects malformed and unterminated field structures (UTF-16LE=%s)", unicode => {
    for (const text of ["\x13 PAGE", "\x14orphan\x15", "\x15orphan"]) rejected(binaryWord(text, unicode));
  });

  it("revalidates actual queued originals after caller memory changes without reaching a converter", async () => {
    for (const convert of [inspectWorkspaceWord, (bytes: Buffer) => workspaceWordPdf(bytes, WORKSPACE_DOC_MIME), (bytes: Buffer) => workspaceNativePdf(bytes, WORKSPACE_DOC_MIME)]) {
      const bytes = binaryWord(); expect(() => validateWorkspaceDoc(bytes)).not.toThrow();
      const result = convert(bytes);
      bytes.writeInt32LE(-1, sectorAt(0) + 24);
      await expect(result).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
  });

  it("rejects wrong retained MIME and malformed public-API inputs without native conversion", async () => {
    await expect(async () => workspaceWordPdf(binaryWord(), "application/pdf")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(workspaceNativePdf(binaryWord(), "application/pdf")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // Direct shared-wrapper callers cannot evade the queued snapshot validator.
    await expect(workspaceNativePdf(mutated(b => b.writeInt32LE(-1, sectorAt(0) + 24)), WORKSPACE_DOC_MIME)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(workspaceNativePdf(Buffer.from("PK\x03\x04"), WORKSPACE_DOC_MIME)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    for (const bytes of [Buffer.alloc(0), binaryWord().subarray(0, 512)]) {
      await expect(async () => inspectWorkspaceWord(bytes)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(async () => workspaceWordPdf(bytes, WORKSPACE_DOC_MIME)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
  });
});

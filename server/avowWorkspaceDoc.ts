import { TRPCError } from "@trpc/server";
import { workspaceNativePdf } from "./avowWorkspaceDocx";

export const WORKSPACE_DOC_MIME = "application/msword" as const;
export const MAX_WORKSPACE_DOC_BYTES = 20 * 1024 * 1024;
export const MAX_WORKSPACE_DOC_EXPANDED_BYTES = 100 * 1024 * 1024;
export const MAX_WORKSPACE_DOC_ENTRIES = 2000;
const FREE = 0xffffffff;
const FAT = 0xfffffffd;
const DIFAT = 0xfffffffc;
const END = 0xfffffffe;
const MAGIC = Buffer.from("d0cf11e0a1b11ae1", "hex");
const utf16 = new TextDecoder("utf-16le", { fatal: true });
const unsupported = (): never => {
  throw new TRPCError({ code: "BAD_REQUEST", message: "Unsupported Word 97–2003 binary document. Use an unencrypted, unsigned static .doc without macros, embedded objects, external fields or malformed content (20 MiB original, 100 MiB expanded, 2,000 entries maximum). Nothing was converted or replaced." });
};
function check(value: unknown): asserts value { if (!value) throw new Error("Invalid binary Word document"); }
const u16 = (bytes: Buffer, offset: number) => bytes.readUInt16LE(offset);
const u32 = (bytes: Buffer, offset: number) => bytes.readUInt32LE(offset);
const allowedStreams = new Set(["worddocument", "0table", "1table", "data", "\x01compobj", "\x01ole", "\x05summaryinformation", "\x05documentsummaryinformation"]);

type Entry = { name: string; type: number; start: number; size: number; left: number; right: number; child: number };
function compoundStreams(bytes: Buffer) {
  check(bytes.length >= 512 && isLegacyWord(bytes));
  const version = u16(bytes, 26), shift = u16(bytes, 30);
  check(u16(bytes, 28) === 0xfffe && ((version === 3 && shift === 9) || (version === 4 && shift === 12)) && u16(bytes, 32) === 6);
  check(bytes.subarray(34, 40).every(byte => byte === 0));
  const sectorSize = 2 ** shift, count = bytes.length / sectorSize - 1;
  check(Number.isInteger(count) && count > 0);
  check(version !== 3 || u32(bytes, 40) === 0);
  const sector = (id: number) => { check(id < count); return bytes.subarray((id + 1) * sectorSize, (id + 2) * sectorSize); };
  const owned = new Set<number>();
  const reserve = (id: number) => { check(id < count && !owned.has(id)); owned.add(id); };
  const fatIds: number[] = [];
  const addFat = (id: number) => { if (id !== FREE) { check(id < count && fatIds.length < count); fatIds.push(id); } };
  for (let i = 0; i < 109; i++) addFat(u32(bytes, 76 + i * 4));
  const difatCount = u32(bytes, 72); check(difatCount <= count);
  let nextDifat = u32(bytes, 68);
  const difatIds: number[] = [];
  for (let i = 0; i < difatCount; i++) {
    reserve(nextDifat); difatIds.push(nextDifat);
    const data = sector(nextDifat);
    for (let p = 0; p < sectorSize - 4; p += 4) addFat(u32(data, p));
    nextDifat = u32(data, sectorSize - 4);
  }
  check(difatCount === 0 ? nextDifat === END || nextDifat === FREE : nextDifat === END);
  check(fatIds.length === u32(bytes, 44) && fatIds.length > 0 && fatIds.length * (sectorSize / 4) >= count);
  const fat = new Uint32Array(count); fat.fill(FREE);
  // FAT entries are indexed by their position in DIFAT, not by physical FAT SID.
  fatIds.forEach((id, ordinal) => {
    reserve(id); const data = sector(id);
    for (let i = 0; i < sectorSize / 4 && ordinal * (sectorSize / 4) + i < count; i++) fat[ordinal * (sectorSize / 4) + i] = u32(data, i * 4);
  });
  for (const id of fatIds) check(fat[id] === FAT);
  for (const id of difatIds) check(fat[id] === DIFAT);
  const chain = (start: number, expected?: number) => {
    if (expected === 0) { check(start === END || start === FREE); return [] as number[]; }
    const result: number[] = []; let id = start;
    while (id !== END) {
      reserve(id); result.push(id); check(result.length <= count && (expected === undefined || result.length <= expected)); id = fat[id];
    }
    check(result.length > 0 && (expected === undefined || result.length === expected)); return result;
  };
  const join = (ids: number[]) => Buffer.concat(ids.map(sector));
  const regular = (start: number, size: number) => {
    check(Number.isSafeInteger(size) && size >= 0 && size <= MAX_WORKSPACE_DOC_EXPANDED_BYTES);
    return join(chain(start, Math.ceil(size / sectorSize))).subarray(0, size);
  };
  const directoryIds = chain(u32(bytes, 48));
  check(version !== 4 || directoryIds.length === u32(bytes, 40));
  const directory = join(directoryIds); check(directory.length / 128 <= MAX_WORKSPACE_DOC_ENTRIES);
  const entries: Entry[] = [];
  for (let p = 0; p < directory.length; p += 128) {
    const type = directory[p + 66], chars = u16(directory, p + 64);
    if (type === 0) { entries.push({ name: "", type, start: END, size: 0, left: FREE, right: FREE, child: FREE }); continue; }
    check((type === 2 || type === 5) && chars >= 2 && chars <= 64 && chars % 2 === 0 && u16(directory, p + chars - 2) === 0 && directory[p + 67] <= 1);
    const name = utf16.decode(directory.subarray(p, p + chars - 2)); check(name.length > 0 && !/[\x00\\/:!]/.test(name));
    const size = Number(directory.readBigUInt64LE(p + 120)); check(Number.isSafeInteger(size) && size <= MAX_WORKSPACE_DOC_EXPANDED_BYTES);
    check(version !== 3 || u32(directory, p + 124) === 0);
    entries.push({ name, type, size, start: u32(directory, p + 116), left: u32(directory, p + 68), right: u32(directory, p + 72), child: u32(directory, p + 76) });
  }
  const root = entries[0]; check(root?.type === 5 && root.name === "Root Entry" && root.left === FREE && root.right === FREE);
  const reached = new Set<number>(), names = new Set<string>(), pending = [root.child];
  while (pending.length) {
    const id = pending.pop()!; if (id === FREE) continue;
    check(id > 0 && id < entries.length && !reached.has(id)); reached.add(id);
    const entry = entries[id], name = entry.name.toLowerCase();
    check(entry.type === 2 && entry.child === FREE && allowedStreams.has(name) && !names.has(name)); names.add(name);
    pending.push(entry.left, entry.right); check(pending.length <= MAX_WORKSPACE_DOC_ENTRIES);
  }
  for (let i = 1; i < entries.length; i++) check(entries[i].type === 0 || reached.has(i));
  check(u32(bytes, 56) === 4096);
  const miniFatSectors = u32(bytes, 64); check(miniFatSectors <= count);
  const miniFat = regular(u32(bytes, 60), miniFatSectors * sectorSize);
  const miniStream = regular(root.start, root.size); check(miniStream.length % 64 === 0);
  const miniOwned = new Set<number>();
  const streams = new Map<string, Buffer>(); let total = 0;
  for (const id of Array.from(reached)) {
    const entry = entries[id]; total += entry.size; check(total <= MAX_WORKSPACE_DOC_EXPANDED_BYTES);
    let content: Buffer;
    if (entry.size === 0) { check(entry.start === END || entry.start === FREE); content = Buffer.alloc(0); }
    else if (entry.size >= 4096) content = regular(entry.start, entry.size);
    else {
      const ids: number[] = []; let sid = entry.start;
      while (sid !== END) {
        check(sid < miniFat.length / 4 && (sid + 1) * 64 <= miniStream.length && !miniOwned.has(sid));
        miniOwned.add(sid); ids.push(sid); check(ids.length <= Math.ceil(entry.size / 64)); sid = u32(miniFat, sid * 4);
      }
      check(ids.length === Math.ceil(entry.size / 64));
      content = Buffer.concat(ids.map(sid => miniStream.subarray(sid * 64, (sid + 1) * 64))).subarray(0, entry.size);
    }
    streams.set(entry.name.toLowerCase(), content);
  }
  // This root OLE stream is passive Word metadata, not an embedded/link object.
  const ole = streams.get("\x01ole");
  if (ole) check(ole.equals(Buffer.from("0100000200000000000000000000000000000000", "hex")));
  return streams;
}

const passiveFields = new Set(["PAGE", "NUMPAGES", "DATE", "TIME", "CREATEDATE", "SAVEDATE", "PRINTDATE", "AUTHOR", "TITLE", "SUBJECT", "FILENAME", "USERNAME", "USERINITIALS", "DOCPROPERTY", "SEQ", "REF", "PAGEREF", "FORMTEXT", "FORMCHECKBOX", "FORMDROPDOWN", "MERGEFIELD", "QUOTE", "IF", "=", "STYLEREF", "TOC", "TOA", "INDEX"]);
const scalarFields = new Set(["PAGE", "NUMPAGES", "DATE", "TIME", "CREATEDATE", "SAVEDATE", "PRINTDATE"]);
const scalarFormats = new Set(["MERGEFORMAT", "CHARFORMAT", "ARABIC", "ROMAN", "ALPHABETIC", "ORDINAL", "CARDTEXT", "ORDTEXT", "HEX", "DOLLARTEXT"]);
function admitFields(text: string) {
  const fields: { instruction: string; result: boolean }[] = [];
  const verify = (instruction: string) => {
    const command = /^\s*([A-Za-z]+|=)(?:\s|$)/.exec(instruction)?.[1]?.toUpperCase();
    check(command && passiveFields.has(command) && instruction.length <= 16384);
    if (scalarFields.has(command)) {
      // Scalar page/date fields take switches, never filenames or URL operands.
      // Keep quoted date/number pictures and ordinary Word formatting switches.
      const tokens = instruction.trim().match(/"[^"]*"|[^\s"]+/g)!;
      check(tokens.join(" ") === instruction.trim().replace(/\s+/g, " "));
      for (let i = 1; i < tokens.length; i += 2) {
        const argument = tokens[i + 1]; check(argument);
        if (tokens[i] === "\\*") check(scalarFormats.has(argument.toUpperCase()));
        else {
          check(tokens[i] === "\\#" || (tokens[i] === "\\@" && command !== "PAGE" && command !== "NUMPAGES"));
          check(argument.length <= 256 && !/(?:[A-Za-z][A-Za-z0-9+.-]*:\/\/|\\\\|\/\/)/.test(argument));
          check(tokens[i] === "\\@" ? /^["A-Za-z0-9 :.,/\-]+$/.test(argument) : /^["0-9 #.,%+\-()]+$/.test(argument));
        }
      }
    }
  };
  for (const character of text) {
    if (character === "\x13") { check(fields.length < 32); fields.push({ instruction: "", result: false }); }
    else if (character === "\x14") { const current = fields.at(-1); check(current && !current.result); verify(current.instruction); current.result = true; }
    else if (character === "\x15") { const current = fields.pop(); check(current); if (!current.result) verify(current.instruction); }
    else { const current = fields.at(-1); if (current && !current.result) { current.instruction += character; check(current.instruction.length <= 16384); } }
  }
  check(fields.length === 0);
}

/** Complete bounded container/text admission before starting any converter. */
export function validateWorkspaceDoc(bytes: Buffer): void {
  check(Buffer.isBuffer(bytes) && bytes.length <= MAX_WORKSPACE_DOC_BYTES);
  const streams = compoundStreams(bytes), word = streams.get("worddocument");
  check(word && word.length >= 154 && u16(word, 0) === 0xa5ec);
  check([0x00c1, 0x00d9, 0x0101, 0x010c, 0x0112].includes(u16(word, 2)));
  const flags = u16(word, 10); check(!(flags & 0x8103) && u32(word, 14) === 0);
  const fcMin = word.readInt32LE(24), fcMac = word.readInt32LE(28);
  check(fcMin >= 0 && fcMac >= fcMin && fcMac <= word.length);
  const table = streams.get(flags & 0x0200 ? "1table" : "0table"); check(table && table.length > 0);
  let offset = 32;
  const csw = u16(word, offset); check(csw === 14); offset += 2 + csw * 2;
  const clw = u16(word, offset); check(clw === 22); const lw = offset + 2; offset += 2 + clw * 4;
  check(u32(word, lw + 6 * 4) === 0); // No legacy macro story.
  // MS-DOC PlcPcd: non-main stories add one final separating character.
  const mainStory = word.readInt32LE(lw + 3 * 4); check(mainStory > 0 && mainStory <= 5_000_000);
  let otherStories = 0;
  for (const index of [4, 5, 7, 8, 9, 10]) {
    const characters = word.readInt32LE(lw + index * 4); check(characters >= 0 && characters <= 5_000_000);
    otherStories += characters;
  }
  const storyLength = mainStory + otherStories + (otherStories > 0 ? 1 : 0); check(storyLength <= 5_000_000);
  const pairs = u16(word, offset); offset += 2;
  check(pairs >= 93 && pairs <= 183 && offset + pairs * 8 <= word.length);
  for (let i = 0; i < pairs; i++) {
    const fc = u32(word, offset + i * 8), length = u32(word, offset + i * 8 + 4);
    check(length === 0 || fc + length <= table.length);
  }
  const fcClx = u32(word, offset + 33 * 8), lcbClx = u32(word, offset + 33 * 8 + 4);
  check(lcbClx >= 5 && fcClx + lcbClx <= table.length);
  const clx = table.subarray(fcClx, fcClx + lcbClx); let pos = 0;
  while (clx[pos] === 1) { check(pos + 3 <= clx.length); pos += 3 + u16(clx, pos + 1); check(pos < clx.length); }
  check(clx[pos] === 2 && pos + 5 <= clx.length);
  const plcLength = u32(clx, pos + 1); pos += 5;
  check(pos + plcLength === clx.length && plcLength >= 16 && (plcLength - 4) % 12 === 0);
  const plc = clx.subarray(pos), pieces = (plcLength - 4) / 12; check(pieces <= 100000 && u32(plc, 0) === 0);
  check(u32(plc, pieces * 4) === storyLength);
  const chunks: string[] = []; let textLength = 0;
  for (let i = 0; i < pieces; i++) {
    const first = u32(plc, i * 4), last = u32(plc, (i + 1) * 4); check(last > first && last <= 5_000_000);
    const encoded = u32(plc, 4 * (pieces + 1) + i * 8 + 2); check(!(encoded & 0x80000000));
    const compressed = !!(encoded & 0x40000000), address = encoded & 0x3fffffff;
    check(!compressed || address % 2 === 0);
    const start = compressed ? address / 2 : address, length = (last - first) * (compressed ? 1 : 2);
    check(start >= fcMin && start + length <= fcMac);
    const part = word.subarray(start, start + length);
    chunks.push(compressed ? part.toString("latin1") : utf16.decode(part)); textLength += last - first; check(textLength <= 5_000_000);
  }
  admitFields(chunks.join(""));
}
export async function inspectWorkspaceWord(bytes: Buffer): Promise<{ mimeType: typeof WORKSPACE_DOC_MIME; pages: number }> {
  try { validateWorkspaceDoc(bytes); } catch { return unsupported(); }
  const result = await workspaceNativePdf(bytes, WORKSPACE_DOC_MIME);
  return { mimeType: WORKSPACE_DOC_MIME, pages: result.pages };
}
export async function workspaceWordPdf(bytes: Buffer, expectedMime: string) {
  if (expectedMime !== WORKSPACE_DOC_MIME) throw new TRPCError({ code: "BAD_REQUEST", message: "The retained Word format does not match its verified original. No frozen version was replaced." });
  try { validateWorkspaceDoc(bytes); } catch { return unsupported(); }
  return workspaceNativePdf(bytes, WORKSPACE_DOC_MIME);
}
export function isLegacyWord(bytes: Buffer) { return Buffer.isBuffer(bytes) && bytes.length >= 8 && bytes.subarray(0, 8).equals(MAGIC); }

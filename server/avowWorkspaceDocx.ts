import { TRPCError } from "@trpc/server";
import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFRef,
} from "pdf-lib";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { constants } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { SaxesParser, type SaxesTagNS } from "saxes";
import { validateAvowSignablePdf } from "./avowprintSeal";
import { AVOW_DOCX_MIME, AVOW_WORD_MAX_BYTES } from "../shared/avowUpload";

export const WORKSPACE_DOCX_MIME = AVOW_DOCX_MIME;
export const MAX_WORKSPACE_DOCX_BYTES = AVOW_WORD_MAX_BYTES;
export const MAX_WORKSPACE_DOCX_EXPANDED_BYTES = 100 * 1024 * 1024;
export const MAX_WORKSPACE_DOCX_ENTRIES = 2000;
const MAX_RATIO = 200;
const MAX_XML_BYTES = 16 * 1024 * 1024;
const MAX_PDF_BYTES = 150 * 1024 * 1024;
const MAX_PAGES = 250;
const CONVERTER = "/usr/lib/libreoffice/program/soffice.bin";
const GUARD = "/usr/local/bin/avow-docx-guard";
const TIMEOUT_MS = 120_000;
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const BIBLIOGRAPHY =
  "http://schemas.openxmlformats.org/officeDocument/2006/bibliography";
const CUSTOM_XML =
  "http://schemas.openxmlformats.org/officeDocument/2006/customXml";
const CUSTOM_PROPS =
  "application/vnd.openxmlformats-officedocument.customXmlProperties+xml";
const WORD_EFFECTS =
  "http://schemas.microsoft.com/office/2007/relationships/stylesWithEffects";
const invalid = (): never => {
  throw new TRPCError({
    code: "BAD_REQUEST",
    message:
      "Unsupported DOCX package. Use an unencrypted, unsigned static DOCX without macros, embedded objects, external links or malformed content (20 MiB original, 100 MiB expanded, 2,000 entries maximum). Nothing was converted or replaced.",
  });
};
const unavailable = (): never => {
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message:
      "Safe DOCX conversion is unavailable on this server. LibreOffice Writer and the Avow DOCX isolation guard must be installed. Upload a static unsigned PDF instead; nothing was converted or replaced.",
  });
};
const conversionFailed = (): never => {
  throw new TRPCError({
    code: "BAD_REQUEST",
    message:
      "DOCX could not be converted completely to a static unsigned PDF within the resource limits (250 pages, 150 MiB PDF). No pages were truncated and no frozen version was replaced.",
  });
};

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++)
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++)
    c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid package");
}
const utf8 = new TextDecoder("utf-8", { fatal: true });
function partName(name: string, directory = false) {
  check(
    name.length > 0 && name.length <= 512 && name === name.normalize("NFC")
  );
  check(!/[\\%:#?\x00-\x1f\x7f]/.test(name) && !name.startsWith("/"));
  const pieces = (directory ? name.slice(0, -1) : name).split("/");
  check(
    pieces.every(
      p => p && p !== "." && p !== ".." && !p.endsWith(".") && !p.endsWith(" ")
    )
  );
  return name;
}
function extras(bytes: Buffer) {
  let at = 0;
  while (at < bytes.length) {
    check(at + 4 <= bytes.length);
    const kind = bytes.readUInt16LE(at),
      length = bytes.readUInt16LE(at + 2);
    // ZIP64, alternate Unicode names, encryption and patched data are not supported.
    check(![1, 0x7075, 0x6375, 0x9901, 0x0017].includes(kind));
    at += 4 + length;
    check(at <= bytes.length);
  }
}
type Entry = { name: string; bytes: Buffer };
/** Parse both directory and local records BEFORE inflating. JSZip alone hides
 * duplicate/traversal names and can inflate before applying caller limits. */
function unzip(bytes: Buffer): Map<string, Buffer> {
  check(bytes.length >= 22 && bytes.readUInt32LE(0) === 0x04034b50);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (
      bytes.readUInt32LE(i) === 0x06054b50 &&
      i + 22 + bytes.readUInt16LE(i + 20) === bytes.length
    ) {
      end = i;
      break;
    }
  }
  check(
    end >= 0 &&
      bytes.readUInt16LE(end + 4) === 0 &&
      bytes.readUInt16LE(end + 6) === 0
  );
  const count = bytes.readUInt16LE(end + 10),
    directorySize = bytes.readUInt32LE(end + 12),
    directoryAt = bytes.readUInt32LE(end + 16);
  check(
    count > 0 &&
      count <= MAX_WORKSPACE_DOCX_ENTRIES &&
      count === bytes.readUInt16LE(end + 8)
  );
  check(directoryAt + directorySize === end && directoryAt > 0);
  const records: {
    name: string;
    compressed: number;
    expanded: number;
    crc: number;
    flags: number;
    method: number;
    offset: number;
    directory: boolean;
  }[] = [];
  const names = new Set<string>();
  let at = directoryAt,
    total = 0;
  for (let i = 0; i < count; i++) {
    check(at + 46 <= end && bytes.readUInt32LE(at) === 0x02014b50);
    const flags = bytes.readUInt16LE(at + 8),
      method = bytes.readUInt16LE(at + 10);
    const compressed = bytes.readUInt32LE(at + 20),
      expanded = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28),
      extraLength = bytes.readUInt16LE(at + 30),
      commentLength = bytes.readUInt16LE(at + 32);
    const next = at + 46 + nameLength + extraLength + commentLength;
    check(
      next <= end &&
        bytes.readUInt16LE(at + 34) === 0 &&
        bytes.readUInt16LE(at + 6) <= 20
    );
    check(
      (flags & ~0x080e) === 0 &&
        (method === 0 || method === 8) &&
        (method !== 0 || (flags & 6) === 0)
    );
    const nameBytes = bytes.subarray(at + 46, at + 46 + nameLength);
    check(flags & 0x800 || nameBytes.every(b => b < 128));
    const name = utf8.decode(nameBytes),
      directory = name.endsWith("/");
    partName(name, directory);
    const folded = name.toLowerCase();
    check(!names.has(folded));
    names.add(folded);
    const unixType = (bytes.readUInt32LE(at + 38) >>> 16) & 0xf000;
    check(unixType === 0 || unixType === (directory ? 0x4000 : 0x8000));
    check(!directory || (expanded === 0 && compressed === 0));
    check(
      expanded <= MAX_WORKSPACE_DOCX_EXPANDED_BYTES &&
        expanded <= Math.max(1, compressed) * MAX_RATIO
    );
    total += expanded;
    check(total <= MAX_WORKSPACE_DOCX_EXPANDED_BYTES);
    extras(
      bytes.subarray(at + 46 + nameLength, at + 46 + nameLength + extraLength)
    );
    records.push({
      name,
      flags,
      method,
      compressed,
      expanded,
      crc: bytes.readUInt32LE(at + 16),
      offset: bytes.readUInt32LE(at + 42),
      directory,
    });
    at = next;
  }
  check(at === end);
  const entries: Entry[] = [];
  let localEnd = 0;
  for (const r of records.sort((a, b) => a.offset - b.offset)) {
    at = r.offset;
    check(
      at === localEnd &&
        at + 30 <= directoryAt &&
        bytes.readUInt32LE(at) === 0x04034b50
    );
    check(
      bytes.readUInt16LE(at + 4) <= 20 &&
        bytes.readUInt16LE(at + 6) === r.flags &&
        bytes.readUInt16LE(at + 8) === r.method
    );
    const nameLength = bytes.readUInt16LE(at + 26),
      extraLength = bytes.readUInt16LE(at + 28);
    const dataAt = at + 30 + nameLength + extraLength;
    check(
      dataAt + r.compressed <= directoryAt &&
        utf8.decode(bytes.subarray(at + 30, at + 30 + nameLength)) === r.name
    );
    extras(bytes.subarray(at + 30 + nameLength, dataAt));
    const localCrc = bytes.readUInt32LE(at + 14),
      localCompressed = bytes.readUInt32LE(at + 18),
      localExpanded = bytes.readUInt32LE(at + 22);
    if (!(r.flags & 8))
      check(
        localCrc === r.crc &&
          localCompressed === r.compressed &&
          localExpanded === r.expanded
      );
    else
      check(
        (localCrc === 0 || localCrc === r.crc) &&
          (localCompressed === 0 || localCompressed === r.compressed) &&
          (localExpanded === 0 || localExpanded === r.expanded)
      );
    localEnd = dataAt + r.compressed;
    if (r.flags & 8) {
      if (
        localEnd + 4 <= directoryAt &&
        bytes.readUInt32LE(localEnd) === 0x08074b50
      )
        localEnd += 4;
      check(
        localEnd + 12 <= directoryAt &&
          bytes.readUInt32LE(localEnd) === r.crc &&
          bytes.readUInt32LE(localEnd + 4) === r.compressed &&
          bytes.readUInt32LE(localEnd + 8) === r.expanded
      );
      localEnd += 12;
    }
    const compressed = bytes.subarray(dataAt, dataAt + r.compressed);
    let data: Buffer;
    if (r.method === 0) data = Buffer.from(compressed);
    else {
      // @types/node omits the documented info:true synchronous return shape.
      const output = inflateRawSync(compressed, {
        maxOutputLength: Math.max(1, r.expanded),
        info: true,
      }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
      check(output.engine.bytesWritten === r.compressed);
      data = output.buffer;
    }
    check(data.length === r.expanded && crc32(data) === r.crc);
    if (!r.directory) entries.push({ name: r.name, bytes: data });
  }
  check(localEnd === directoryAt);
  return new Map(entries.map(e => [e.name, e.bytes]));
}

function xmlText(bytes: Buffer) {
  check(bytes.length > 0 && bytes.length <= MAX_XML_BYTES);
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder("utf-16le", { fatal: true }).decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder("utf-16be", { fatal: true }).decode(bytes);
  return utf8.decode(bytes);
}
function attrs(tag: SaxesTagNS) {
  return Object.fromEntries(
    Object.values(tag.attributes)
      .filter(a => a.uri !== "http://www.w3.org/2000/xmlns/")
      .map(a => [a.local, a.value])
  );
}
type Xml = {
  root: { local: string; uri: string };
  tags: { local: string; uri: string; attr: Record<string, string> }[];
  references: string[];
  body: boolean;
};
function parseXml(bytes: Buffer): Xml {
  const parser = new SaxesParser({ xmlns: true });
  let depth = 0,
    nodes = 0,
    root: Xml["root"] | undefined,
    body = false,
    instructionDepth = 0;
  const tags: Xml["tags"] = [],
    references: string[] = [],
    fields: string[] = [];
  function field(value: string) {
    // Only passive scalar fields. Hyperlinks, TOC navigation, DDE, INCLUDE*,
    // DATABASE, LINK and unknown fields are rejected, never silently stripped.
    check(
      /^\s*(PAGE|NUMPAGES|SECTIONPAGES|DATE|TIME|CREATEDATE|SAVEDATE|PRINTDATE)(?:\s|$)/i.test(
        value
      )
    );
    check(
      !/\b(?:DDE|DDEAUTO|LINK|INCLUDETEXT|INCLUDEPICTURE|DATABASE|HYPERLINK|MACROBUTTON)\b|:\/\/|\\\\/i.test(
        value
      )
    );
  }
  parser.on("error", error => {
    throw error;
  });
  parser.on("doctype", () => {
    throw new Error("DTD forbidden");
  });
  parser.on("processinginstruction", () => {
    throw new Error("PI forbidden");
  });
  parser.on("xmldecl", decl => {
    check(
      decl.version === "1.0" &&
        (!decl.encoding || /^utf-(?:8|16|16le|16be)$/i.test(decl.encoding))
    );
  });
  parser.on("opentag", tag => {
    check(++depth <= 128 && ++nodes <= 250_000);
    if (!root) root = { local: tag.local, uri: tag.uri };
    const attr = attrs(tag);
    if (root.uri === CT || root.uri === REL) {
      check(
        depth <= 2 &&
          tag.uri === root.uri &&
          Object.values(tag.attributes).every(
            a => a.uri === "" || a.uri === "http://www.w3.org/2000/xmlns/"
          )
      );
      check(tags.length < 4000);
      tags.push({ local: tag.local, uri: tag.uri, attr });
    }
    check(
      !/^(?:script|OLEObject|object|control|altChunk|subDoc|attachedTemplate|hyperlink|dataBinding)$/i.test(
        tag.local
      )
    );
    if (tag.uri === W && tag.local === "body") {
      check(
        !body && depth === 2 && root.local === "document" && root.uri === W
      );
      body = true;
    }
    for (const a of Object.values(tag.attributes)) {
      if (a.uri === "http://www.w3.org/2000/xmlns/") continue;
      check(!/^(?:src|href|codebase|onload|onclick)$/i.test(a.local));
      if (
        (a.uri === R && ["id", "embed", "link"].includes(a.local)) ||
        a.local === "relid"
      )
        references.push(a.value);
    }
    if (tag.uri === W && tag.local === "fldSimple") field(attr.instr ?? "");
    if (tag.uri === W && tag.local === "fldChar") {
      if (attr.fldCharType === "begin") {
        check(fields.length < 16);
        fields.push("");
      } else if (attr.fldCharType === "end") {
        check(fields.length);
        field(fields.pop()!);
      } else check(attr.fldCharType === "separate" && fields.length);
    }
    if (tag.uri === W && tag.local === "instrText") {
      check(fields.length && !instructionDepth);
      instructionDepth = depth;
    }
  });
  parser.on("text", text => {
    if (root?.uri === CT || root?.uri === REL) check(!text.trim());
    if (instructionDepth) {
      fields[fields.length - 1] += text;
      check(fields[fields.length - 1].length <= 4096);
    }
  });
  parser.on("cdata", text => {
    if (instructionDepth) {
      fields[fields.length - 1] += text;
      check(fields[fields.length - 1].length <= 4096);
    }
  });
  parser.on("closetag", () => {
    if (depth === instructionDepth) instructionDepth = 0;
    depth--;
  });
  parser.write(xmlText(bytes)).close();
  check(root && depth === 0 && fields.length === 0);
  return { root, tags, references, body };
}

const MAIN_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
const XML_TYPES = new Set([
  MAIN_TYPE,
  "application/vnd.openxmlformats-package.relationships+xml",
  "application/vnd.openxmlformats-package.core-properties+xml",
  "application/vnd.openxmlformats-officedocument.extended-properties+xml",
  "application/vnd.openxmlformats-officedocument.custom-properties+xml",
  ...[
    "styles",
    "numbering",
    "settings",
    "fontTable",
    "header",
    "footer",
    "footnotes",
    "endnotes",
    "comments",
    "webSettings",
  ].map(
    n =>
      `application/vnd.openxmlformats-officedocument.wordprocessingml.${n}+xml`
  ),
  "application/vnd.openxmlformats-officedocument.theme+xml",
  "application/vnd.ms-word.stylesWithEffects+xml",
  CUSTOM_PROPS,
]);
const IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/bmp",
  "image/tiff",
  "image/x-wmf",
  "image/x-emf",
]);
const REL_TYPES = new Set([
  ...[
    "officeDocument",
    "styles",
    "stylesWithEffects",
    "numbering",
    "settings",
    "fontTable",
    "theme",
    "image",
    "header",
    "footer",
    "footnotes",
    "endnotes",
    "comments",
    "webSettings",
    "extended-properties",
    "custom-properties",
  ].map(n => `${R}/${n}`),
  `${REL}/metadata/core-properties`,
  `${REL}/metadata/thumbnail`,
  `${R}/customXml`,
  `${R}/customXmlProps`,
  WORD_EFFECTS,
]);
function relationshipSource(name: string) {
  if (name === "_rels/.rels") return "";
  const match = /^(.*\/)?_rels\/([^/]+)\.rels$/.exec(name);
  check(match);
  return `${match[1] ?? ""}${match[2]}`;
}
function targetPart(source: string, target: string) {
  check(target && target.length <= 512 && !/[\\:#?\x00-\x1f\x7f]/.test(target));
  // OPC targets may percent-encode spaces, but not separators, traversal or
  // a second encoding. Resolve legitimate ../ paths only inside the package.
  const decoded = decodeURIComponent(target);
  check(!/%|\\|:|#|\?|\x00/.test(decoded) && !/%(?:2f|5c|2e)/i.test(target));
  const base = source ? path.posix.dirname(source) : ".";
  const name = path.posix.normalize(
    decoded.startsWith("/") ? decoded.slice(1) : path.posix.join(base, decoded)
  );
  return partName(name);
}
/** Only the empty bibliography store Word adds by default is supported. Never
 * admit arbitrary custom XML, data bindings, schema downloads or XSL execution.
 * These nonvisual parts are validated, then omitted from the disposable input. */
function emptyWordMetadata(bytes: Buffer, properties: boolean) {
  const parser = new SaxesParser({ xmlns: true });
  let depth = 0,
    count = 0;
  const sequence = properties
    ? ["datastoreItem", "schemaRefs", "schemaRef"]
    : ["Sources"];
  parser.on("error", error => {
    throw error;
  });
  parser.on("opentag", tag => {
    check(++depth === ++count && count <= sequence.length);
    check(
      tag.local === sequence[count - 1] &&
        tag.uri === (properties ? CUSTOM_XML : BIBLIOGRAPHY)
    );
    const attributes = Object.values(tag.attributes).filter(
      a => a.uri !== "http://www.w3.org/2000/xmlns/"
    );
    if (!properties) {
      check(
        attributes.every(
          a =>
            a.uri === "" &&
            ((a.local === "SelectedStyle" &&
              /^\/[a-z0-9_-]+\.XSL$/i.test(a.value)) ||
              (a.local === "StyleName" && /^[a-z0-9 _-]{1,80}$/i.test(a.value)))
        )
      );
    } else if (count === 1) {
      check(
        attributes.length === 1 &&
          attributes[0].uri === CUSTOM_XML &&
          attributes[0].local === "itemID" &&
          /^\{[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\}$/i.test(
            attributes[0].value
          )
      );
    } else if (count === 2) check(attributes.length === 0);
    else
      check(
        attributes.length === 1 &&
          attributes[0].uri === CUSTOM_XML &&
          attributes[0].local === "uri" &&
          attributes[0].value === BIBLIOGRAPHY
      );
  });
  parser.on("text", text => check(!text.trim()));
  parser.on("cdata", text => check(!text.trim()));
  parser.on("closetag", () => {
    depth--;
  });
  parser.write(xmlText(bytes)).close();
  check(depth === 0 && count === sequence.length);
}
function manifestXml(root: string, uri: string, tags: Xml["tags"]) {
  const escape = (value: string) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/"/g, "&quot;")
      .replace(/\r/g, "&#13;")
      .replace(/\n/g, "&#10;")
      .replace(/\t/g, "&#9;");
  return Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?><${root} xmlns="${uri}">${tags
      .map(
        t =>
          `<${t.local}${Object.entries(t.attr)
            .map(([name, value]) => ` ${name}="${escape(value)}"`)
            .join("")}/>`
      )
      .join("")}</${root}>`
  );
}
/** Repack only already bounded/CRC-checked entries, never extract to a path. */
function conversionPackage(parts: Map<string, Buffer>) {
  const local: Buffer[] = [],
    central: Buffer[] = [];
  let offset = 0,
    directorySize = 0;
  for (const [filename, data] of Array.from(parts)) {
    const name = Buffer.from(filename),
      compressed = deflateRawSync(data),
      crc = crc32(data);
    const header = Buffer.alloc(30),
      directory = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x800, 6);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    directory.writeUInt32LE(0x02014b50);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(0x800, 8);
    directory.writeUInt16LE(8, 10);
    directory.writeUInt32LE(crc, 16);
    directory.writeUInt32LE(compressed.length, 20);
    directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(offset, 42);
    local.push(header, name, compressed);
    central.push(directory, name);
    offset += header.length + name.length + compressed.length;
    directorySize += directory.length + name.length;
    check(offset + directorySize + 22 <= MAX_WORKSPACE_DOCX_BYTES);
  }
  const directory = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(parts.size, 8);
  end.writeUInt16LE(parts.size, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
function validatePackage(bytes: Buffer) {
  const parts = unzip(bytes);
  check(
    parts.has("[Content_Types].xml") &&
      parts.has("_rels/.rels") &&
      parts.has("word/document.xml")
  );
  const xml = new Map<string, Xml>();
  const metadata = new Set<string>();
  for (const [name, data] of Array.from(parts)) {
    const custom = /^customXml\/item(?:Props)?[1-9][0-9]*\.xml$/.test(name);
    check(
      name === "[Content_Types].xml" ||
        name === "_rels/.rels" ||
        /^(?:word|docProps)\//.test(name) ||
        custom ||
        /^customXml\/_rels\/item[1-9][0-9]*\.xml\.rels$/.test(name)
    );
    check(
      !/(?:vbaproject|vba|macros|activex|embeddings|_xmlsignatures|customui|\.bin$|\.docm$)/i.test(
        name
      )
    );
    if (custom) check(data.length <= 16 * 1024);
    if (/\.(?:xml|rels)$/i.test(name)) xml.set(name, parseXml(data));
    if (custom) {
      emptyWordMetadata(data, /\/itemProps/.test(name));
      metadata.add(name);
    }
    if (name === "docProps/thumbnail.jpeg") metadata.add(name);
  }
  const content = xml.get("[Content_Types].xml")!;
  check(content.root.local === "Types" && content.root.uri === CT);
  const defaults = new Map<string, string>(),
    overrides = new Map<string, string>();
  for (const tag of content.tags.slice(1)) {
    check(tag.uri === CT && Object.keys(tag.attr).length === 2);
    const type = tag.attr.ContentType;
    check(
      XML_TYPES.has(type) ||
        IMAGE_TYPES.has(type) ||
        (tag.local === "Default" &&
          [
            "application/xml",
            "image/svg+xml",
            "application/vnd.openxmlformats-officedocument.obfuscatedFont",
          ].includes(type))
    );
    if (tag.local === "Default") {
      const ext = tag.attr.Extension?.toLowerCase();
      check(ext && /^[a-z0-9]+$/.test(ext) && !defaults.has(ext));
      defaults.set(ext, type);
    } else {
      check(tag.local === "Override" && tag.attr.PartName?.startsWith("/"));
      const name = partName(tag.attr.PartName.slice(1));
      check(parts.has(name) && !overrides.has(name));
      overrides.set(name, type);
    }
  }
  check(overrides.get("word/document.xml") === MAIN_TYPE);
  const relationships = new Map<string, Map<string, string>>(),
    edges = new Map<string, string[]>();
  for (const [name, data] of Array.from(parts)) {
    if (name === "[Content_Types].xml") continue;
    const type =
      overrides.get(name) ?? defaults.get(name.split(".").pop()!.toLowerCase());
    const bibliography = /^customXml\/item[1-9][0-9]*\.xml$/.test(name);
    check(
      type &&
        (XML_TYPES.has(type) ||
          IMAGE_TYPES.has(type) ||
          (bibliography && type === "application/xml"))
    );
    if (bibliography) check(type === "application/xml" && xml.has(name));
    else if (/^customXml\/itemProps/.test(name))
      check(type === CUSTOM_PROPS && xml.has(name));
    else if (XML_TYPES.has(type)) {
      check(type !== CUSTOM_PROPS && xml.has(name));
    } else {
      check(
        /^word\/media\//.test(name) ||
          (name === "docProps/thumbnail.jpeg" && type === "image/jpeg")
      );
      const magic = data.subarray(0, 16);
      check(
        (type === "image/png" &&
          magic
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
          (type === "image/jpeg" &&
            magic[0] === 255 &&
            magic[1] === 216 &&
            magic[2] === 255) ||
          (type === "image/gif" &&
            /^GIF8[79]a/.test(magic.toString("ascii"))) ||
          (type === "image/bmp" && magic.toString("ascii", 0, 2) === "BM") ||
          (type === "image/tiff" &&
            ["49492a00", "4d4d002a"].includes(
              magic.subarray(0, 4).toString("hex")
            )) ||
          (type === "image/x-wmf" &&
            (magic.readUInt32LE(0) === 0x9ac6cdd7 ||
              magic.readUInt32LE(0) === 0x00090001)) ||
          (type === "image/x-emf" && magic.readUInt32LE(0) === 1)
      );
    }
    if (!name.endsWith(".rels")) continue;
    check(type === "application/vnd.openxmlformats-package.relationships+xml");
    const source = relationshipSource(name),
      rels = xml.get(name)!;
    check(
      (!source || parts.has(source)) &&
        rels.root.local === "Relationships" &&
        rels.root.uri === REL &&
        !relationships.has(source)
    );
    const ids = new Map<string, string>();
    for (const tag of rels.tags.slice(1)) {
      check(
        tag.local === "Relationship" &&
          tag.uri === REL &&
          tag.attr.Id &&
          !ids.has(tag.attr.Id)
      );
      check(
        Object.keys(tag.attr).every(n =>
          ["Id", "Type", "Target", "TargetMode"].includes(n)
        )
      );
      check(
        REL_TYPES.has(tag.attr.Type) &&
          (!tag.attr.TargetMode || tag.attr.TargetMode === "Internal")
      );
      if (source.startsWith("customXml/"))
        check(tag.attr.Type === `${R}/customXmlProps`);
      check(source !== "docProps/thumbnail.jpeg");
      const target = targetPart(source, tag.attr.Target);
      check(
        parts.has(target) &&
          !target.endsWith(".rels") &&
          target !== "[Content_Types].xml"
      );
      if (tag.attr.Type === `${R}/officeDocument`)
        check(source === "" && target === "word/document.xml");
      if (tag.attr.Type === `${REL}/metadata/thumbnail`)
        check(source === "" && target === "docProps/thumbnail.jpeg");
      if (tag.attr.Type === WORD_EFFECTS)
        check(
          source === "word/document.xml" &&
            overrides.get(target) ===
              "application/vnd.ms-word.stylesWithEffects+xml" &&
            xml.get(target)?.root.local === "styles" &&
            xml.get(target)?.root.uri === W
        );
      if (tag.attr.Type === `${R}/customXml`)
        check(
          source === "word/document.xml" &&
            /^customXml\/item[1-9][0-9]*\.xml$/.test(target)
        );
      if (tag.attr.Type === `${R}/customXmlProps`) {
        const match = /^customXml\/item([1-9][0-9]*)\.xml$/.exec(source);
        check(match && target === `customXml/itemProps${match[1]}.xml`);
      }
      ids.set(tag.attr.Id, target);
    }
    relationships.set(source, ids);
    edges.set(source, Array.from(ids.values()));
  }
  const rootRels = xml.get("_rels/.rels")!;
  check(
    rootRels.tags.filter(t => t.attr.Type === `${R}/officeDocument`).length ===
      1
  );
  const main = xml.get("word/document.xml")!;
  check(main.root.local === "document" && main.root.uri === W && main.body);
  for (const [name, parsed] of Array.from(xml))
    for (const id of parsed.references) check(relationships.get(name)?.has(id));
  const reachable = new Set<string>(),
    pending = [...(edges.get("") ?? [])];
  while (pending.length) {
    const next = pending.pop()!;
    if (reachable.has(next)) continue;
    reachable.add(next);
    pending.push(...(edges.get(next) ?? []));
  }
  for (const name of Array.from(parts.keys()))
    check(
      name === "[Content_Types].xml" ||
        (name.endsWith(".rels")
          ? !relationshipSource(name) || reachable.has(relationshipSource(name))
          : reachable.has(name))
    );
  if (!metadata.size) return bytes;
  // Removing metadata must not remove displayed relationships or bound content.
  for (const [source, parsed] of Array.from(xml))
    for (const id of parsed.references)
      check(!metadata.has(relationships.get(source)!.get(id)!));
  for (const name of Array.from(metadata)) {
    parts.delete(name);
    const directory = path.posix.dirname(name),
      base = path.posix.basename(name);
    parts.delete(`${directory}/_rels/${base}.rels`);
  }
  parts.set(
    "[Content_Types].xml",
    manifestXml(
      "Types",
      CT,
      content.tags
        .slice(1)
        .filter(
          t => t.local !== "Override" || !metadata.has(t.attr.PartName.slice(1))
        )
    )
  );
  for (const [name, parsed] of Array.from(xml)) {
    if (!name.endsWith(".rels") || !parts.has(name)) continue;
    const source = relationshipSource(name);
    const kept = parsed.tags
      .slice(1)
      .filter(t => !metadata.has(relationships.get(source)!.get(t.attr.Id)!));
    if (kept.length !== parsed.tags.length - 1)
      parts.set(name, manifestXml("Relationships", REL, kept));
  }
  return conversionPackage(parts);
}

// Bound all admission work, including ZIP inflation and PDF validation; do not
// allow unlimited queued requests to retain 20 MiB buffers in server memory.
let running = 0;
const waiters: (() => void)[] = [];
async function acquire() {
  if (running < 2) {
    running++;
    return;
  }
  if (waiters.length >= 4)
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message:
        "DOCX conversion is busy. Try again shortly; nothing was uploaded or replaced.",
    });
  await new Promise<void>(resolve => waiters.push(resolve));
}
function release() {
  const next = waiters.shift();
  if (next) next();
  else running--;
}
async function executable(file: string) {
  try {
    await fs.access(file, constants.X_OK);
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.uid !== 0 || stat.mode & 0o022)
      return unavailable();
  } catch {
    return unavailable();
  }
}
async function tempBytes(
  directory: string,
  budget = 220 * 1024 * 1024
): Promise<number> {
  let total = 0,
    entries = 0;
  // LibreOffice removes transient IPC entries/directories while this scan runs.
  // Only ENOENT means absent; permissions, I/O errors and limits still fail closed.
  const children = await fs.readdir(directory, { withFileTypes: true }).catch(error => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  });
  for (const entry of children) {
    check(++entries <= 4096);
    const file = path.join(directory, entry.name),
      stat = await fs.lstat(file).catch(error => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      });
    if (!stat) continue;
    if (stat.isDirectory()) total += await tempBytes(file, budget - total);
    else if (stat.isFile()) total += stat.size;
    else check(!stat.isSymbolicLink());
    check(total <= budget);
  }
  return total;
}
async function runConverter(
  root: string,
  profile: string,
  input: string,
  output: string,
  restarted = false,
  deadline = Date.now() + TIMEOUT_MS
) {
  const filter =
    "pdf:writer_pdf_Export:" +
    JSON.stringify({
      SelectPdfVersion: { type: "long", value: "0" },
      ExportFormFields: { type: "boolean", value: "false" },
      ExportBookmarks: { type: "boolean", value: "false" },
      ExportBookmarksToPDFDestination: { type: "boolean", value: "false" },
      ExportNotes: { type: "boolean", value: "false" },
      ExportNotesInMargin: { type: "boolean", value: "false" },
      ExportLinksRelativeFsys: { type: "boolean", value: "false" },
      ConvertOOoTargetToPDFTarget: { type: "boolean", value: "false" },
      IsSkipEmptyPages: { type: "boolean", value: "false" },
      ReduceImageResolution: { type: "boolean", value: "false" },
      UseLosslessCompression: { type: "boolean", value: "true" },
      UseTaggedPDF: { type: "boolean", value: "false" },
      ExportHiddenSlides: { type: "boolean", value: "false" },
      ExportPlaceholders: { type: "boolean", value: "false" },
    });
  const args = [
    root,
    CONVERTER,
    `-env:UserInstallation=${pathToFileURL(profile).href}`,
    "--headless",
    "--invisible",
    "--nodefault",
    "--nologo",
    "--nolockcheck",
    "--norestore",
    "--convert-to",
    filter,
    "--outdir",
    output,
    input,
  ];
  let needsRestart = false;
  await new Promise<void>((resolve, reject) => {
    // No shell, no inherited service credentials, no shared profile or cwd.
    const child = spawn(GUARD, args, {
      cwd: root,
      detached: true,
      shell: false,
      ...(process.getuid?.() === 0 ? { uid: 65534, gid: 65534 } : {}),
      env: {
        HOME: root,
        TMPDIR: root,
        OSL_SOCKET_PATH: root,
        PATH: "/usr/bin:/bin",
        LANG: "C.UTF-8",
        LC_ALL: "C.UTF-8",
        SAL_USE_VCLPLUGIN: "svp",
        SAL_DISABLE_OPENCL: "1",
        SAL_DISABLE_JAVA: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let length = 0,
      failed = false;
    const kill = () => {
      if (child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          /* already exited */
        }
      }
    };
    const timer = setTimeout(
      () => {
        failed = true;
        kill();
      },
      Math.max(1, deadline - Date.now())
    );
    timer.unref();
    let checking = false;
    const diskTimer = setInterval(() => {
      if (checking) return;
      checking = true;
      void tempBytes(root)
        .catch(() => {
          failed = true;
          kill();
        })
        .finally(() => {
          checking = false;
        });
    }, 500);
    diskTimer.unref();
    const consume = (data: Buffer) => {
      length += data.length;
      if (length > 64 * 1024) {
        failed = true;
        kill();
      }
    };
    child.stdout.on("data", consume);
    child.stderr.on("data", consume);
    child.once("error", () => {
      clearTimeout(timer);
      clearInterval(diskTimer);
      kill();
      reject(new Error("Converter launch failed"));
    });
    child.once("close", code => {
      clearTimeout(timer);
      clearInterval(diskTimer);
      kill();
      if (code === 81 && !failed && !restarted) {
        needsRestart = true;
        resolve();
      } else if (code === 78) {
        try {
          unavailable();
        } catch (error) {
          reject(error);
        }
      } else if (failed || code !== 0) reject(new Error("Converter failed"));
      else resolve();
    });
  });
  // Direct soffice.bin requests one restart after creating a fresh profile.
  await tempBytes(root);
  if (needsRestart)
    await runConverter(root, profile, input, output, true, deadline);
}
const PROFILE = `<?xml version="1.0" encoding="UTF-8"?><oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item><item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>0</value></prop><prop oor:name="Field" oor:op="fuse"><value>false</value></prop><prop oor:name="Chart" oor:op="fuse"><value>false</value></prop></item><item oor:path="/org.openoffice.Office.Common/Misc"><prop oor:name="UseOpenCL" oor:op="fuse"><value>false</value></prop></item></oor:items>`;
/** Writer always emits a first-page opening VIEW, even with bookmarks off.
 * Narrowly recognize that exact passive array on this newly generated PDF.
 * Never admit action dictionaries, URI/GoTo, forms, signatures or other views.
 * Preserve every other object and validate the final bytes with the unchanged
 * native validator. This is generation packaging, never uploaded-PDF repair. */
async function staticGeneratedPdf(bytes: Buffer) {
  const doc = await PDFDocument.load(bytes, {
    updateMetadata: false,
    throwOnInvalidObject: true,
  });
  check(
    !doc.isEncrypted &&
      !doc.context.trailerInfo.Encrypt &&
      doc.getPageCount() >= 1 &&
      doc.getPageCount() <= MAX_PAGES
  );
  const opening = doc.catalog.get(PDFName.of("OpenAction"));
  if (opening !== undefined) {
    check(opening instanceof PDFArray && opening.size() === 5);
    const items = opening.asArray();
    check(
      items[0] instanceof PDFRef &&
        items[0].toString() === doc.getPage(0).ref.toString() &&
        items[1] === PDFName.of("XYZ") &&
        items[2] === PDFNull &&
        items[3] === PDFNull &&
        items[4] instanceof PDFNumber &&
        items[4].asNumber() === 0
    );
    doc.catalog.delete(PDFName.of("OpenAction"));
    return Buffer.from(
      await doc.save({ useObjectStreams: false, updateFieldAppearances: false })
    );
  }
  return bytes;
}
async function convert(bytes: Buffer, suffix: "docx" | "doc" = "docx") {
  // Test size before copying, then snapshot caller memory across asynchronous work.
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length < 1 ||
    bytes.length > MAX_WORKSPACE_DOCX_BYTES
  )
    return invalid();
  await acquire();
  let root: string | undefined;
  try {
    const original = Buffer.from(bytes);
    let conversionInput: Buffer = original;
    try {
      if (suffix === "doc") {
        // Load only during queued conversion, not module initialization: the
        // DOC APIs use this wrapper. Always validate the actual written snapshot.
        const { validateWorkspaceDoc } = await import("./avowWorkspaceDoc");
        validateWorkspaceDoc(original);
      } else conversionInput = validatePackage(original);
    } catch {
      return invalid();
    }
    await executable(CONVERTER);
    await executable(GUARD);
    root = await fs.mkdtemp(path.join(tmpdir(), "avow-docx-"));
    const profile = path.join(root, "profile"),
      user = path.join(profile, "user"),
      output = path.join(root, "output"),
      input = path.join(root, `original.${suffix}`);
    await fs.chmod(root, 0o700);
    await fs.mkdir(user, { recursive: true, mode: 0o700 });
    await fs.chmod(profile, 0o700);
    await fs.mkdir(output, { mode: 0o700 });
    const registry = path.join(user, "registrymodifications.xcu");
    await fs.writeFile(registry, PROFILE, { mode: 0o600, flag: "wx" });
    await fs.writeFile(input, conversionInput, { mode: 0o400, flag: "wx" });
    if (process.getuid?.() === 0)
      for (const file of [root, profile, user, output, registry, input])
        await fs.chown(file, 65534, 65534);
    await runConverter(root, profile, input, output);
    const file = path.join(output, "original.pdf"),
      stat = await fs.lstat(file);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.size < 5 ||
      stat.size > MAX_PDF_BYTES
    )
      return conversionFailed();
    const rawPdf = await fs.readFile(file);
    if (rawPdf.length !== stat.size || rawPdf.length > MAX_PDF_BYTES)
      return conversionFailed();
    const pdf = await staticGeneratedPdf(rawPdf);
    if (pdf.length > MAX_PDF_BYTES) return conversionFailed();
    const admitted = await validateAvowSignablePdf(pdf);
    if (admitted.pages < 1 || admitted.pages > MAX_PAGES)
      return conversionFailed();
    return { bytes: pdf, pages: admitted.pages };
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    return conversionFailed();
  } finally {
    try {
      if (root)
        await fs.rm(root, { recursive: true, force: true, maxRetries: 2 });
    } finally {
      release();
    }
  }
}

/** Authorized standalone admission only, AFTER native authorization and BEFORE any
 * upload writes. Performs the entire conversion, not a metadata/page estimate. */
export async function inspectWorkspaceDocx(
  bytes: Buffer
): Promise<{ mimeType: typeof WORKSPACE_DOCX_MIME; pages: number }> {
  const result = await convert(bytes);
  return { mimeType: WORKSPACE_DOCX_MIME, pages: result.pages };
}

/** Shared isolated native conversion; queued legacy originals are revalidated. */
export async function workspaceNativePdf(
  bytes: Buffer,
  expectedMime: string
): Promise<{ bytes: Buffer; pages: number }> {
  if (expectedMime !== "application/msword")
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "The retained Word format does not match its verified original. No frozen version was replaced.",
    });
  return convert(bytes, "doc");
}

/** Generation only: original DOCX bytes stay untouched; never rewrite an
 * existing completed/frozen PDF or weaken the strict native PDF validator. */
export async function workspaceDocxPdf(
  bytes: Buffer,
  expectedMime: string
): Promise<{ bytes: Buffer; pages: number }> {
  if (expectedMime !== WORKSPACE_DOCX_MIME)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "The retained DOCX format does not match its verified original. No frozen version was replaced.",
    });
  return convert(bytes);
}

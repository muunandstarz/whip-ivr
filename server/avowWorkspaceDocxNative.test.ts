import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { TRPCError } from "@trpc/server";
import { PDFDocument, PDFName } from "pdf-lib";
import sharp from "sharp";
import JSZip from "jszip";
import { WORKSPACE_DOCX_MIME } from "./avowWorkspaceDocx";
import { WORKSPACE_DOC_MIME, isLegacyWord, validateWorkspaceDoc } from "./avowWorkspaceDoc";
import { validateAvowSignablePdf } from "./avowprintSeal";
import { createAvowPrintService, decryptAvowBytes, sha256, type AvowContext, type AvowPermissionPolicy, type AvowRepository } from "./avowprintService";
import type { AvowAssetRow, AvowDocumentRow, AvowEventRow, AvowVersionRow } from "../drizzle/avowprintSchema";

// All actors, files, persistence and encryption keys are synthetic. DOCX
// admission/generation deliberately use the real isolated native converter;
// neither its module nor the native PDF admission/assembly is mocked.
const copy = <T>(x: T): T => x === undefined ? x : JSON.parse(JSON.stringify(x));
const context = (id = 1, verified = true): AvowContext => ({ user: { id, role: "user", name: "Synthetic DOCX sender", ...(verified ? { avowGoogleVerified: true as const } : {}) }, req: { headers: {} } });
const secret = "SYNTHETIC-DOCX-NATIVE-KEY-NEVER-DEPLOYED";

function crc32(bytes: Buffer) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
// A minimal genuine OPC package, stored without compression, data descriptors,
// extra fields or implicit directory entries. No dependency or fixture file is
// required, and no malformed/archive/macro/limit cases duplicate adapter tests.
function docx(text = "Synthetic native DOCX source. No customer content.") {
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
  const CT = "http://schemas.openxmlformats.org/package/2006/content-types";
  const MAIN = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
  const entries = [
    ["[Content_Types].xml", `<Types xmlns="${CT}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="${MAIN}"/></Types>`],
    ["_rels/.rels", `<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`],
    ["word/document.xml", `<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="10080" w:h="14400"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr></w:body></w:document>`],
  ];
  const local: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [filename, xml] of entries) {
    const name = Buffer.from(filename), data = Buffer.from(xml), crc = crc32(data);
    const header = Buffer.alloc(30), directory = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4);
    header.writeUInt32LE(crc, 14); header.writeUInt32LE(data.length, 18); header.writeUInt32LE(data.length, 22); header.writeUInt16LE(name.length, 26);
    directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6);
    directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(data.length, 20); directory.writeUInt32LE(data.length, 24); directory.writeUInt16LE(name.length, 28); directory.writeUInt32LE(offset, 42);
    local.push(header, name, data); central.push(directory, name);
    offset += header.length + name.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
async function syntheticWordMetadata() {
  const R =
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    REL = "http://schemas.openxmlformats.org/package/2006/relationships";
  const zip = await JSZip.loadAsync(
    docx("Synthetic normal Word metadata source. No customer content.")
  );
  zip.file(
    "[Content_Types].xml",
    (await zip.file("[Content_Types].xml")!.async("string")).replace(
      "</Types>",
      '<Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/customXml/itemProps1.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/><Override PartName="/word/stylesWithEffects.xml" ContentType="application/vnd.ms-word.stylesWithEffects+xml"/></Types>'
    )
  );
  zip.file(
    "_rels/.rels",
    (await zip.file("_rels/.rels")!.async("string")).replace(
      "</Relationships>",
      `<Relationship Id="thumb" Type="${REL}/metadata/thumbnail" Target="docProps/thumbnail.jpeg"/></Relationships>`
    )
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `<Relationships xmlns="${REL}"><Relationship Id="b" Type="${R}/customXml" Target="../customXml/item1.xml"/><Relationship Id="effects" Type="http://schemas.microsoft.com/office/2007/relationships/stylesWithEffects" Target="stylesWithEffects.xml"/></Relationships>`
  );
  zip.file(
    "word/stylesWithEffects.xml",
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>'
  );
  zip.file(
    "customXml/item1.xml",
    '<b:Sources xmlns:b="http://schemas.openxmlformats.org/officeDocument/2006/bibliography" SelectedStyle="/APA.XSL" StyleName="APA"/>'
  );
  zip.file(
    "customXml/itemProps1.xml",
    '<ds:datastoreItem xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml" ds:itemID="{11111111-2222-3333-4444-555555555555}"><ds:schemaRefs><ds:schemaRef ds:uri="http://schemas.openxmlformats.org/officeDocument/2006/bibliography"/></ds:schemaRefs></ds:datastoreItem>'
  );
  zip.file(
    "customXml/_rels/item1.xml.rels",
    `<Relationships xmlns="${REL}"><Relationship Id="props" Type="${R}/customXmlProps" Target="itemProps1.xml"/></Relationships>`
  );
  zip.file(
    "docProps/thumbnail.jpeg",
    Buffer.from([255, 216, 255, 224, 0, 2, 255, 217])
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
async function pdf(width = 333, height = 444) {
  const document = await PDFDocument.create(); document.addPage([width, height]);
  return Buffer.from(await document.save());
}
async function png() {
  return sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 24, g: 120, b: 200 } } }).png().toBuffer();
}

// Reuses the native image test's repository/transaction/storage pattern. Scope
// is a persisted, document-ID-specific registry, never a caller workspace flag.
function backend(company = true, withPolicy = true) {
  const state = { docs: [] as AvowDocumentRow[], assets: [] as AvowAssetRow[], versions: [] as AvowVersionRow[], events: [] as AvowEventRow[] };
  const companyDocuments = new Set<string>();
  let failCAS = false;
  const repo: AvowRepository = {
    document: vi.fn(async (id, actor) => copy(state.docs.find(d => d.id === id && (d.ownerUserId === actor.id || actor.role === "admin")))),
    documents: vi.fn(async () => copy(state.docs)),
    registerWorkspaceDocument: vi.fn(async id => { if (company) companyDocuments.add(id); }),
    assets: vi.fn(async id => copy(state.assets.filter(a => a.documentId === id))),
    versions: vi.fn(async id => copy(state.versions.filter(v => v.documentId === id))),
    events: vi.fn(async id => copy(state.events.filter(e => e.documentId === id))),
    artifact: vi.fn(async id => copy(state.assets.find(a => a.id === id) ?? state.versions.find(v => v.id === id))),
    insertDocument: vi.fn(async row => { state.docs.push(copy(row)); }),
    insertAssets: vi.fn(async rows => { state.assets.push(...copy(rows)); }),
    insertVersion: vi.fn(async row => { state.versions.push(copy(row)); }),
    event: vi.fn(async row => { state.events.push(copy(row)); }),
    cas: vi.fn(async (id, revision, patch) => { const document = state.docs.find(d => d.id === id && d.revision === revision); if (!document || failCAS) return false; Object.assign(document, copy(patch)); return true; }),
    transaction: vi.fn(async fn => {
      const old = copy(state), scopes = [...companyDocuments];
      try { return await fn(repo); }
      catch (error) { Object.assign(state, old); companyDocuments.clear(); scopes.forEach(id => companyDocuments.add(id)); throw error; }
    }),
  };
  const permissions: AvowPermissionPolicy = {
    applications: vi.fn(async () => ({ workspace: true, claimsDesk: true, workspaceAdmin: false, companyOwner: false })),
    scope: vi.fn(async id => companyDocuments.has(id)),
    // Like the image harness, inject resource policy independently of the real
    // service's verified actor, owner, revision and persisted scope admission.
    resource: vi.fn(async () => undefined),
  };
  const objects = new Map<string, Buffer>();
  const put = vi.fn(async (key: string, bytes: Buffer, mime: string) => { expect(mime).toBe("application/octet-stream"); objects.set(key, Buffer.from(bytes)); return { key }; });
  const read = vi.fn(async (key: string) => { const bytes = objects.get(key); if (!bytes) throw new Error("missing synthetic object"); return Buffer.from(bytes); });
  const render = vi.fn(async () => ({ bytes: await pdf(), pages: 1, suggestedFields: [] }));
  const id = vi.fn(randomUUID);
  const serviceFor = (policy = withPolicy) => createAvowPrintService({ repository: async () => repo, ...(policy ? { permissions } : {}), put, read, render, secret: () => secret, id, now: () => 1_800_000_000_000 });
  return { service: serviceFor(), serviceFor, state, repo, permissions, companyDocuments, put, read, objects, render, id, failCAS() { failCAS = true; } };
}
type Backend = ReturnType<typeof backend>;
function clearEffects(b: Backend) {
  b.put.mockClear(); b.read.mockClear(); b.id.mockClear();
  vi.mocked(b.repo.insertAssets).mockClear(); vi.mocked(b.repo.insertVersion).mockClear(); vi.mocked(b.repo.event).mockClear(); vi.mocked(b.repo.cas).mockClear();
}
function expectNoWrites(b: Backend, before: Backend["state"]) {
  expect(b.put).not.toHaveBeenCalled(); expect(b.id).not.toHaveBeenCalled();
  expect(b.repo.insertAssets).not.toHaveBeenCalled(); expect(b.repo.insertVersion).not.toHaveBeenCalled(); expect(b.repo.event).not.toHaveBeenCalled(); expect(b.repo.cas).not.toHaveBeenCalled();
  expect(b.state).toEqual(before);
}
function original(b: Backend, asset: AvowAssetRow | AvowVersionRow) {
  const container = b.objects.get(asset.storageKey)!;
  return decryptAvowBytes(container, asset.id, secret, asset.sha256, asset.size);
}
async function dimensions(bytes: Buffer) {
  return (await PDFDocument.load(bytes)).getPages().map(page => [page.getWidth(), page.getHeight()]);
}
async function text(bytes: Buffer) {
  const root = await fs.mkdtemp(path.join(tmpdir(), "avow-native-pdf-text-"));
  try {
    const file = path.join(root, "synthetic.pdf");
    await fs.writeFile(file, bytes);
    return execFileSync("/usr/bin/pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}

const legacyText = "Synthetic binary Word Claims release. No customer content.";
let legacyFixture: Promise<Buffer> | undefined;
function genuineLegacyWord() {
  // Only the known synthetic docx() package is supplied to this fixture maker.
  // Never process external/customer files. A private macro-disabled profile,
  // real isolation guard, one 30-second deadline and owned-root cleanup apply.
  legacyFixture ??= (async () => {
    const root = await fs.mkdtemp(path.join(tmpdir(), "avow-docx-fixture-"));
    try {
      await fs.chmod(root, 0o700);
      const profile = path.join(root, "profile"), user = path.join(profile, "user"), output = path.join(root, "output"), input = path.join(root, "synthetic.docx");
      await fs.mkdir(user, { recursive: true, mode: 0o700 }); await fs.chmod(profile, 0o700); await fs.mkdir(output, { mode: 0o700 });
      const registry = path.join(user, "registrymodifications.xcu");
      await fs.writeFile(registry, `<?xml version="1.0"?><oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item><item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>0</value></prop><prop oor:name="Field" oor:op="fuse"><value>false</value></prop></item></oor:items>`, { mode: 0o600, flag: "wx" });
      const source = docx(legacyText); await fs.writeFile(input, source, { mode: 0o400, flag: "wx" });
      if (process.getuid?.() === 0) for (const file of [root, profile, user, output, registry, input]) await fs.chown(file, 65534, 65534);
      const deadline = Date.now() + 30_000;
      const convert = () => new Promise<number | null>((resolve, reject) => {
        const child = spawn("/usr/local/bin/avow-docx-guard", [root, "/usr/lib/libreoffice/program/soffice.bin", `-env:UserInstallation=${pathToFileURL(profile).href}`, "--headless", "--invisible", "--nodefault", "--nologo", "--nolockcheck", "--norestore", "--convert-to", "doc:MS Word 97", "--outdir", output, input], {
          cwd: root, detached: true, shell: false, ...(process.getuid?.() === 0 ? { uid: 65534, gid: 65534 } : {}),
          env: { HOME: root, TMPDIR: root, OSL_SOCKET_PATH: root, PATH: "/usr/bin:/bin", LANG: "C.UTF-8", LC_ALL: "C.UTF-8", SAL_USE_VCLPLUGIN: "svp", SAL_DISABLE_OPENCL: "1", SAL_DISABLE_JAVA: "1" }, stdio: ["ignore", "pipe", "pipe"],
        });
        let timedOut = false, log = "";
        const kill = () => { if (child.pid) try { process.kill(-child.pid, "SIGKILL"); } catch { /* already exited */ } };
        const timer = setTimeout(() => { timedOut = true; kill(); }, Math.max(1, deadline - Date.now()));
        const consume = (data: Buffer) => { log += data.toString(); if (Buffer.byteLength(log) > 64 * 1024) { timedOut = true; kill(); } };
        child.stdout.on("data", consume); child.stderr.on("data", consume);
        child.once("error", error => { clearTimeout(timer); kill(); reject(error); });
        child.once("close", code => { clearTimeout(timer); kill(); timedOut ? reject(new Error("Synthetic Word 97 fixture conversion exceeded its bounds")) : code === 0 || code === 81 ? resolve(code) : reject(new Error(`Synthetic Word 97 fixture failed (${code}): ${log}`)); });
      });
      if (await convert() === 81) expect(await convert()).toBe(0);
      const file = path.join(output, "synthetic.doc"), stat = await fs.lstat(file);
      expect(stat.isFile() && !stat.isSymbolicLink()).toBe(true); expect(stat.size).toBeLessThan(20 * 1024 * 1024);
      const bytes = await fs.readFile(file); expect(isLegacyWord(bytes)).toBe(true);
      expect(() => validateWorkspaceDoc(bytes)).not.toThrow();
      const evidence = process.env.AVOW_LEGACY_WORD_TEST_EVIDENCE_DIR;
      if (evidence) {
        const directory = path.join(evidence, `fixture-${sha256(bytes)}`); await fs.mkdir(directory, { recursive: true });
        const persist = async (name: string, data: Buffer | string) => {
          const destination = path.join(directory, name);
          try { await fs.writeFile(destination, data, { mode: 0o400, flag: "wx" }); }
          catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; expect(await fs.readFile(destination)).toEqual(Buffer.from(data)); }
        };
        await persist("synthetic-claims-source.docx", source); await persist("synthetic-claims-source.doc", bytes);
        await persist("synthetic-claims-source.json", JSON.stringify({ synthetic: true, text: legacyText, sourceSha256: sha256(source), sha256: sha256(bytes), bytes: bytes.length, producer: "/usr/lib/libreoffice/program/soffice.bin", filter: "doc:MS Word 97", guard: "/usr/local/bin/avow-docx-guard", deadlineMs: 30_000, validateWorkspaceDoc: "passed" }, null, 2) + "\n");
      }
      return bytes;
    } finally { await fs.rm(root, { recursive: true, force: true, maxRetries: 2 }); }
  })();
  return legacyFixture.then(bytes => Buffer.from(bytes));
}

// Layout reader used exclusively for the known fixture generated above. It
// maps logical stream offsets through real FAT/miniFAT instead of guessing a
// fixed offset or mistaking FAT-sector IDs for FAT ordinals.
function legacyLayout(bytes: Buffer) {
  const u32 = (p: number) => bytes.readUInt32LE(p), at = (sid: number) => 512 + sid * 512, END = 0xfffffffe;
  const fat: number[] = [];
  for (let i = 0; i < u32(0x2c); i++) { const sid = u32(0x4c + i * 4); for (let j = 0; j < 128; j++) fat.push(u32(at(sid) + j * 4)); }
  const chain = (start: number, table = fat) => { const ids: number[] = [], seen = new Set<number>(); for (let sid = start; sid !== END; sid = table[sid]) { if (!Number.isInteger(sid) || sid >= table.length || seen.has(sid)) throw new Error("Unexpected synthetic fixture chain"); seen.add(sid); ids.push(sid); } return ids; };
  const directory = chain(u32(0x30)).flatMap(sid => Array.from({ length: 4 }, (_, i) => at(sid) + i * 128));
  const entries = directory.filter(p => bytes[p + 66]).map(p => ({ p, name: bytes.subarray(p, p + bytes.readUInt16LE(p + 64) - 2).toString("utf16le"), start: u32(p + 116), size: Number(bytes.readBigUInt64LE(p + 120)) }));
  const root = entries.find(e => bytes[e.p + 66] === 5)!, rootSectors = root.size ? chain(root.start) : [];
  const miniFat = chain(u32(0x3c)).flatMap(sid => Array.from({ length: 128 }, (_, i) => u32(at(sid) + i * 4)));
  const offsets = (entry: typeof root) => {
    if (entry.size < 4096) return chain(entry.start, miniFat).flatMap(sid => Array.from({ length: 64 }, (_, i) => { const logical = sid * 64 + i; return at(rootSectors[Math.floor(logical / 512)]) + logical % 512; })).slice(0, entry.size);
    return chain(entry.start).flatMap(sid => Array.from({ length: 512 }, (_, i) => at(sid) + i)).slice(0, entry.size);
  };
  const word = entries.find(e => e.name.toLowerCase() === "worddocument")!, wordOffsets = offsets(word);
  return { entries, directory, wordOffsets, word: Buffer.from(wordOffsets.map(p => bytes[p])) };
}
function legacyUnsafe(bytes: Buffer, kind: "encrypted" | "macro" | "field") {
  const out = Buffer.from(bytes), layout = legacyLayout(out);
  if (kind === "encrypted") {
    const flags = layout.word.readUInt16LE(0x0a) | 0x0100;
    out[layout.wordOffsets[0x0a]] = flags & 255; out[layout.wordOffsets[0x0b]] = flags >>> 8;
  } else if (kind === "macro") {
    const p = layout.directory.find(p => out[p + 66] === 0), parent = layout.entries.find(e => out[e.p + 66] === 2 && out.readUInt32LE(e.p + 72) === 0xffffffff);
    if (p === undefined || !parent) throw new Error("Expected unused synthetic directory entry");
    const name = Buffer.from("VBA\0", "utf16le"); out.fill(0, p, p + 128); name.copy(out, p); out.writeUInt16LE(name.length, p + 64); out[p + 66] = 2; out[p + 67] = 1;
    for (const offset of [68, 72, 76]) out.writeUInt32LE(0xffffffff, p + offset);
    out.writeUInt32LE(0xfffffffe, p + 116); out.writeUInt32LE(layout.directory.indexOf(p), parent.p + 72);
  } else {
    let offset = -1, encoded: Buffer | undefined;
    for (const encoding of ["utf16le", "latin1"] as const) {
      offset = layout.word.indexOf(Buffer.from(legacyText, encoding));
      if (offset >= 0) { encoded = Buffer.from("\x13 INCLUDETEXT synthetic.invalid \x14inert\x15".padEnd(legacyText.length, " "), encoding); break; }
    }
    if (!encoded || offset < 0) throw new Error("Expected known synthetic Word text not found");
    encoded.forEach((byte, i) => { out[layout.wordOffsets[offset + i]] = byte; });
  }
  return out;
}

// A missing guard/converter is an explicit test failure, not a skipped test or
// successful mock. Each genuine DOCX call has room for the native 120s timeout.
describe("native company and Claims standalone DOCX source integration", () => {
  it.each([true, false])(
    "normal Word metadata uploads and generations retain source provenance and exact frozen history (company=%s)",
    async company => {
      const b = backend(company),
        ctx = context(1, company),
        bytes = await syntheticWordMetadata(),
        before = Buffer.from(bytes);
      const created = await b.service.create(
        company ? { ...ctx, workspace: true } : ctx,
        { kind: "standalone", title: "Synthetic Word metadata integration" }
      );
      const uploaded = await b.service.upload(ctx, {
        id: created.id,
        revision: created.revision,
        slot: "document",
        files: [{ filename: "synthetic-word.docx", bytes }],
      });
      const asset = copy(b.state.assets[0]);
      expect(asset).toMatchObject({
        documentId: created.id,
        createdByUserId: 1,
        mimeType: WORKSPACE_DOCX_MIME,
        size: bytes.length,
        pages: 1,
        sha256: sha256(before),
      });
      expect(original(b, asset)).toEqual(before);
      expect(b.objects.get(asset.storageKey)).not.toEqual(before);
      const frozen = await b.service.generate(ctx, {
        id: created.id,
        revision: uploaded.revision,
      });
      const history = copy(b.state.versions[0]),
        historyBytes = original(b, history),
        historyContainer = Buffer.from(b.objects.get(history.storageKey)!);
      expect(await validateAvowSignablePdf(historyBytes)).toEqual({ pages: 1 });
      expect(await text(historyBytes)).toContain(
        "Synthetic normal Word metadata source. No customer content."
      );
      expect(history.manifest).toMatchObject({
        sourceRevision: uploaded.revision,
        attachments: [
          {
            id: asset.id,
            sha256: sha256(before),
            mimeType: WORKSPACE_DOCX_MIME,
          },
        ],
      });
      expect(b.companyDocuments.has(created.id)).toBe(company);
      expect(b.permissions.resource).toHaveBeenCalledWith(
        ctx.user,
        created.id,
        "write"
      );
      const stateBeforeError = copy(b.state);
      clearEffects(b);
      await expect(
        b.service.upload(ctx, {
          id: created.id,
          revision: frozen.revision,
          slot: "document",
          files: [{ filename: "malformed.docx", bytes: bytes.subarray(0, 30) }],
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expectNoWrites(b, stateBeforeError);
      expect(original(b, history)).toEqual(historyBytes);
      await b.service.generate(ctx, {
        id: created.id,
        revision: frozen.revision,
      });
      expect(b.state.versions).toHaveLength(2);
      expect(b.state.versions[0]).toEqual(history);
      expect(b.objects.get(history.storageKey)).toEqual(historyContainer);
      expect((await b.service.artifact(ctx, { id: asset.id })).bytes).toEqual(
        before
      );
      expect(bytes).toEqual(before);
      expect(
        b.state.events.some(e =>
          ["sent", "completed", "signed"].includes(e.type)
        )
      ).toBe(false);
      expect(b.render).not.toHaveBeenCalled();
    },
    300_000
  );
  it("admits authorized Claims DOCX without Google or workspace flags and freezes a separate strict PDF with exact original provenance", async () => {
    const b = backend(false), ctx = context(1, false), bytes = docx("Synthetic third-party Claims release for native conversion."), before = Buffer.from(bytes);
    const created = await b.service.create(ctx, { kind: "standalone", title: "Synthetic Claims Word release" });
    expect(b.companyDocuments.size).toBe(0);
    const uploaded = await b.service.upload(ctx, { id: created.id, revision: created.revision, slot: "document", files: [{ filename: "release.docx", bytes }] });
    const asset = copy(b.state.assets[0]);
    expect(asset).toMatchObject({ documentId: created.id, slot: "document", mimeType: WORKSPACE_DOCX_MIME, size: bytes.length, pages: 1, sha256: sha256(bytes), createdByUserId: 1 });
    expect(b.permissions.resource).toHaveBeenCalledWith(ctx.user, created.id, "write");
    expect(b.permissions.applications).toHaveBeenCalledWith(ctx.user);
    expect(b.objects.get(asset.storageKey)).not.toEqual(bytes); expect(original(b, asset)).toEqual(before);
    expect((await b.service.artifact(ctx, { id: asset.id })).bytes).toEqual(before);
    const frozen = await b.service.generate(ctx, { id: created.id, revision: uploaded.revision });
    const generated = await b.service.artifact(ctx, { id: frozen.currentVersion!.id });
    expect(generated.mimeType).toBe("application/pdf"); expect(generated.bytes).not.toEqual(bytes);
    expect(await validateAvowSignablePdf(generated.bytes)).toEqual({ pages: asset.pages });
    expect(await dimensions(generated.bytes)).toEqual([[504, 720]]);
    expect(await text(generated.bytes)).toContain("Synthetic third-party Claims release for native conversion.");
    expect(generated.sha256).toBe(sha256(generated.bytes)); expect(original(b, b.state.versions[0])).toEqual(generated.bytes);
    expect(b.state.versions[0]).toMatchObject({ number: 1, pages: asset.pages, revision: frozen.revision, manifest: { kind: "standalone", sourceRevision: uploaded.revision, attachments: [{ id: asset.id, slot: "document", filename: "release.docx", sha256: asset.sha256, mimeType: WORKSPACE_DOCX_MIME, pages: asset.pages }] } });
    expect(b.state.assets[0]).toEqual(asset); expect(original(b, asset)).toEqual(before); expect(bytes).toEqual(before);
    expect(b.render).not.toHaveBeenCalled(); expect(b.state.events.filter(e => e.type === "version_frozen")).toHaveLength(1);
    expect(b.state.events.some(e => ["sent", "completed", "signed"].includes(e.type))).toBe(false);
  }, 300_000);

  it("admits genuine DOCX and freezes a strict PDF while retaining exact encrypted originals and SHA provenance", async () => {
    const b = backend(), bytes = docx(), before = Buffer.from(bytes);
    const created = await b.service.create({ ...context(), workspace: true }, { kind: "standalone", title: "Synthetic Word source" });
    expect(b.companyDocuments.has(created.id)).toBe(true);
    const file = { filename: "misnamed.png", mimeType: "image/png", bytes };
    const uploaded = await b.service.upload(context(), { id: created.id, revision: created.revision, slot: "document", files: [file] });
    const asset = copy(b.state.assets[0]);
    expect(asset).toMatchObject({ documentId: created.id, slot: "document", filename: "misnamed.png", mimeType: WORKSPACE_DOCX_MIME, pages: 1, size: bytes.length, sha256: sha256(bytes), createdByUserId: 1 });
    expect(b.permissions.scope).toHaveBeenCalledWith(created.id);
    expect(b.objects.get(asset.storageKey)).not.toEqual(bytes); expect(original(b, asset)).toEqual(bytes);
    const source = await b.service.artifact(context(), { id: asset.id });
    expect(source).toMatchObject({ filename: asset.filename, mimeType: WORKSPACE_DOCX_MIME, sha256: sha256(bytes) }); expect(source.bytes).toEqual(bytes);
    expect(b.state.versions).toHaveLength(0); expect(bytes).toEqual(before);
    const frozen = await b.service.generate(context(), { id: created.id, revision: uploaded.revision });
    const generated = await b.service.artifact(context(), { id: frozen.currentVersion!.id });
    expect(generated.mimeType).toBe("application/pdf"); expect(generated.bytes.subarray(0, 5).toString()).toBe("%PDF-"); expect(generated.bytes).not.toEqual(bytes);
    expect(await validateAvowSignablePdf(generated.bytes)).toEqual({ pages: asset.pages }); expect(await dimensions(generated.bytes)).toEqual([[504, 720]]);
    expect(generated.sha256).toBe(sha256(generated.bytes)); expect(original(b, b.state.versions[0])).toEqual(generated.bytes);
    expect(b.state.versions[0]).toMatchObject({ number: 1, pages: asset.pages, revision: frozen.revision, manifest: { kind: "standalone", sourceRevision: uploaded.revision, attachments: [{ id: asset.id, slot: "document", sha256: asset.sha256, filename: asset.filename, mimeType: WORKSPACE_DOCX_MIME, pages: asset.pages }] } });
    expect(b.state.assets[0]).toEqual(asset); expect(original(b, asset)).toEqual(before); expect(bytes).toEqual(before);
    expect(b.render).not.toHaveBeenCalled(); expect(b.state.events.filter(e => e.type === "version_frozen")).toHaveLength(1);
    expect(b.state.events.some(e => ["sent", "completed", "signed"].includes(e.type))).toBe(false);
  }, 300_000);

  it("admits all 20 genuine DOCX sources before any native writes without exhausting the converter queue", async () => {
    const b = backend(), created = await b.service.create({ ...context(), workspace: true }, { kind: "standalone", title: "Synthetic full DOCX batch" });
    const files = Array.from({ length: 20 }, (_, index) => ({ filename: `source-${index + 1}.pdf`, mimeType: "application/pdf", bytes: docx(`Synthetic batch source ${index + 1}. No customer content.`) }));
    const originals = files.map(file => Buffer.from(file.bytes)), before = copy(b.state);
    expect(new Set(originals.map(bytes => sha256(bytes))).size).toBe(20);
    clearEffects(b);
    // Observe real converter cleanup without replacing it: each completed DOCX
    // admission validates its generated PDF before removing its isolated root.
    const cleanup = vi.spyOn(fs, "rm"), prefix = path.join(tmpdir(), "avow-docx-");
    const admittedCount = () => cleanup.mock.calls.filter(([target]) => String(target).startsWith(prefix)).length;
    const put = b.put.getMockImplementation()!, id = b.id.getMockImplementation()!;
    let firstId = true;
    b.id.mockImplementation(() => {
      expect(admittedCount()).toBe(20);
      if (firstId) {
        expect(b.state).toEqual(before); expect(b.objects.size).toBe(0);
        expect(b.put).not.toHaveBeenCalled(); expect(b.repo.cas).not.toHaveBeenCalled();
        expect(b.repo.insertAssets).not.toHaveBeenCalled(); expect(b.repo.insertVersion).not.toHaveBeenCalled(); expect(b.repo.event).not.toHaveBeenCalled();
        firstId = false;
      }
      return id();
    });
    b.put.mockImplementation(async (...args) => { expect(admittedCount()).toBe(20); return put(...args); });
    try {
      const uploaded = await b.service.upload(context(), { id: created.id, revision: created.revision, slot: "document", files });
      expect(admittedCount()).toBe(20); expect(uploaded.revision).toBe(created.revision + 1);
      expect(uploaded.assets).toHaveLength(20); expect(b.state.assets).toHaveLength(20); expect(b.objects.size).toBe(20);
      expect(uploaded.assets.map(asset => asset.filename)).toEqual(files.map(file => file.filename));
      expect(uploaded.draft.attachments.document).toEqual(b.state.assets.map(asset => asset.id));
      expect(uploaded.assets.map(asset => asset.id)).toEqual(b.state.assets.map(asset => asset.id));
      for (const [index, asset] of b.state.assets.entries()) {
        expect(asset).toMatchObject({ documentId: created.id, slot: "document", filename: files[index].filename, mimeType: WORKSPACE_DOCX_MIME, pages: 1, size: originals[index].length, sha256: sha256(originals[index]), createdByUserId: 1 });
        expect(b.objects.get(asset.storageKey)).not.toEqual(originals[index]);
        expect(original(b, asset)).toEqual(originals[index]); expect(files[index].bytes).toEqual(originals[index]);
      }
      expect(b.put).toHaveBeenCalledTimes(20); expect(b.repo.cas).toHaveBeenCalledTimes(1); expect(b.repo.insertAssets).toHaveBeenCalledTimes(1);
      expect(b.repo.event).toHaveBeenCalledTimes(1); expect(b.state.events.filter(event => event.type === "assets_uploaded")).toHaveLength(1);
      expect(b.repo.insertVersion).not.toHaveBeenCalled(); expect(b.state.versions).toHaveLength(0); expect(uploaded.currentVersion).toBeNull();
      expect(b.render).not.toHaveBeenCalled(); expect(b.read).not.toHaveBeenCalled();
    } finally {
      cleanup.mockRestore(); b.put.mockImplementation(put); b.id.mockImplementation(id);
    }
  }, 300_000);

  it("rejects a malformed final DOCX after seven real admissions without any native writes", async () => {
    const b = backend(), created = await b.service.create({ ...context(), workspace: true }, { kind: "standalone", title: "Synthetic invalid late DOCX" });
    const files = Array.from({ length: 7 }, (_, index) => ({ filename: `valid-${index + 1}.docx`, bytes: docx(`Synthetic late-failure source ${index + 1}.`) }));
    files.push({ filename: "malformed-last.docx", bytes: docx().subarray(0, 30) });
    const before = copy(b.state); clearEffects(b);
    const cleanup = vi.spyOn(fs, "rm"), prefix = path.join(tmpdir(), "avow-docx-");
    try {
      await expect(b.service.upload(context(), { id: created.id, revision: created.revision, slot: "document", files, append: true })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("Unsupported DOCX package") });
      expect(cleanup.mock.calls.filter(([target]) => String(target).startsWith(prefix))).toHaveLength(7);
      expectNoWrites(b, before); expect(b.objects.size).toBe(0); expect(b.read).not.toHaveBeenCalled();
    } finally { cleanup.mockRestore(); }
  }, 300_000);

  it("preserves PDF, DOCX and PNG order with a real written cover first, admitting formats by bytes rather than claims", async () => {
    const b = backend(), sources = [await pdf(), docx(), await png()];
    const created = await b.service.create({ ...context(), workspace: true }, { kind: "standalone", title: "Synthetic mixed sources", composition: { body: "Synthetic cover wording only." } });
    const files = [
      { filename: "actually-pdf.docx", mimeType: WORKSPACE_DOCX_MIME, bytes: sources[0] },
      { filename: "actually-word.pdf", mimeType: "application/pdf", bytes: sources[1] },
      { filename: "actually-png.docx", mimeType: WORKSPACE_DOCX_MIME, bytes: sources[2] },
    ];
    const uploaded = await b.service.upload(context(), { id: created.id, revision: created.revision, slot: "document", files });
    expect(uploaded.assets.map(a => a.mimeType)).toEqual(["application/pdf", WORKSPACE_DOCX_MIME, "image/png"]);
    const ids = uploaded.assets.map(a => a.id); expect(uploaded.draft.attachments.document).toEqual(ids);
    b.state.assets.forEach((asset, index) => { expect(original(b, asset)).toEqual(sources[index]); expect(asset.sha256).toBe(sha256(sources[index])); });
    const frozen = await b.service.generate(context(), { id: created.id, revision: uploaded.revision });
    const bytes = original(b, b.state.versions[0]);
    expect(frozen.currentVersion!.pages).toBe(4); expect(await validateAvowSignablePdf(bytes)).toEqual({ pages: 4 });
    expect(await dimensions(bytes)).toEqual([[612, 792], [333, 444], [504, 720], [792, 612]]);
    expect(b.state.versions[0].manifest.attachments.map(a => a.id)).toEqual(ids); expect(b.state.versions[0].manifest.draft.composition).toEqual(created.draft.composition);
    expect(b.render).not.toHaveBeenCalled();
  }, 300_000);

  it("leaves legacy standalone single-PDF generation byte-for-byte exact without company policy or verification", async () => {
    const b = backend(false, false), ctx = context(1, false), bytes = await pdf();
    const created = await b.service.create(ctx, { kind: "standalone", title: "Synthetic legacy PDF" });
    const uploaded = await b.service.upload({ ...ctx, workspace: true }, { id: created.id, revision: 1, slot: "document", files: [{ filename: "misnamed.docx", bytes }] });
    expect(uploaded.assets[0]).toMatchObject({ mimeType: "application/pdf", pages: 1, sha256: sha256(bytes) });
    const frozen = await b.service.generate({ ...ctx, workspace: true }, { id: created.id, revision: uploaded.revision });
    expect((await b.service.artifact(ctx, { id: frozen.currentVersion!.id })).bytes).toEqual(bytes);
    expect(original(b, b.state.assets[0])).toEqual(bytes); expect(await validateAvowSignablePdf(original(b, b.state.versions[0]))).toEqual({ pages: 1 });
    expect(b.render).not.toHaveBeenCalled(); expect(b.companyDocuments.size).toBe(0);
  });

  it.each(["company unverified", "company missing policy", "Claims missing policy", "Claims application denied", "Google non-company"] as const)("rejects genuine DOCX through %s despite a caller workspace flag, with zero writes", async mode => {
    const company = mode.startsWith("company"), b = backend(company), ctx = context(1, mode === "company missing policy" || mode === "Google non-company");
    const created = await b.service.create(company ? { ...ctx, workspace: true } : ctx, { kind: "standalone" });
    if (mode === "Claims application denied") vi.mocked(b.permissions.applications).mockResolvedValue({ claimsDesk: false, workspace: true, workspaceAdmin: false, companyOwner: false });
    const service = mode.endsWith("missing policy") ? b.serviceFor(false) : b.service;
    const before = copy(b.state); clearEffects(b);
    await expect(service.upload({ ...ctx, workspace: true }, { id: created.id, revision: 1, slot: "document", files: [{ filename: "synthetic.docx", bytes: docx() }] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expectNoWrites(b, before); expect(b.read).not.toHaveBeenCalled(); expect(b.objects.size).toBe(0);
  });

  it("keeps images company-only and rejects an entire Claims PDF/image batch without writes", async () => {
    const b = backend(false), ctx = context(1, false), created = await b.service.create(ctx, { kind: "standalone" });
    const before = copy(b.state); clearEffects(b);
    await expect(b.service.upload({ ...ctx, workspace: true }, { id: created.id, revision: 1, slot: "document", append: true, files: [{ filename: "safe.pdf", bytes: await pdf() }, { filename: "image.png", bytes: await png() }] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expectNoWrites(b, before); expect(b.read).not.toHaveBeenCalled(); expect(b.objects.size).toBe(0);
  });

  it("preserves Claims cover/PDF/DOCX order, field snapshots, append selection and immutable prior versions", async () => {
    const b = backend(false), ctx = context(1, false), word = docx("Synthetic Claims ordered release."), sourcePdf = await pdf();
    const recipients = [{ id: "claims-signer", name: "Synthetic signer", email: "signer@example.invalid", role: "signer" as const, order: 1, authentication: "email" as const }];
    const created = await b.service.create(ctx, { kind: "standalone", title: "Synthetic Claims packet", composition: { body: "Synthetic Claims cover first." }, recipients });
    const uploaded = await b.service.upload(ctx, { id: created.id, revision: 1, slot: "document", files: [{ filename: "actually-pdf.docx", bytes: sourcePdf }, { filename: "actually-word.pdf", bytes: word }] });
    expect(uploaded.assets.map(a => a.mimeType)).toEqual(["application/pdf", WORKSPACE_DOCX_MIME]);
    const ids = uploaded.draft.attachments.document, draft = copy(uploaded.draft);
    draft.fields = [{ id: "claims-field", recipientId: recipients[0].id, type: "signature", page: 3, x: 10, y: 20, width: 30, height: 10, required: true, label: "Synthetic signature" }];
    const saved = await b.service.save(ctx, { id: created.id, revision: uploaded.revision, draft });
    const first = await b.service.generate(ctx, { id: created.id, revision: saved.revision });
    const history = copy(b.state.versions[0]), historyBytes = original(b, history), historyContainer = Buffer.from(b.objects.get(history.storageKey)!);
    expect(await validateAvowSignablePdf(historyBytes)).toEqual({ pages: 3 });
    expect(await dimensions(historyBytes)).toEqual([[612, 792], [333, 444], [504, 720]]);
    const pages = (await text(historyBytes)).split("\f");
    expect(pages[0]).toContain("Synthetic Claims cover first."); expect(pages[2]).toContain("Synthetic Claims ordered release.");
    expect(history.manifest.attachments.map(a => a.id)).toEqual(ids); expect(history.manifest.draft.fields).toEqual(draft.fields);
    const extraPdf = await pdf(400, 500);
    const appended = await b.service.upload(ctx, { id: created.id, revision: first.revision, slot: "document", append: true, files: [{ filename: "append.pdf", bytes: extraPdf }] });
    expect(appended.currentVersion).toBeNull(); expect(appended.draft.attachments.document).toEqual([...ids, b.state.assets[2].id]);
    const reordered = copy(appended.draft), order = [ids[1], b.state.assets[2].id, ids[0]];
    reordered.attachments.document = order; reordered.fields[0].page = 2;
    const selected = await b.service.save(ctx, { id: created.id, revision: appended.revision, draft: reordered });
    const next = await b.service.generate(ctx, { id: created.id, revision: selected.revision });
    expect(next.versions.map(v => v.number).sort()).toEqual([1, 2]);
    expect(await validateAvowSignablePdf(original(b, b.state.versions[1]))).toEqual({ pages: 4 });
    expect(await dimensions(original(b, b.state.versions[1]))).toEqual([[612, 792], [504, 720], [400, 500], [333, 444]]);
    expect(b.state.versions[1].manifest.attachments.map(a => a.id)).toEqual(order); expect(b.state.versions[1].manifest.draft).toEqual(reordered);
    expect(b.state.versions[0]).toEqual(history); expect(b.objects.get(history.storageKey)).toEqual(historyContainer);
    expect((await b.service.artifact(ctx, { id: history.id })).bytes).toEqual(historyBytes);
    expect(original(b, b.state.assets[0])).toEqual(sourcePdf); expect(original(b, b.state.assets[1])).toEqual(word); expect(original(b, b.state.assets[2])).toEqual(extraPdf);
    expect(b.render).not.toHaveBeenCalled(); expect(b.companyDocuments.size).toBe(0);
  }, 300_000);

  it("does not broaden any Total Loss slot, even with a malformed persisted company scope", async () => {
    const b = backend(), created = await b.service.create(context(), { kind: "total_loss" });
    b.companyDocuments.add(created.id); const before = copy(b.state); clearEffects(b);
    for (const slot of ["ccc", "poa", "license", "registration", "title", "document"] as const) {
      await expect(b.service.upload({ ...context(), workspace: true }, { id: created.id, revision: 1, slot, files: [{ filename: "synthetic.docx", bytes: docx() }] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expectNoWrites(b, before);
    }
    expect(b.objects.size).toBe(0);
  });

  it.each([true, false])("requires resource permission, ownership and fresh upload revision before admission (company=%s)", async company => {
    const b = backend(company), ctx = context(1, company), created = await b.service.create(company ? { ...ctx, workspace: true } : ctx, { kind: "standalone" }), before = copy(b.state); clearEffects(b);
    const input = { id: created.id, revision: 1, slot: "document" as const, files: [{ filename: "synthetic.docx", bytes: docx() }] };
    await expect(b.service.upload(context(2, company), input)).rejects.toMatchObject({ code: "NOT_FOUND" }); expectNoWrites(b, before);
    await expect(b.service.upload(ctx, { ...input, revision: 2 })).rejects.toMatchObject({ code: "CONFLICT" }); expectNoWrites(b, before);
    vi.mocked(b.permissions.resource).mockRejectedValue(new TRPCError({ code: "FORBIDDEN", message: "Synthetic revoked resource permission" }));
    await expect(b.service.upload(ctx, input)).rejects.toMatchObject({ code: "FORBIDDEN" }); expectNoWrites(b, before);
    expect(b.objects.size).toBe(0); expect(b.read).not.toHaveBeenCalled();
  });

  it("rejects an unsupported member of a mixed batch before storage, asset IDs, revisions or audit writes", async () => {
    const b = backend(), created = await b.service.create({ ...context(), workspace: true }, { kind: "standalone" });
    const before = copy(b.state); clearEffects(b);
    const files = [{ filename: "safe.pdf", bytes: await pdf() }, { filename: "safe.png", bytes: await png() }, { filename: "claimed.docx", mimeType: WORKSPACE_DOCX_MIME, bytes: Buffer.from("Not a Word package, PDF or image") }];
    await expect(b.service.upload(context(), { id: created.id, revision: 1, slot: "document", files, append: true })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expectNoWrites(b, before); expect(b.objects.size).toBe(0);
  });

  it("preserves originals, append/reorder selection, field/workflow snapshots and immutable earlier version bytes after regeneration", async () => {
    const b = backend(), bytes = docx();
    const recipients = [{ id: "synthetic-signer", name: "Synthetic signer", email: "signer@example.invalid", role: "signer" as const, order: 1, authentication: "email" as const }];
    const created = await b.service.create({ ...context(), workspace: true }, { kind: "standalone", title: "Synthetic history", recipients });
    const uploaded = await b.service.upload(context(), { id: created.id, revision: 1, slot: "document", files: [{ filename: "source.docx", bytes }] });
    const draft = copy(uploaded.draft);
    draft.fields = [{ id: "synthetic-field", recipientId: recipients[0].id, type: "signature", page: 1, x: 10, y: 20, width: 30, height: 10, required: true, label: "Synthetic signature" }];
    const saved = await b.service.save(context(), { id: created.id, revision: uploaded.revision, draft });
    const first = await b.service.generate(context(), { id: created.id, revision: saved.revision });
    const history = copy(b.state.versions[0]), historyBytes = original(b, history), historyContainer = Buffer.from(b.objects.get(history.storageKey)!);
    const originalPdf = await pdf(), originalPng = await png();
    const appended = await b.service.upload(context(), { id: created.id, revision: first.revision, slot: "document", append: true, files: [{ filename: "source.pdf", bytes: originalPdf }, { filename: "source.png", bytes: originalPng }] });
    expect(appended.currentVersion).toBeNull(); expect(appended.draft.attachments.document).toEqual(b.state.assets.map(a => a.id));
    expect(b.state.versions[0]).toEqual(history);
    const reordered = copy(appended.draft), ids = [b.state.assets[2].id, b.state.assets[0].id, b.state.assets[1].id];
    reordered.attachments.document = ids; reordered.fields[0].page = 2;
    reordered.workflow = { id: randomUUID(), revision: 1, name: "Synthetic evidence workflow", steps: [{ id: "evidence", label: "Evidence", required: true, assetIds: [ids[1]] }] };
    const selected = await b.service.save(context(), { id: created.id, revision: appended.revision, draft: reordered });
    expect(selected.currentVersion).toBeNull();
    const next = await b.service.generate(context(), { id: created.id, revision: selected.revision });
    expect(next.versions.map(v => v.number).sort()).toEqual([1, 2]); expect(await dimensions(original(b, b.state.versions[1]))).toEqual([[792, 612], [504, 720], [333, 444]]);
    expect(await validateAvowSignablePdf(original(b, b.state.versions[1]))).toEqual({ pages: 3 });
    expect(b.state.versions[1].manifest.attachments.map(a => a.id)).toEqual(ids);
    expect(b.state.versions[1].manifest.draft).toEqual(reordered); expect(history.manifest.draft.fields[0].page).toBe(1);
    expect(b.state.versions[0]).toEqual(history); expect(b.objects.get(history.storageKey)).toEqual(historyContainer); expect((await b.service.artifact(context(), { id: history.id })).bytes).toEqual(historyBytes);
    expect(original(b, b.state.assets[0])).toEqual(bytes); expect(original(b, b.state.assets[1])).toEqual(originalPdf); expect(original(b, b.state.assets[2])).toEqual(originalPng);
    const pdfOnlyDraft = { ...next.draft, attachments: { ...next.draft.attachments, document: [b.state.assets[1].id] }, fields: [], workflow: undefined };
    const pdfOnly = await b.service.save(context(), { id: created.id, revision: next.revision, draft: pdfOnlyDraft });
    const exact = await b.service.generate(context(), { id: created.id, revision: pdfOnly.revision });
    expect((await b.service.artifact(context(), { id: exact.currentVersion!.id })).bytes).toEqual(originalPdf);
    expect(b.state.assets).toHaveLength(3); expect(b.state.versions[0]).toEqual(history); expect(b.render).not.toHaveBeenCalled();
  }, 300_000);

  it("rechecks current verification, persisted scope and policy before reading any retained DOCX for generation; flags grant nothing", async () => {
    const b = backend(), created = await b.service.create({ ...context(), workspace: true }, { kind: "standalone" });
    const uploaded = await b.service.upload(context(), { id: created.id, revision: 1, slot: "document", files: [{ filename: "first.pdf", bytes: await pdf() }, { filename: "source.docx", bytes: docx() }] });
    const before = copy(b.state); clearEffects(b);
    for (const finalizeFields of [false, true]) {
      await expect(b.service.generate({ ...context(1, false), workspace: true }, { id: created.id, revision: uploaded.revision, finalizeFields })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(b.read).not.toHaveBeenCalled(); expectNoWrites(b, before);
    }
    await expect(b.serviceFor(false).generate({ ...context(), workspace: true }, { id: created.id, revision: uploaded.revision, finalizeFields: true })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(b.read).not.toHaveBeenCalled(); expectNoWrites(b, before);
    b.companyDocuments.delete(created.id);
    await expect(b.service.generate({ ...context(), workspace: true }, { id: created.id, revision: uploaded.revision, finalizeFields: true })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(b.read).not.toHaveBeenCalled(); expectNoWrites(b, before);
    b.companyDocuments.add(created.id);
    vi.mocked(b.permissions.resource).mockRejectedValue(new TRPCError({ code: "FORBIDDEN", message: "Synthetic revoked company grant" }));
    await expect(b.service.generate(context(), { id: created.id, revision: uploaded.revision })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(b.read).not.toHaveBeenCalled(); expectNoWrites(b, before);
  }, 300_000);

  it("rechecks Claims policy, application, owner, revision and resource before reading any mixed retained sources", async () => {
    const b = backend(false), ctx = context(1, false), created = await b.service.create(ctx, { kind: "standalone" });
    const uploaded = await b.service.upload(ctx, { id: created.id, revision: 1, slot: "document", files: [{ filename: "first.pdf", bytes: await pdf() }, { filename: "source.docx", bytes: docx() }] });
    const input = { id: created.id, revision: uploaded.revision }, before = copy(b.state); clearEffects(b);
    await expect(b.service.generate(context(2, false), input)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(b.service.generate(ctx, { ...input, revision: 1 })).rejects.toMatchObject({ code: "CONFLICT" });
    for (const finalizeFields of [false, true]) {
      await expect(b.serviceFor(false).generate({ ...ctx, workspace: true }, { ...input, finalizeFields })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(b.service.generate({ ...context(), workspace: true }, { ...input, finalizeFields })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(b.read).not.toHaveBeenCalled(); expectNoWrites(b, before);
    }
    vi.mocked(b.permissions.applications).mockResolvedValue({ claimsDesk: false, workspace: true, workspaceAdmin: false, companyOwner: false });
    await expect(b.service.generate(ctx, input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(b.read).not.toHaveBeenCalled(); expectNoWrites(b, before);
    vi.mocked(b.permissions.resource).mockRejectedValue(new TRPCError({ code: "FORBIDDEN", message: "Synthetic revoked Claims grant" }));
    await expect(b.service.generate(ctx, input)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(b.read).not.toHaveBeenCalled(); expectNoWrites(b, before);
  }, 300_000);

  it.each([true, false])("fails changed admitted DOCX page metadata without replacing a frozen version (company=%s)", async company => {
    const b = backend(company), ctx = context(1, company), created = await b.service.create(company ? { ...ctx, workspace: true } : ctx, { kind: "standalone" });
    const uploaded = await b.service.upload(ctx, { id: created.id, revision: 1, slot: "document", files: [{ filename: "source.docx", bytes: docx() }] });
    const frozen = await b.service.generate(ctx, { id: created.id, revision: uploaded.revision });
    const historyBytes = original(b, b.state.versions[0]); b.state.assets[0].pages = 2;
    const before = copy(b.state); clearEffects(b);
    await expect(b.service.generate(ctx, { id: created.id, revision: frozen.revision })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("page count changed") });
    expect(b.read).toHaveBeenCalledTimes(1); expectNoWrites(b, before); expect(original(b, b.state.versions[0])).toEqual(historyBytes);
  }, 300_000);

  it("retains strict original-PDF graph admission in a mixed DOCX packet rather than dropping active objects", async () => {
    const b = backend(), created = await b.service.create({ ...context(), workspace: true }, { kind: "standalone" });
    const active = await PDFDocument.create(); active.addPage(); active.catalog.set(PDFName.of("OpenAction"), active.context.obj({ S: PDFName.of("JavaScript"), JS: "Synthetic inert test action" }));
    const uploaded = await b.service.upload(context(), { id: created.id, revision: 1, slot: "document", files: [{ filename: "active.pdf", bytes: Buffer.from(await active.save()) }, { filename: "source.docx", bytes: docx() }] });
    const before = copy(b.state); clearEffects(b);
    await expect(b.service.generate(context(), { id: created.id, revision: uploaded.revision })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("could not safely prepare") });
    expectNoWrites(b, before); expect(b.state.versions).toHaveLength(0);
  }, 300_000);

  it.each([true, false])("preserves upload CAS semantics: encrypted storage may orphan, but no asset/event/revision is committed (company=%s)", async company => {
    const b = backend(company), ctx = context(1, company), created = await b.service.create(company ? { ...ctx, workspace: true } : ctx, { kind: "standalone" });
    const before = copy(b.state); clearEffects(b); b.failCAS();
    await expect(b.service.upload(ctx, { id: created.id, revision: 1, slot: "document", files: [{ filename: "source.docx", bytes: docx() }] })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(b.put).toHaveBeenCalledTimes(1); expect(b.objects.size).toBe(1); expect(b.repo.cas).toHaveBeenCalledTimes(1);
    expect(b.repo.insertAssets).not.toHaveBeenCalled(); expect(b.repo.insertVersion).not.toHaveBeenCalled(); expect(b.repo.event).not.toHaveBeenCalled(); expect(b.state).toEqual(before);
  }, 300_000);

  it.each([true, false])("preserves generation CAS semantics and earlier frozen bytes without a new version or event (company=%s)", async company => {
    const b = backend(company), ctx = context(1, company), created = await b.service.create(company ? { ...ctx, workspace: true } : ctx, { kind: "standalone" });
    const uploaded = await b.service.upload(ctx, { id: created.id, revision: 1, slot: "document", files: [{ filename: "source.docx", bytes: docx() }] });
    const frozen = await b.service.generate(ctx, { id: created.id, revision: uploaded.revision });
    const history = copy(b.state.versions[0]), historyBytes = original(b, history), before = copy(b.state), objectCount = b.objects.size;
    clearEffects(b); b.failCAS();
    await expect(b.service.generate(ctx, { id: created.id, revision: frozen.revision })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(b.put).toHaveBeenCalledTimes(1); expect(b.objects.size).toBe(objectCount + 1); expect(b.repo.cas).toHaveBeenCalledTimes(1);
    expect(b.repo.insertAssets).not.toHaveBeenCalled(); expect(b.repo.insertVersion).not.toHaveBeenCalled(); expect(b.repo.event).not.toHaveBeenCalled(); expect(b.state).toEqual(before);
    expect(b.state.versions[0]).toEqual(history); expect(original(b, history)).toEqual(historyBytes); expect(b.state.docs[0].currentVersionId).toBe(history.id);
  }, 300_000);
});

describe("native legacy Word company and Claims standalone source integration", () => {
  it("admits genuine binary Word for Claims, retains exact encrypted originals and freezes a strict 504x720 PDF", async () => {
    const b = backend(false), ctx = context(1, false), bytes = await genuineLegacyWord(), before = Buffer.from(bytes);
    const created = await b.service.create(ctx, { kind: "standalone", title: "Synthetic Claims legacy Word" });
    expect(b.companyDocuments.size).toBe(0);
    const files = [{ filename: "actually-word.pdf", mimeType: "application/pdf", bytes }];
    const uploaded = await b.service.upload(ctx, { id: created.id, revision: 1, slot: "document", files });
    const asset = copy(b.state.assets[0]);
    expect(asset).toMatchObject({ documentId: created.id, slot: "document", filename: "actually-word.pdf", mimeType: WORKSPACE_DOC_MIME, size: bytes.length, pages: 1, sha256: sha256(bytes), createdByUserId: 1 });
    expect(b.permissions.resource).toHaveBeenCalledWith(ctx.user, created.id, "write"); expect(b.permissions.applications).toHaveBeenCalledWith(ctx.user);
    expect(b.objects.get(asset.storageKey)).not.toEqual(bytes); expect(original(b, asset)).toEqual(before);
    const retained = await b.service.artifact(ctx, { id: asset.id });
    expect(retained).toMatchObject({ mimeType: "application/msword", filename: asset.filename, sha256: sha256(bytes) }); expect(retained.bytes).toEqual(before);
    const frozen = await b.service.generate(ctx, { id: created.id, revision: uploaded.revision });
    const generated = await b.service.artifact(ctx, { id: frozen.currentVersion!.id });
    expect(generated.mimeType).toBe("application/pdf"); expect(generated.bytes).not.toEqual(before);
    expect(await validateAvowSignablePdf(generated.bytes)).toEqual({ pages: 1 }); expect(await dimensions(generated.bytes)).toEqual([[504, 720]]);
    expect(await text(generated.bytes)).toContain(legacyText);
    expect(generated.sha256).toBe(sha256(generated.bytes)); expect(original(b, b.state.versions[0])).toEqual(generated.bytes);
    expect(b.objects.get(b.state.versions[0].storageKey)).not.toEqual(generated.bytes);
    expect(b.state.versions[0]).toMatchObject({ number: 1, pages: 1, revision: frozen.revision, manifest: { kind: "standalone", sourceRevision: uploaded.revision, attachments: [{ id: asset.id, slot: "document", filename: asset.filename, sha256: asset.sha256, mimeType: WORKSPACE_DOC_MIME, pages: 1 }] } });
    expect(b.state.assets[0]).toEqual(asset); expect(original(b, asset)).toEqual(before); expect(bytes).toEqual(before);
    expect(b.render).not.toHaveBeenCalled(); expect(b.state.events.filter(e => e.type === "version_frozen")).toHaveLength(1);
    expect(b.state.events.some(e => ["sent", "completed", "signed"].includes(e.type))).toBe(false);
  }, 300_000);

  it("preserves legacy Word, DOCX and PDF order after a cover and immutable earlier Claims history through regeneration", async () => {
    const b = backend(false), ctx = context(1, false), word = await genuineLegacyWord(), modern = docx("Synthetic ordered modern Word source."), sourcePdf = await pdf();
    const recipients = [{ id: "legacy-claims-signer", name: "Synthetic signer", email: "signer@example.invalid", role: "signer" as const, order: 1, authentication: "email" as const }];
    const created = await b.service.create(ctx, { kind: "standalone", title: "Synthetic mixed Word Claims", composition: { body: "Synthetic legacy Word cover first." }, recipients });
    const sources = [word, modern, sourcePdf], uploaded = await b.service.upload(ctx, { id: created.id, revision: 1, slot: "document", files: [
      { filename: "legacy.doc", bytes: word }, { filename: "modern.docx", bytes: modern }, { filename: "static.pdf", bytes: sourcePdf },
    ] });
    expect(uploaded.assets.map(a => a.mimeType)).toEqual([WORKSPACE_DOC_MIME, WORKSPACE_DOCX_MIME, "application/pdf"]);
    const ids = uploaded.assets.map(a => a.id), assets = copy(b.state.assets), draft = copy(uploaded.draft);
    expect(draft.attachments.document).toEqual(ids);
    draft.fields = [{ id: "legacy-claims-field", recipientId: recipients[0].id, type: "signature", page: 2, x: 10, y: 20, width: 30, height: 10, required: true, label: "Synthetic signature" }];
    const saved = await b.service.save(ctx, { id: created.id, revision: uploaded.revision, draft });
    const first = await b.service.generate(ctx, { id: created.id, revision: saved.revision });
    const history = copy(b.state.versions[0]), historyBytes = original(b, history), historyContainer = Buffer.from(b.objects.get(history.storageKey)!);
    expect(await validateAvowSignablePdf(historyBytes)).toEqual({ pages: 4 }); expect(await dimensions(historyBytes)).toEqual([[612, 792], [504, 720], [504, 720], [333, 444]]);
    const firstPages = (await text(historyBytes)).split("\f");
    expect(firstPages[0]).toContain("Synthetic legacy Word cover first."); expect(firstPages[1]).toContain(legacyText); expect(firstPages[2]).toContain("Synthetic ordered modern Word source.");
    expect(history.manifest.attachments.map(a => a.id)).toEqual(ids); expect(history.manifest.draft.fields).toEqual(draft.fields);
    const reordered = copy(first.draft), order = [ids[2], ids[1], ids[0]];
    reordered.attachments.document = order; reordered.fields[0].page = 4;
    const selected = await b.service.save(ctx, { id: created.id, revision: first.revision, draft: reordered }); expect(selected.currentVersion).toBeNull();
    const next = await b.service.generate(ctx, { id: created.id, revision: selected.revision }), nextBytes = original(b, b.state.versions[1]);
    expect(next.versions.map(v => v.number).sort()).toEqual([1, 2]); expect(await validateAvowSignablePdf(nextBytes)).toEqual({ pages: 4 });
    expect(await dimensions(nextBytes)).toEqual([[612, 792], [333, 444], [504, 720], [504, 720]]);
    const nextPages = (await text(nextBytes)).split("\f"); expect(nextPages[2]).toContain("Synthetic ordered modern Word source."); expect(nextPages[3]).toContain(legacyText);
    expect(b.state.versions[1].manifest.attachments.map(a => a.id)).toEqual(order); expect(b.state.versions[1].manifest.draft).toEqual(reordered);
    expect(b.state.versions[0]).toEqual(history); expect(b.objects.get(history.storageKey)).toEqual(historyContainer);
    expect((await b.service.artifact(ctx, { id: history.id })).bytes).toEqual(historyBytes); expect(history.sha256).toBe(sha256(historyBytes));
    expect(b.state.assets).toEqual(assets); b.state.assets.forEach((asset, index) => { expect(asset.sha256).toBe(sha256(sources[index])); expect(original(b, asset)).toEqual(sources[index]); });
    expect(b.render).not.toHaveBeenCalled(); expect(b.companyDocuments.size).toBe(0);
  }, 300_000);

  it("rejects malformed, non-Word, encrypted, macro and unsafe-field legacy Word originals with zero storage or upload writes", async () => {
    const valid = await genuineLegacyWord(), b = backend(false), ctx = context(1, false), created = await b.service.create(ctx, { kind: "standalone" });
    const samples = [valid.subarray(0, 512), Buffer.from("Synthetic non-Word bytes"), legacyUnsafe(valid, "encrypted"), legacyUnsafe(valid, "macro"), legacyUnsafe(valid, "field")];
    for (const bytes of samples) {
      const before = copy(b.state), originalBytes = Buffer.from(bytes); clearEffects(b);
      expect(() => validateWorkspaceDoc(bytes)).toThrow();
      const files = [{ filename: "safe.pdf", bytes: await pdf() }, { filename: "claimed.doc", mimeType: WORKSPACE_DOC_MIME, bytes }];
      await expect(b.service.upload(ctx, { id: created.id, revision: 1, slot: "document", append: true, files })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expectNoWrites(b, before); expect(b.read).not.toHaveBeenCalled(); expect(b.objects.size).toBe(0); expect(bytes).toEqual(originalBytes);
    }
  }, 300_000);

  it.each(["company unverified", "company missing policy", "Claims missing policy", "Claims application denied", "Google non-company"] as const)("rejects genuine binary Word through %s with zero writes despite a workspace flag", async mode => {
    const bytes = await genuineLegacyWord(), company = mode.startsWith("company"), b = backend(company), ctx = context(1, mode === "company missing policy" || mode === "Google non-company");
    const created = await b.service.create(company ? { ...ctx, workspace: true } : ctx, { kind: "standalone" });
    if (mode === "Claims application denied") vi.mocked(b.permissions.applications).mockResolvedValue({ claimsDesk: false, workspace: true, workspaceAdmin: false, companyOwner: false });
    const service = mode.endsWith("missing policy") ? b.serviceFor(false) : b.service, before = copy(b.state); clearEffects(b);
    await expect(service.upload({ ...ctx, workspace: true }, { id: created.id, revision: 1, slot: "document", files: [{ filename: "synthetic.doc", bytes }] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expectNoWrites(b, before); expect(b.read).not.toHaveBeenCalled(); expect(b.objects.size).toBe(0);
  }, 300_000);

  it("does not broaden Total Loss slots for genuine binary Word or permit Claims images", async () => {
    const word = await genuineLegacyWord(), b = backend(), created = await b.service.create(context(), { kind: "total_loss" });
    b.companyDocuments.add(created.id); const before = copy(b.state); clearEffects(b);
    for (const slot of ["ccc", "poa", "license", "registration", "title", "document"] as const) {
      await expect(b.service.upload({ ...context(), workspace: true }, { id: created.id, revision: 1, slot, files: [{ filename: "synthetic.doc", bytes: word }] })).rejects.toMatchObject({ code: "BAD_REQUEST" }); expectNoWrites(b, before);
    }
    expect(b.objects.size).toBe(0); expect(b.read).not.toHaveBeenCalled();
    const claims = backend(false), ctx = context(1, false), standalone = await claims.service.create(ctx, { kind: "standalone" }), claimsBefore = copy(claims.state); clearEffects(claims);
    const files = [{ filename: "claimed.doc", mimeType: WORKSPACE_DOC_MIME, bytes: await png() }];
    await expect(claims.service.upload({ ...ctx, workspace: true }, { id: standalone.id, revision: 1, slot: "document", files })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expectNoWrites(claims, claimsBefore); expect(claims.objects.size).toBe(0); expect(claims.read).not.toHaveBeenCalled();
  }, 300_000);
});

// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import JSZip from "jszip";
import sharp from "sharp";
const mocks = vi.hoisted(() => ({ viewer: null as any, autoRender: true, download: vi.fn(), assemble: vi.fn(), archive: vi.fn(), read: vi.fn() }));
// The browser download boundary is audited independently with real Blob/anchor tests.
vi.mock("@/lib/subroDownload", () => ({ downloadSubroBytes: (bytes: Uint8Array, mime: string, name: string) => mocks.download(`data:${mime};base64,${Buffer.from(bytes).toString("base64")}`, name) }));
vi.mock("@/lib/subroDemandPacket", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/subroDemandPacket")>();
  return { ...actual, assembleSubroDemandPacket: mocks.assemble, createSubroDemandZip: mocks.archive, readSubroAttachment: mocks.read };
});
vi.mock("@/components/DocgenPdfPreview", () => ({ default: (props: any) => {
  mocks.viewer = props;
  React.useEffect(() => { if (mocks.autoRender) props.onFirstPageRendered?.(); }, [props.src]);
  return React.createElement("section", { "aria-label": props.title });
} }));
import SubroDemandPacket from "./SubroDemandPacket";
import type { SubroAttachments } from "@/lib/subroDemandPacket";
let root: Root, container: HTMLDivElement, cover: Uint8Array, image: Uint8Array, jpeg: Uint8Array;
async function pdf(markers: string[], photo?: Uint8Array, mime = "png") {
  const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica);
  const embedded = photo ? mime === "jpeg" ? await doc.embedJpg(photo) : await doc.embedPng(photo) : null;
  markers.forEach(marker => { const page = doc.addPage([300, 400]); page.drawText(marker, { x: 20, y: 30, font }); if (embedded) page.drawImage(embedded, { x: 20, y: 50, width: 100, height: 100 }); });
  return doc.save();
}
const element = <T extends HTMLElement>(id: string) => container.querySelector<T>(`#${id}`)!;
const button = (id: string) => element<HTMLButtonElement>(`sd-packet-${id}`);
async function click(item: HTMLElement) { await act(async () => { item.click(); }); }
async function mount(fingerprint = "original", key = "one", amount = "5000") {
  await act(async () => { root.render(<SubroDemandPacket key={key} text={`Demand text ${fingerprint}`} fingerprint={fingerprint + amount} filename="Whip_SubroDemand_SAMPLE.pdf" buildLetter={() => cover} estimateAmount={amount} />); });
}
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (reason: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
async function upload(kind: keyof SubroAttachments | "individualPhotos", bytes: Uint8Array, options: { name?: string; type?: string; size?: number; promise?: Promise<ArrayBuffer> } = {}) {
  const isPhoto = kind === "individualPhotos";
  const file = { name: options.name ?? (isPhoto ? "photo.png" : `${kind}.pdf`), type: options.type ?? (isPhoto ? "image/png" : "application/pdf"), size: options.size ?? bytes.length, arrayBuffer: () => options.promise ?? Promise.resolve(Uint8Array.from(bytes).buffer) };
  await act(async () => {
    const input = element<HTMLInputElement>(`sd-packet-${kind === "photos" ? "individualPhotos" : kind}`);
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function remove(kind: keyof SubroAttachments | "individualPhotos") {
  const label = { finalBill: "Final bill PDF", imageReport: "Image report PDF", photos: "Photos PDF", individualPhotos: "individual photos" }[kind];
  await click(container.querySelector(`[aria-label="Remove ${label}"]`)!);
}
async function waitFor(predicate: () => boolean) {
  for (let attempt = 0; attempt < 100 && !predicate(); attempt++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  if (!predicate()) throw new Error(`Async operation did not complete: ${container.querySelector('[role="alert"]')?.textContent ?? container.textContent}`);
}
async function ready() {
  await click(button("preview")); await waitFor(() => !!element("sd-packet-review")); await click(element("sd-packet-review"));
}
async function uploadFiles(kind: keyof SubroAttachments | "individualPhotos", files: File[]) {
  await act(async () => {
    const input = element<HTMLInputElement>(`sd-packet-${kind === "photos" ? "individualPhotos" : kind}`);
    Object.defineProperty(input, "files", { configurable: true, value: files });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function photoFiles(method: "select" | "drop", files: File[]) {
  if (method === "select") return uploadFiles("individualPhotos", files);
  const dropzone = element("sd-packet-photo-dropzone"), dragover = new Event("dragover", { bubbles: true, cancelable: true }), drop = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(drop, "dataTransfer", { value: { files } });
  await act(async () => { dropzone.dispatchEvent(dragover); dropzone.dispatchEvent(drop); });
  expect(dragover.defaultPrevented).toBe(true); expect(drop.defaultPrevented).toBe(true);
}
function selectedFile(bytes: Uint8Array, size = bytes.length, name = "photo.png", promise?: Promise<ArrayBuffer>): File {
  return { name, type: name.endsWith(".pdf") ? "application/pdf" : "image/png", size, arrayBuffer: vi.fn(() => promise ?? Promise.resolve(Uint8Array.from(bytes).buffer)) } as unknown as File;
}
async function rasterPdf(width: number, height: number) {
  const doc = await PDFDocument.create(), page = doc.addPage([300, 400]);
  const image = doc.context.flateStream(new Uint8Array([0, 0, 0]), { Type: "XObject", Subtype: "Image", Width: width, Height: height, BitsPerComponent: 8, ColorSpace: "DeviceRGB" });
  page.node.set(PDFName.of("Resources"), doc.context.obj({ XObject: { Image: doc.context.register(image) } }));
  return doc.save();
}
async function downloadArchive() {
  const count = mocks.download.mock.calls.length;
  await click(button("download-zip")); await waitFor(() => mocks.download.mock.calls.length > count);
}
async function decodedPreview() { return PDFDocument.load(new Uint8Array(Buffer.from(mocks.viewer.src.split(",")[1], "base64"))); }
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.viewer = null; mocks.autoRender = true; mocks.download.mockReset();
  const actual = await vi.importActual<typeof import("@/lib/subroDemandPacket")>("@/lib/subroDemandPacket");
  mocks.assemble.mockReset().mockImplementation(actual.assembleSubroDemandPacket);
  mocks.archive.mockReset().mockImplementation(actual.createSubroDemandZip);
  mocks.read.mockReset().mockImplementation(actual.readSubroAttachment);
  cover = await pdf(["DEMAND", "LOU SUPPORT"]);
  image = new Uint8Array(await sharp({ create: { width: 96, height: 96, channels: 3, background: "#b75012" } }).png().toBuffer());
  jpeg = new Uint8Array(await sharp(image).jpeg().toBuffer());
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => { root.unmount(); }); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("native Subro required photo / reviewed PDF and ZIP controls", () => {
  it("has one visible photo input accepting JPEG/PNG batches or one PDF before the separate PDF enclosures", async () => {
    await mount();
    const primary = element<HTMLInputElement>("sd-packet-individualPhotos");
    const primaryLabel = container.querySelector<HTMLLabelElement>('label[for="sd-packet-individualPhotos"]')!;
    expect(primaryLabel.textContent).toBe("Upload photos — JPEG / PNG or one PDF");
    expect(primaryLabel.control).toBe(primary); expect(Array.from(primary.labels ?? [])).toContain(primaryLabel);
    expect(primaryLabel.closest('[hidden], [aria-hidden="true"]')).toBeNull(); expect(primary.closest('[hidden], [aria-hidden="true"]')).toBeNull();
    for (const item of [primaryLabel, primary]) {
      expect(getComputedStyle(item).display).not.toBe("none"); expect(getComputedStyle(item).visibility).not.toBe("hidden");
    }
    expect(primary.type).toBe("file"); expect(primary.multiple).toBe(true);
    expect(primary.accept.split(",")).toEqual(expect.arrayContaining([".jpg", ".jpeg", ".png", "image/jpeg", "image/png", ".pdf", "application/pdf"]));
    expect(container.querySelector('#sd-packet-photos, label[for="sd-packet-photos"]')).toBeNull();
    expect(container.textContent).not.toContain("More photo evidence");
    expect(element("sd-packet-photo-dropzone").contains(primary)).toBe(true);
    expect(element("sd-packet-photo-dropzone").querySelectorAll('input[type="file"]')).toHaveLength(1);
    expect(primary.getAttribute("aria-describedby")).toBe("sd-packet-photo-help"); expect(element("sd-packet-photo-help").textContent).toContain("20+ photos");
    expect(element("sd-packet-photo-help").textContent).toContain("one photos PDF");
    expect(Array.from(container.querySelectorAll('input[type="file"]'), input => input.id)).toEqual(["sd-packet-individualPhotos", "sd-packet-finalBill", "sd-packet-imageReport"]);
    for (const kind of ["finalBill", "imageReport"]) {
      const input = element<HTMLInputElement>(`sd-packet-${kind}`);
      expect(input.accept).toBe(".pdf,application/pdf"); expect(input.multiple).toBe(false);
      expect(element("sd-packet-photo-dropzone").contains(input)).toBe(false);
    }
    const ids = Array.from(container.querySelectorAll("[id]"), item => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("opts into bounded PDF loading and keeps originals through failed-preview retry without retaining review", async () => {
    await mount("loading-recovery", "one", "6000");
    const original = selectedFile(image, image.length, "retained.png");
    await uploadFiles("individualPhotos", [original]);
    await ready();
    expect(mocks.viewer.loadTimeoutMs).toBe(30_000);
    expect(button("download-zip").disabled).toBe(false);
    const currentSource = mocks.viewer.src;
    const reads = vi.mocked(original.arrayBuffer).mock.calls.length;
    await act(async () => mocks.viewer.onPreviewError());
    expect(button("download-zip").disabled).toBe(true);
    expect(element<HTMLInputElement>("sd-packet-review").disabled).toBe(true);
    expect(element<HTMLInputElement>("sd-packet-review").checked).toBe(false);
    expect(container.textContent).toContain("retained.png");
    expect(mocks.viewer.src).toBe(currentSource);
    await act(async () => mocks.viewer.onFirstPageRendered());
    expect(element<HTMLInputElement>("sd-packet-review").disabled).toBe(false);
    expect(button("download-zip").disabled).toBe(true);
    await click(element("sd-packet-review"));
    await downloadArchive();
    const zip = await JSZip.loadAsync(Buffer.from(mocks.download.mock.calls.at(-1)![0].split(",")[1], "base64"));
    expect(await zip.file("photos/original-001-retained.png")!.async("uint8array")).toEqual(image);
    expect(vi.mocked(original.arrayBuffer).mock.calls.length).toBe(reads);
  });
  it("requires actual photos; empty, checkbox-only or text-only PDF cannot produce a packet", async () => {
    await mount(); expect(button("preview").disabled).toBe(true);
    await upload("finalBill", await pdf(["BILL"])); await upload("imageReport", await pdf(["REPORT"]));
    await upload("photos", await pdf(["photos filename but no images"]));
    expect(button("preview").disabled).toBe(true); expect(mocks.assemble).not.toHaveBeenCalled();
    await upload("individualPhotos", image); expect(button("preview").disabled).toBe(false);
  });
  it("recognizes actual claim photos in the image report without duplicate photo upload and retains report originals in ZIP", async () => {
    await mount("report-only", "one", "6000");
    const report = await pdf(["IMAGE REPORT"], jpeg, "jpeg");
    await upload("imageReport", report);
    expect(button("preview").disabled).toBe(false);
    await ready(); expect(button("download-zip").disabled).toBe(false);
    await downloadArchive();
    const zip = await JSZip.loadAsync(Buffer.from(mocks.download.mock.calls.at(-1)![0].split(",")[1], "base64"));
    expect(await zip.file("sources/02-imageReport-imageReport.pdf")!.async("uint8array")).toEqual(report);
    expect((await zip.file(/photos\/extracted-/)[0].async("uint8array"))).toEqual(jpeg);
    await remove("imageReport"); expect(button("preview").disabled).toBe(true); expect(button("download-zip").disabled).toBe(true);
  });
  it("includes actual bill/report/photo PDF pages and originals; ZIP contains the exact same reviewed PDF", async () => {
    await mount(); const bill = await pdf(["BILL 1", "BILL 2"]), report = await pdf(["REPORT"]), photos = await pdf(["PHOTO 1", "PHOTO 2"], image);
    await upload("finalBill", bill); await upload("imageReport", report); await upload("photos", photos); await upload("individualPhotos", image);
    await ready(); expect((await decodedPreview()).getPageCount()).toBe(8);
    expect(mocks.viewer.allowDownload).toBe(false); await click(button("download"));
    const reviewed = mocks.viewer.src; expect(mocks.download).toHaveBeenCalledWith(reviewed, "Whip_SubroDemand_SAMPLE.pdf");
    await downloadArchive(); expect(mocks.download).toHaveBeenCalledTimes(2);
    const [url, name] = mocks.download.mock.calls.at(-1)!; expect(url).toMatch(/^data:application\/zip;base64,/); expect(name).toBe("Whip_SubroDemand_SAMPLE.zip");
    const zip = await JSZip.loadAsync(Buffer.from(url.split(",")[1], "base64"));
    expect(await zip.file("Whip_SubroDemand_SAMPLE.pdf")!.async("uint8array")).toEqual(new Uint8Array(Buffer.from(reviewed.split(",")[1], "base64")));
    expect(await zip.file("sources/01-finalBill-finalBill.pdf")!.async("uint8array")).toEqual(bill);
    expect(await zip.file("sources/02-imageReport-imageReport.pdf")!.async("uint8array")).toEqual(report);
    expect(await zip.file("sources/03-photos-photos.pdf")!.async("uint8array")).toEqual(photos);
    expect(await zip.file("photos/original-001-photo.png")!.async("uint8array")).toEqual(image);
  });
  it.each(["select", "drop"] as const)("accepts 24 mixed JPEG/PNG originals at once via unified %s and preserves every photo in selection order in the reviewed PDF and ZIP", async method => {
    await mount();
    const input = element<HTMLInputElement>("sd-packet-individualPhotos");
    expect(input.type).toBe("file"); expect(input.multiple).toBe(true);
    expect(input.accept.split(",")).toEqual(expect.arrayContaining([".jpg", ".jpeg", ".png", "image/jpeg", "image/png"]));
    const originals = await Promise.all(Array.from({ length: 24 }, async (_, index) => {
      const extension = ["jpg", "png", "jpeg"][index % 3];
      const mime = extension === "png" ? "image/png" : "image/jpeg";
      // Unique dimensions/bytes and reverse filenames expose reordering or omission.
      const width = 96 + index, height = 96;
      const raster = sharp({ create: { width, height, channels: 3, background: { r: 40 + index * 7, g: 90, b: 180 - index * 3 } } });
      const bytes = new Uint8Array(await (mime === "image/png" ? raster.png() : raster.jpeg()).toBuffer());
      const name = `claim-${String(24 - index).padStart(2, "0")}.${extension}`;
      const selected = selectedFile(bytes, bytes.length, name);
      const file = mime === "image/png" ? selected : { ...selected, type: "image/jpeg" } as File;
      return { name, mime, bytes, width, height, file };
    }));
    await photoFiles(method, originals.map(photo => photo.file));
    await waitFor(() => !button("preview").disabled);
    expect(container.textContent).toContain(`24 original photos selected: ${originals.map(photo => photo.name).join(", ")}`);
    originals.forEach(photo => expect(photo.file.arrayBuffer).toHaveBeenCalledTimes(1));
    expect(mocks.assemble).not.toHaveBeenCalled();
    await ready();
    expect(mocks.assemble).toHaveBeenCalledTimes(1);
    expect(mocks.assemble.mock.calls[0][1]).toEqual({ finalBill: null, imageReport: null, photos: null });
    const expectedSources = originals.map(({ name, mime, bytes }) => ({ name, mime, bytes }));
    expect(mocks.assemble.mock.calls[0][2].map(({ name, mime, bytes }: any) => ({ name, mime, bytes }))).toEqual(expectedSources);
    const reviewed = mocks.viewer.src, packet = await decodedPreview();
    expect(packet.getPageCount()).toBe(26);
    expect(packet.getPages().slice(0, 2).map(page => page.getSize())).toEqual([{ width: 300, height: 400 }, { width: 300, height: 400 }]);
    expect(packet.getPages().slice(2).map(page => page.getSize())).toEqual(originals.map(({ width, height }) => ({ width, height })));
    expect(button("download").disabled).toBe(false); expect(button("download-zip").disabled).toBe(false);
    await click(button("download"));
    expect(mocks.download).toHaveBeenCalledWith(reviewed, "Whip_SubroDemand_SAMPLE.pdf");
    await downloadArchive();
    expect(mocks.archive).toHaveBeenCalledTimes(1); expect(mocks.download).toHaveBeenCalledTimes(2);
    expect(mocks.archive.mock.calls[0][3].map(({ name, mime, bytes }: any) => ({ name, mime, bytes }))).toEqual(expectedSources);
    const [url, name] = mocks.download.mock.calls.at(-1)!;
    expect(url).toMatch(/^data:application\/zip;base64,/); expect(name).toBe("Whip_SubroDemand_SAMPLE.zip");
    const zip = await JSZip.loadAsync(Buffer.from(url.split(",")[1], "base64"));
    expect(await zip.file("Whip_SubroDemand_SAMPLE.pdf")!.async("uint8array")).toEqual(new Uint8Array(Buffer.from(reviewed.split(",")[1], "base64")));
    expect(await zip.file("sources/00-demand-and-lou.pdf")!.async("uint8array")).toEqual(cover);
    const paths = originals.map((photo, index) => `photos/original-${String(index + 1).padStart(3, "0")}-${photo.name}`);
    expect(zip.file(/^photos\/original-/).map(file => file.name)).toEqual(paths);
    for (let index = 0; index < originals.length; index++) expect(await zip.file(paths[index])!.async("uint8array")).toEqual(originals[index].bytes);
  });
  it.each(["select", "drop"] as const)("routes one photos PDF through unified %s and the real PDF parser, retaining pages and exact source bytes", async method => {
    await mount();
    const bytes = await pdf(["PHOTO 1", "PHOTO 2"], jpeg, "jpeg"), file = selectedFile(bytes, bytes.length, "claim-photos.pdf");
    await photoFiles(method, [file]);
    expect(mocks.read).toHaveBeenCalledTimes(1); expect(mocks.read.mock.calls[0][0]).toBe(file); expect(file.arrayBuffer).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("claim-photos.pdf"); expect(container.textContent).not.toContain("original photos selected");
    const area = element("sd-packet-photo-dropzone");
    expect(area.textContent).toContain(file.name); expect(area.querySelector('[aria-label="Remove Photos PDF"]')).not.toBeNull();
    await ready(); expect((await decodedPreview()).getPageCount()).toBe(4);
    expect(mocks.assemble.mock.calls[0][1].photos).toMatchObject({ name: file.name, bytes }); expect(mocks.assemble.mock.calls[0][2]).toEqual([]);
    await downloadArchive();
    const zip = await JSZip.loadAsync(Buffer.from(mocks.download.mock.calls.at(-1)![0].split(",")[1], "base64"));
    expect(await zip.file("sources/03-photos-claim-photos.pdf")!.async("uint8array")).toEqual(bytes);
    expect(await zip.file("photos/extracted-001-embedded-photo-001.jpg")!.async("uint8array")).toEqual(jpeg);
    const invalid = selectedFile(image, image.length, "not-really-a.pdf"); await photoFiles(method, [invalid]);
    expect(mocks.read.mock.calls.at(-1)![0]).toBe(invalid); expect(invalid.arrayBuffer).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="alert"]')).not.toBeNull(); expect(button("preview").disabled).toBe(true); expect(button("download-zip").disabled).toBe(true);
  });
  it.each([
    ["select", "pdf-first"], ["select", "image-first"], ["select", "multiple-pdfs"],
    ["drop", "pdf-first"], ["drop", "image-first"], ["drop", "multiple-pdfs"],
  ] as const)("rejects unified %s %s batches before any reads, retains every source and retires old review", async (method, selection) => {
    await mount();
    await upload("finalBill", await pdf(["RETAINED BILL"]), { name: "retained-bill.pdf" });
    await upload("imageReport", await pdf(["RETAINED REPORT"]), { name: "retained-report.pdf" });
    await upload("photos", await pdf(["RETAINED PHOTOS"], jpeg, "jpeg"), { name: "retained-photos.pdf" });
    await upload("individualPhotos", image, { name: "retained-original.png" }); await ready();
    const old = mocks.viewer, sources = mocks.assemble.mock.calls[0][1], originals = mocks.assemble.mock.calls[0][2];
    const firstPdf = selectedFile(cover, cover.length, "first.pdf"), secondPdf = selectedFile(cover, cover.length, "second.pdf"), photo = selectedFile(image);
    const files = selection === "multiple-pdfs" ? [firstPdf, secondPdf] : selection === "pdf-first" ? [firstPdf, photo] : [photo, firstPdf];
    const reads = mocks.read.mock.calls.length; await photoFiles(method, files);
    files.forEach(file => expect(file.arrayBuffer).not.toHaveBeenCalled()); expect(mocks.read).toHaveBeenCalledTimes(reads);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("not a mixed selection. Previously attached sources are retained.");
    for (const name of ["retained-bill.pdf", "retained-report.pdf", "retained-photos.pdf", "retained-original.png"]) expect(container.textContent).toContain(name);
    expect(container.querySelector('[aria-label="Subro demand packet PDF preview"]')).toBeNull(); expect(container.querySelector("#sd-packet-review")).toBeNull();
    await act(async () => { old.onFirstPageRendered(); });
    expect(button("download").disabled).toBe(true); expect(button("download-zip").disabled).toBe(true); expect(button("preview").disabled).toBe(false);
    await click(button("download")); await click(button("download-zip")); expect(mocks.download).not.toHaveBeenCalled(); expect(mocks.archive).not.toHaveBeenCalled(); expect(mocks.assemble).toHaveBeenCalledTimes(1);
    await ready(); expect(mocks.assemble.mock.calls[1][1]).toEqual(sources); expect(mocks.assemble.mock.calls[1][2]).toEqual(originals);
    expect((await decodedPreview()).getPageCount()).toBe(6); expect(button("download-zip").disabled).toBe(false);
  });
  it.each(["select", "drop"] as const)("an empty unified %s event keeps retained sources and the current reviewed packet", async method => {
    await mount(); await upload("photos", await pdf(["RETAINED PHOTOS"], jpeg, "jpeg"), { name: "retained-photos.pdf" });
    await upload("individualPhotos", image, { name: "retained-original.png" }); await ready();
    const reviewed = mocks.viewer.src, reads = mocks.read.mock.calls.length;
    await photoFiles(method, []);
    expect(container.textContent).toContain("retained-photos.pdf"); expect(container.textContent).toContain("1 original photos selected: retained-original.png");
    expect(mocks.read).toHaveBeenCalledTimes(reads); expect(mocks.assemble).toHaveBeenCalledTimes(1); expect(mocks.viewer.src).toBe(reviewed);
    expect(element<HTMLInputElement>("sd-packet-review").checked).toBe(true); expect(button("download").disabled).toBe(false); expect(button("download-zip").disabled).toBe(false);
    await downloadArchive();
    const zip = await JSZip.loadAsync(Buffer.from(mocks.download.mock.calls.at(-1)![0].split(",")[1], "base64"));
    expect(await zip.file("photos/original-001-retained-original.png")!.async("uint8array")).toEqual(image); expect(zip.file("sources/03-photos-retained-photos.pdf")).not.toBeNull();
  });
  it("forwards an entire real drop-event image batch in order and invalidates old review before reads finish", async () => {
    await mount(); await upload("individualPhotos", image, { name: "old-original.png" }); await ready();
    const old = mocks.viewer, late = deferred<ArrayBuffer>();
    const first = { ...selectedFile(jpeg, jpeg.length, "z-first.jpg", late.promise), type: "image/jpeg" } as File;
    const second = selectedFile(image, image.length, "a-second.png"), files = [first, second];
    const dropzone = element("sd-packet-photo-dropzone"), dragover = new Event("dragover", { bubbles: true, cancelable: true }), drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { files } });
    await act(async () => { dropzone.dispatchEvent(dragover); dropzone.dispatchEvent(drop); });
    expect(dragover.defaultPrevented).toBe(true); expect(drop.defaultPrevented).toBe(true); expect(first.arrayBuffer).toHaveBeenCalledTimes(1); expect(second.arrayBuffer).not.toHaveBeenCalled();
    expect(container.querySelector('[aria-label="Subro demand packet PDF preview"]')).toBeNull(); expect(container.querySelector("#sd-packet-review")).toBeNull();
    await act(async () => { old.onFirstPageRendered(); });
    expect(button("preview").disabled).toBe(true); expect(button("download").disabled).toBe(true); expect(button("download-zip").disabled).toBe(true);
    await click(button("download")); await click(button("download-zip")); expect(mocks.download).not.toHaveBeenCalled();
    await act(async () => { late.resolve(Uint8Array.from(jpeg).buffer); }); await waitFor(() => !button("preview").disabled);
    files.forEach(file => expect(file.arrayBuffer).toHaveBeenCalledTimes(1)); expect(mocks.read).not.toHaveBeenCalled();
    expect(container.textContent).toContain("2 original photos selected: z-first.jpg, a-second.png"); expect(container.textContent).not.toContain("old-original.png");
    expect(button("download").disabled).toBe(true); expect(button("download-zip").disabled).toBe(true);
    await ready();
    expect(mocks.assemble.mock.calls[1][2].map(({ name, mime, bytes }: any) => ({ name, mime, bytes }))).toEqual([{ name: first.name, mime: "image/jpeg", bytes: jpeg }, { name: second.name, mime: "image/png", bytes: image }]);
    expect((await decodedPreview()).getPageCount()).toBe(4); expect(button("download-zip").disabled).toBe(false);
  });
  it.each(["4999.99", "5000", "5000.00", "5000.01", "6000"])("uses strict >$5000 production ZIP policy at %s", async amount => {
    await mount("original", "one", amount); await upload("individualPhotos", image); await ready();
    expect(button("download").disabled).toBe(Number(amount) > 5000); expect(button("download-zip").disabled).toBe(false);
    await downloadArchive(); expect(mocks.download).toHaveBeenCalledTimes(1); expect(mocks.download.mock.calls[0][1]).toMatch(/\.zip$/);
  });
  it("can use photo PDF only when JPEG originals extract; unsupported PNG PDF needs explicit individual originals for ZIP", async () => {
    await mount(); await upload("photos", await pdf(["PHOTO"], jpeg, "jpeg")); await ready();
    expect(button("download-zip").disabled).toBe(false); await downloadArchive();
    const zip = await JSZip.loadAsync(Buffer.from(mocks.download.mock.calls.at(-1)![0].split(",")[1], "base64"));
    expect(await zip.file("photos/extracted-001-embedded-photo-001.jpg")!.async("uint8array")).toEqual(jpeg);
    await upload("photos", await pdf(["PNG PHOTO"], image)); await ready();
    expect(button("download").disabled).toBe(false); expect(button("download-zip").disabled).toBe(true);
    expect(container.textContent).toContain("PDF page renders are not original individual photos");
    await upload("individualPhotos", image); await ready(); expect(button("download-zip").disabled).toBe(false);
  });
  it("keeps bill/report optional while requiring photos and allows images without any PDF enclosure", async () => {
    await mount(); await upload("individualPhotos", image); await ready(); expect((await decodedPreview()).getPageCount()).toBe(3);
    expect(mocks.assemble.mock.calls.at(-1)![1]).toEqual({ finalBill: null, imageReport: null, photos: null });
  });
  it.each(["photos", "finalBill", "imageReport", "individualPhotos"] as const)("replacement/removal of %s retires preview and review and preserves other sources", async kind => {
    await mount(); await upload("individualPhotos", image);
    for (const key of ["finalBill", "imageReport", "photos"] as const) await upload(key, await pdf([key], key === "photos" ? image : undefined));
    const area = element("sd-packet-photo-dropzone");
    expect(area.textContent).toContain("photos.pdf"); expect(area.textContent).toContain("1 original photos selected: photo.png");
    expect(area.querySelector('[aria-label="Remove Photos PDF"]')).not.toBeNull(); expect(area.querySelector('[aria-label="Remove individual photos"]')).not.toBeNull();
    await ready(); const old = mocks.viewer;
    await upload(kind, kind === "individualPhotos" ? image : await pdf(["REPLACEMENT"], kind === "photos" ? image : undefined));
    expect(container.querySelector('[aria-label="Subro demand packet PDF preview"]')).toBeNull(); expect(button("download").disabled).toBe(true);
    await act(async () => { old.onFirstPageRendered(); }); await ready();
    await remove(kind); expect(button("download").disabled).toBe(true); await ready();
    expect(area.querySelector('[aria-label="Remove Photos PDF"]') !== null).toBe(kind !== "photos");
    expect(area.querySelector('[aria-label="Remove individual photos"]') !== null).toBe(kind !== "individualPhotos");
    expect((await decodedPreview()).getPageCount()).toBe(5);
  });
  it("rejects unsafe PDF and malformed original photo without retaining the old preview", async () => {
    await mount(); await upload("individualPhotos", image); await ready();
    const doc = await PDFDocument.load(await pdf(["ACTIVE"])); doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj({ S: "JavaScript" }));
    await upload("photos", await doc.save()); expect(container.querySelector('[role="alert"]')?.textContent).toContain("active content"); expect(button("download").disabled).toBe(true);
    await upload("individualPhotos", new Uint8Array([1])); expect(container.querySelector('[role="alert"]')?.textContent).toContain("PNG"); expect(button("preview").disabled).toBe(true);
  });
  it.each(["remove", "replace", "unmount"])("ignores late PDF upload success after %s", async action => {
    await mount(); await upload("individualPhotos", image); const bytes = await pdf(["OLD"], image); const late = deferred<ArrayBuffer>();
    await upload("photos", bytes, { name: "old.pdf", promise: late.promise }); expect(button("preview").disabled).toBe(true);
    expect(element("sd-packet-photo-dropzone").textContent).toContain("Checking PDF…");
    expect(element("sd-packet-photo-dropzone").querySelector('[aria-label="Remove Photos PDF"]')).not.toBeNull();
    if (action === "remove") await remove("photos");
    if (action === "replace") await upload("photos", await pdf(["NEW"], image), { name: "new.pdf" });
    if (action === "unmount") { await mount("original", "reopened"); await upload("individualPhotos", image); }
    await act(async () => { late.resolve(Uint8Array.from(bytes).buffer); }); expect(container.textContent).not.toContain("old.pdf");
    await ready(); expect((await decodedPreview()).getPageCount()).toBe(action === "replace" ? 4 : 3);
  });
  it("ignores late failure after replacement and retains current loading", async () => {
    await mount(); const old = deferred<ArrayBuffer>(), next = deferred<ArrayBuffer>(), bytes = await pdf(["PHOTO"], image);
    await upload("photos", bytes, { promise: old.promise }); await upload("photos", bytes, { promise: next.promise, name: "new.pdf" });
    await act(async () => { old.reject(new Error("obsolete failure")); }); expect(container.textContent).not.toContain("obsolete failure"); expect(button("preview").disabled).toBe(true);
    await act(async () => { next.resolve(Uint8Array.from(bytes).buffer); }); expect(container.textContent).toContain("new.pdf");
  });
  it.each(["edit", "remove", "replace", "reopen"])("discards late generated PDF and ZIP download after %s", async action => {
    await mount(); await upload("individualPhotos", image); await ready();
    const late = deferred<Uint8Array>(); mocks.archive.mockReturnValueOnce(late.promise); await click(button("download-zip"));
    if (action === "edit") await mount("edited"); if (action === "remove") await remove("individualPhotos");
    if (action === "replace") await upload("individualPhotos", image, { name: "replacement.png" });
    if (action === "reopen") await mount("original", "reopened");
    await act(async () => { late.resolve(new Uint8Array([1, 2])); }); expect(mocks.download).not.toHaveBeenCalled(); expect(button("download").disabled).toBe(true);
    if (action === "remove" || action === "reopen") await upload("individualPhotos", image);
    const pdfLate = deferred<Uint8Array>(); mocks.assemble.mockReturnValueOnce(pdfLate.promise); await click(button("preview")); await mount("further edit");
    await act(async () => { pdfLate.resolve(cover); }); expect(container.querySelector('[aria-label="Subro demand packet PDF preview"]')).toBeNull();
  });
  it("keeps exact reviewed PDF after ZIP failure; serializes duplicate clicks and never claims OS save", async () => {
    await mount(); await upload("individualPhotos", image); await ready(); const reviewed = mocks.viewer.src;
    const late = deferred<Uint8Array>(); mocks.archive.mockReturnValueOnce(late.promise);
    await act(async () => { button("download-zip").click(); button("download-zip").click(); }); expect(mocks.archive).toHaveBeenCalledTimes(1);
    await act(async () => { late.reject(new Error("ZIP output exceeds limit")); });
    expect(button("download").disabled).toBe(false); expect(mocks.viewer.src).toBe(reviewed); expect(mocks.download).not.toHaveBeenCalled(); expect(container.textContent).not.toContain("saved successfully");
  });
  it("does not initiate a pending ZIP download after current render proof fails", async () => {
    await mount(); await upload("individualPhotos", image); await ready();
    const late = deferred<Uint8Array>(); mocks.archive.mockReturnValueOnce(late.promise); await click(button("download-zip"));
    await act(async () => { mocks.viewer.onPreviewError(); });
    await act(async () => { late.resolve(new Uint8Array([1])); });
    expect(mocks.download).not.toHaveBeenCalled(); expect(button("download-zip").disabled).toBe(true);
  });
  it("retiring an in-flight individual-photo selection prevents late originals from returning", async () => {
    await mount(); const late = deferred<ArrayBuffer>(); await upload("individualPhotos", image, { promise: late.promise, name: "old-photo.png" });
    await remove("individualPhotos"); await upload("individualPhotos", image, { name: "new-photo.png" });
    await act(async () => { late.resolve(Uint8Array.from(image).buffer); });
    expect(container.textContent).not.toContain("old-photo.png"); expect(container.textContent).toContain("new-photo.png");
    await ready(); expect((await decodedPreview()).getPageCount()).toBe(3);
  });
  it("requires current successful rendering and ignores stale viewer events", async () => {
    mocks.autoRender = false; await mount(); await upload("individualPhotos", image); await click(button("preview")); const old = mocks.viewer;
    expect(element<HTMLInputElement>("sd-packet-review").disabled).toBe(true); await act(async () => { old.onFirstPageRendered(); }); await click(element("sd-packet-review"));
    await mount("edited"); await click(button("preview")); await act(async () => { old.onFirstPageRendered(); }); expect(element<HTMLInputElement>("sd-packet-review").disabled).toBe(true);
    await act(async () => { mocks.viewer.onFirstPageRendered(); }); await click(element("sd-packet-review"));
    await act(async () => { old.onPreviewError(); }); expect(button("download").disabled).toBe(false);
    await act(async () => { mocks.viewer.onPreviewError(); }); expect(button("download").disabled).toBe(true); expect(element<HTMLInputElement>("sd-packet-review").checked).toBe(false);
  });
  it("keeps all bytes in memory, does not create object URLs/persist/auto-generate, and remount clears sources", async () => {
    const url = vi.spyOn(URL, "createObjectURL"), storage = vi.spyOn(Storage.prototype, "setItem");
    await mount(); await upload("individualPhotos", image); expect(mocks.assemble).not.toHaveBeenCalled(); await ready(); await downloadArchive();
    expect(url).not.toHaveBeenCalled(); expect(storage).not.toHaveBeenCalled(); await mount("original", "clear"); expect(button("preview").disabled).toBe(true);
  });
});

describe("Subro aggregate upload reservations", () => {
  const MiB = 1024 * 1024;
  it("counts concurrent pending selections, admits exactly 50 MiB and rejects overflow before arrayBuffer", async () => {
    await mount();
    const billLate = deferred<ArrayBuffer>(), reportLate = deferred<ArrayBuffer>(), photoLate = deferred<ArrayBuffer>();
    const bill = selectedFile(cover, 20 * MiB, "bill.pdf", billLate.promise), report = selectedFile(cover, 20 * MiB, "report.pdf", reportLate.promise);
    const photo = selectedFile(image, 10 * MiB, "photo.png", photoLate.promise);
    await uploadFiles("finalBill", [bill]); await uploadFiles("imageReport", [report]); await uploadFiles("individualPhotos", [photo]);
    expect(bill.arrayBuffer).toHaveBeenCalledTimes(1); expect(report.arrayBuffer).toHaveBeenCalledTimes(1); expect(photo.arrayBuffer).toHaveBeenCalledTimes(1);
    const blocked = selectedFile(cover, 1, "overflow.pdf"); await uploadFiles("photos", [blocked]);
    expect(blocked.arrayBuffer).not.toHaveBeenCalled(); expect(container.querySelector('[role="alert"]')?.textContent).toContain("50 MiB combined input limit");
    expect(button("preview").disabled).toBe(true);
    await act(async () => { billLate.resolve(Uint8Array.from(cover).buffer); reportLate.resolve(Uint8Array.from(cover).buffer); photoLate.resolve(Uint8Array.from(image).buffer); });
    expect(container.textContent).toContain("bill.pdf"); expect(container.textContent).toContain("report.pdf"); await ready();
  });
  it("counts already retained bytes plus new multi-photo selections before reading any new file", async () => {
    await mount(); const retained = new Uint8Array(20 * MiB); retained.fill(32); retained.set(cover); retained.set(new TextEncoder().encode("\n%%EOF\n"), retained.length - 7);
    mocks.read.mockImplementation(async (file: File, budget: any) => {
      budget.checkBytes(file.size); budget.reserveRaster(0);
      return { name: file.name, bytes: retained, rasterPixels: 0 };
    });
    await upload("finalBill", cover, { size: retained.length, name: "retained-bill.pdf" });
    await upload("imageReport", cover, { size: retained.length, name: "retained-report.pdf" });
    await waitFor(() => container.textContent?.includes("retained-report.pdf") ?? false);
    const one = selectedFile(image, 6 * MiB), two = selectedFile(image, 6 * MiB, "second.png");
    await uploadFiles("individualPhotos", [one, two]);
    expect(one.arrayBuffer).not.toHaveBeenCalled(); expect(two.arrayBuffer).not.toHaveBeenCalled();
    expect(container.textContent).toContain("retained-bill.pdf"); expect(container.textContent).toContain("retained-report.pdf");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("50 MiB combined input limit");
    await remove("finalBill"); await uploadFiles("individualPhotos", [one, two]);
    expect(one.arrayBuffer).toHaveBeenCalledTimes(1); expect(two.arrayBuffer).toHaveBeenCalledTimes(1); expect(button("preview").disabled).toBe(false);
  });
  it.each(["remove", "replace", "reopen"])("releases only retired reservations after %s and ignores late failure", async action => {
    await mount(); const old = deferred<ArrayBuffer>(), next = deferred<ArrayBuffer>(), other = deferred<ArrayBuffer>();
    const bytes = await pdf(["BILL"]);
    await upload("finalBill", bytes, { size: 20 * MiB, promise: old.promise, name: "old.pdf" });
    await upload("imageReport", bytes, { size: 20 * MiB, promise: other.promise, name: "other.pdf" });
    if (action === "remove") { await remove("finalBill"); await upload("finalBill", bytes, { size: 20 * MiB, promise: next.promise, name: "new.pdf" }); }
    if (action === "replace") await upload("finalBill", bytes, { size: 20 * MiB, promise: next.promise, name: "new.pdf" });
    if (action === "reopen") { await mount("original", "fresh"); await upload("imageReport", bytes, { size: 20 * MiB, promise: other.promise, name: "other.pdf" }); await upload("finalBill", bytes, { size: 20 * MiB, promise: next.promise, name: "new.pdf" }); }
    await act(async () => { old.reject(new Error("obsolete failed upload")); });
    const over = selectedFile(image, 11 * MiB); await uploadFiles("individualPhotos", [over]);
    expect(over.arrayBuffer).not.toHaveBeenCalled(); expect(container.textContent).not.toContain("obsolete failed upload"); expect(container.textContent).not.toContain("old.pdf");
    await act(async () => { next.resolve(Uint8Array.from(bytes).buffer); other.resolve(Uint8Array.from(bytes).buffer); });
    expect(container.textContent).toContain("new.pdf"); expect(container.textContent).toContain("other.pdf");
    await upload("individualPhotos", image); await ready();
  });
  it("rejects actual bytes that outgrow the declared reservation without losing other inputs", async () => {
    await mount(); const pendingBill = deferred<ArrayBuffer>(), pendingReport = deferred<ArrayBuffer>();
    await upload("finalBill", cover, { size: 20 * MiB, promise: pendingBill.promise });
    await upload("imageReport", cover, { size: 20 * MiB, promise: pendingReport.promise });
    await upload("individualPhotos", new Uint8Array(11 * MiB), { size: 1 });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("50 MiB combined input limit");
    await act(async () => { pendingBill.resolve(Uint8Array.from(cover).buffer); pendingReport.resolve(Uint8Array.from(cover).buffer); });
    expect(container.textContent).toContain("finalBill.pdf"); expect(container.textContent).toContain("imageReport.pdf");
    await upload("individualPhotos", image); await ready();
  });
  it("rejects PDF/photo aggregate overflow before PNG decode, preserves bill/report and releases failure budget", async () => {
    await mount();
    await upload("finalBill", await rasterPdf(5000, 4000), { name: "twenty-mp-bill.pdf" });
    await upload("imageReport", await rasterPdf(5000, 4000), { name: "twenty-mp-report.pdf" });
    const embed = vi.spyOn(PDFDocument.prototype, "embedPng");
    try {
      await upload("individualPhotos", image);
      expect(embed).not.toHaveBeenCalled(); expect(container.querySelector('[role="alert"]')?.textContent).toContain("40 megapixels aggregate");
    } finally { embed.mockRestore(); }
    expect(container.textContent).toContain("twenty-mp-bill.pdf"); expect(container.textContent).toContain("twenty-mp-report.pdf");
    await remove("finalBill"); await upload("individualPhotos", image); await ready();
    expect(mocks.assemble.mock.calls.at(-1)![1].imageReport.name).toBe("twenty-mp-report.pdf");
  });
  it("counts every individual photo in one selection, not just each image's dimensions", async () => {
    await mount();
    // A real 96x96 PNG plus declared PDF pixels leaves exactly one photo's space.
    await upload("finalBill", await rasterPdf(1, 40_000_000 - 96 * 96));
    const first = selectedFile(image), second = selectedFile(image, image.length, "second.png");
    const embed = vi.spyOn(PDFDocument.prototype, "embedPng");
    try {
      await uploadFiles("individualPhotos", [first, second]);
      expect(embed).toHaveBeenCalledTimes(1); expect(container.querySelector('[role="alert"]')?.textContent).toContain("40 megapixels aggregate");
      expect(button("preview").disabled).toBe(true);
    } finally { embed.mockRestore(); }
    await uploadFiles("individualPhotos", [first]); expect(button("preview").disabled).toBe(false);
  });
  it("accounts for concurrently parsed PDF image budgets and keeps the admitted source", async () => {
    await mount(); const first = deferred<ArrayBuffer>(), second = deferred<ArrayBuffer>(), bytes = await rasterPdf(5000, 5000);
    await upload("finalBill", bytes, { name: "first.pdf", promise: first.promise });
    await upload("imageReport", bytes, { name: "second.pdf", promise: second.promise });
    await act(async () => { first.resolve(Uint8Array.from(bytes).buffer); });
    await waitFor(() => container.textContent?.includes("first.pdf") ?? false);
    await act(async () => { second.resolve(Uint8Array.from(bytes).buffer); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("40 megapixels aggregate");
    expect(container.textContent).toContain("first.pdf"); expect(container.textContent).not.toContain("second.pdf");
    await upload("individualPhotos", image); await ready(); expect(mocks.assemble.mock.calls.at(-1)![1].finalBill.name).toBe("first.pdf");
  });
  it("releases a photo reservation after decode failure and rejects >100 files before reading", async () => {
    await mount(); const corrupt = Uint8Array.from(image);
    // Valid bounded header, deliberately unreadable compressed body.
    corrupt.fill(0, 33);
    await upload("individualPhotos", corrupt); expect(container.querySelector('[role="alert"]')?.textContent).toContain("corrupt");
    const files = Array.from({ length: 101 }, (_, index) => selectedFile(image, image.length, `${index}.png`));
    await uploadFiles("individualPhotos", files);
    expect(files.every(file => (file.arrayBuffer as any).mock.calls.length === 0)).toBe(true);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("100 individual photos");
    await upload("individualPhotos", image); await ready();
    expect(container.textContent).toContain("40 megapixels aggregate"); expect(container.textContent).toContain("do not guarantee performance on every phone");
  });
});

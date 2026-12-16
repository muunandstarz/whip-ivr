// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import type { Window } from "happy-dom";
import { syncClaimsDeskPwaHead } from "./claimsDeskPwa";
import { isClaimsDeskInstallSurface, CLAIMS_DESK_MANIFEST } from "@shared/claimsDeskPwa";
import { brandCompanyAvowHtml } from "../../../server/_core/avowCompanyWeb";
import { applyCompanyAvowPwaHead } from "./avowCompanyPwa";
import { AVOW_WORKSPACE_MANIFEST } from "@shared/avowCompanyPwa";
const template = readFileSync("client/index.html", "utf8");
const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");
const hrefs = (doc: Document, rel: string) => Array.from(doc.head.querySelectorAll(`link[rel="${rel}"]`)).map(node => node.getAttribute("href"));
beforeEach(() => Object.assign((window as unknown as Window).happyDOM.settings, { disableCSSFileLoading: true, disableJavaScriptFileLoading: true, handleDisabledFileLoadingAsSuccess: true }));

describe("Claims Desk installation manifest and metadata", () => {
  it("supplies initial Claims metadata before client loading", () => {
    const doc = parse(template);
    expect(hrefs(doc, "manifest")).toEqual([CLAIMS_DESK_MANIFEST]);
    expect(hrefs(doc, "icon")).toEqual(["/claims-desk/icon-32.png"]);
    expect(hrefs(doc, "apple-touch-icon")).toEqual(["/claims-desk/icon-180.png"]);
    expect(doc.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute("content")).toBe("Claims Desk");
  });
  it.each(["/rental-handoff", "/rental-handoff/returns", "/avowprint/import", "/avowprint/workspace", "/avowprint/sign/", "/%61vowprint/sign"])("removes only owned install nodes before client bootstrap at %s", pathname => {
    const doc = parse(template); const viewport = doc.querySelector('meta[name="viewport"]'); const title = doc.querySelector("title");
    const script = doc.head.querySelector("script")!.textContent!;
    runInNewContext(script, { window: { location: { hostname: "whipclaimsivr.com", pathname } }, document: doc });
    expect(hrefs(doc, "manifest")).toEqual([]); expect(doc.querySelector('[data-claims-pwa]')).toBeNull();
    expect(doc.querySelector("title")).toBe(title); expect(doc.querySelector('meta[name="viewport"]')).toBe(viewport);
  });
  it("keeps company metadata intact when the shared inline cleanup runs", () => {
    const doc = parse(brandCompanyAvowHtml(template));
    runInNewContext(doc.head.querySelector("script")!.textContent!, { window: { location: { hostname: "avowprint.drivewhip.com", pathname: "/" } }, document: doc });
    expect(doc.title).toBe("AvowPrint by Whip"); expect(hrefs(doc, "manifest")).toEqual(["/avowprint-company.webmanifest"]);
  });
  it("uses stable root launch without invitation, query or private data", () => {
    const manifest = JSON.parse(readFileSync("client/public/claims-desk.webmanifest", "utf8"));
    expect(manifest).toMatchObject({id: "/claims-desk", name: "Claims Desk by Whip", short_name: "Claims Desk", start_url: "/", scope: "/", display: "standalone", prefer_related_applications: false});
    expect(manifest.icons.map((icon: {sizes: string}) => icon.sizes)).toEqual(["192x192", "512x512"]);
    expect(JSON.stringify(manifest)).not.toMatch(/https?:|token|recipient|claimId|cache|push/);
  });
  it.each([32,180,192,512])("has an actual square PNG icon of size %s", async size => {
    const metadata = await sharp(readFileSync(`client/public/claims-desk/icon-${size}.png`)).metadata();
    expect(metadata).toMatchObject({format: "png", width: size, height: size});
  });
  it("keeps the supplied horizontal logo transparent and bounded", async () => {
    const bytes = readFileSync("client/public/claims-desk/logo.png");
    expect(bytes.length).toBeLessThan(110_000);
    expect(await sharp(bytes).metadata()).toMatchObject({format: "png", width: 1062, height: 335, hasAlpha: true});
    const {data, info} = await sharp(bytes).raw().toBuffer({resolveWithObject: true});
    expect(info.channels).toBe(4); expect(data[3]).toBe(0);
  });
  it.each(["/", "/intake", "/doc-generator", "/avowprint", "/avowprint/synthetic-native-file", "/training", "/my-dashboard"])("admits native Claims presentation at %s", path => expect(isClaimsDeskInstallSurface(false, path)).toBe(true));
  it.each(["/rental-handoff", "/rental-handoff/returns", "/avowprint/workspace", "/avowprint/workspace/synthetic-file", "/avowprint/join", "/avowprint/sign", "/avowprint/sign/", "/avowprint/import", "/api/claims/google/start", "/assets/x", "/manus-storage/x", "/%61vowprint/sign", "//evil.test", "/avowprint\\sign", "/?claimId=private"])("does not advertise Claims installation at %s", path => expect(isClaimsDeskInstallSurface(false, path)).toBe(false));
  it("excludes the separate company host even at root", () => expect(isClaimsDeskInstallSurface(true, "/")).toBe(false));
  it("replaces platform/stale install metadata once and leaves unrelated head nodes intact", () => {
    const doc = parse('<html><head><title>Claims Desk</title><link rel="manifest" href="/__manus/pwa/manifest.webmanifest"><link rel="stylesheet" href="/kept.css"><meta name="viewport" content="width=device-width"></head></html>');
    const style = doc.querySelector('link[rel="stylesheet"]'); const viewport = doc.querySelector('meta[name="viewport"]');
    syncClaimsDeskPwaHead(doc, true); syncClaimsDeskPwaHead(doc, true);
    expect(hrefs(doc, "manifest")).toEqual([CLAIMS_DESK_MANIFEST]);
    expect(hrefs(doc, "icon")).toEqual(["/claims-desk/icon-32.png"]);
    expect(doc.querySelector('link[rel="stylesheet"]')).toBe(style); expect(doc.querySelector('meta[name="viewport"]')).toBe(viewport);
  });
  it("removes only Claims-owned metadata when rental takes ownership", () => {
    const doc = parse(template); const rental = doc.createElement("link"); rental.rel = "manifest"; rental.href = "/rental-handoff.webmanifest"; doc.head.append(rental);
    syncClaimsDeskPwaHead(doc, false);
    expect(hrefs(doc, "manifest")).toEqual(["/rental-handoff.webmanifest"]); expect(doc.querySelector('[data-claims-pwa]')).toBeNull();
  });
  it("preserves initial company metadata, then restores one Claims identity on shared-host exit", () => {
    const doc = parse(brandCompanyAvowHtml(template, AVOW_WORKSPACE_MANIFEST));
    expect(hrefs(doc, "manifest")).toEqual([AVOW_WORKSPACE_MANIFEST]);
    const restore = applyCompanyAvowPwaHead(doc, AVOW_WORKSPACE_MANIFEST);
    syncClaimsDeskPwaHead(doc, false); expect(hrefs(doc, "manifest")).toEqual([AVOW_WORKSPACE_MANIFEST]);
    restore(); syncClaimsDeskPwaHead(doc, true);
    expect(doc.title).toBe("Claims Desk"); expect(hrefs(doc, "manifest")).toEqual([CLAIMS_DESK_MANIFEST]);
  });
  it("keeps the company domain initial HTML free of active Claims install metadata", () => {
    const doc = parse(brandCompanyAvowHtml(template));
    expect(doc.title).toBe("AvowPrint by Whip"); expect(doc.querySelector('[data-claims-pwa]')).toBeNull();
    expect(hrefs(doc, "manifest")).toEqual(["/avowprint-company.webmanifest"]);
  });
});

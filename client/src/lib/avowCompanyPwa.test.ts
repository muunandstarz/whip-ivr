// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import type { Window } from "happy-dom";
import { applyCompanyAvowPwaHead } from "./avowCompanyPwa";
import { brandCompanyAvowHtml } from "../../../server/_core/avowCompanyWeb";
import { AVOW_COMPANY_FAVICON } from "@shared/avowCompanyBrand";
import { AVOW_COMPANY_HEAD_BACKUP, AVOW_COMPANY_MANIFEST, AVOW_COMPANY_TOUCH_ICON, AVOW_WORKSPACE_MANIFEST } from "@shared/avowCompanyPwa";

const claimsHead = '<title>Claims Desk</title><link rel="manifest" href="/__manus/pwa/manifest.webmanifest"><link rel="icon" href="/claims-icon.png"><link rel="apple-touch-icon" href="/claims-touch.png"><meta name="theme-color" content="#123456">';
function parse(html: string) { return new DOMParser().parseFromString(html, "text/html"); }
beforeEach(() => Object.assign((window as unknown as Window).happyDOM.settings, { disableCSSFileLoading: true, disableJavaScriptFileLoading: true, handleDisabledFileLoadingAsSuccess: true }));
function expectAvow(doc: Document, manifest: string) {
  expect(doc.title).toBe("AvowPrint by Whip");
  for (const [rel, href] of [["manifest", manifest], ["icon", AVOW_COMPANY_FAVICON], ["apple-touch-icon", AVOW_COMPANY_TOUCH_ICON]]) {
    const links = doc.head.querySelectorAll(`link[rel="${rel}"]`);
    expect(links).toHaveLength(1); expect(links[0].getAttribute("href")).toBe(href);
  }
  expect(doc.head.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#ffffff");
  expect(doc.head.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute("content")).toBe("AvowPrint");
}
function expectClaims(doc: Document) {
  expect(doc.title).toBe("Claims Desk");
  expect(doc.head.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/__manus/pwa/manifest.webmanifest");
  expect(doc.head.querySelector('link[rel="icon"]')?.getAttribute("href")).toBe("/claims-icon.png");
  expect(doc.head.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")).toBe("/claims-touch.png");
  expect(doc.head.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#123456");
  expect(doc.head.querySelectorAll('link[href^="/avowprint"], meta[name="apple-mobile-web-app-title"]')).toHaveLength(0);
}
describe("scoped AvowPrint client install metadata", () => {
  it.each([AVOW_COMPANY_MANIFEST, AVOW_WORKSPACE_MANIFEST])("replaces stale metadata with one %s link and restores Claims on exit", manifest => {
    const doc = parse(`<html><head>${claimsHead}</head><body></body></html>`);
    const original = Array.from(doc.head.children);
    const cleanup = applyCompanyAvowPwaHead(doc, manifest);
    expectAvow(doc, manifest);
    cleanup(); expectClaims(doc);
    expect(Array.from(doc.head.children)).toEqual(original);
  });
  it("has company manifest/title/touch metadata in initial server HTML without React", () => {
    const doc = parse(brandCompanyAvowHtml(readFileSync("client/index.html", "utf8")));
    expectAvow(doc, AVOW_COMPANY_MANIFEST);
    expect(doc.querySelector('script[src="/src/main.tsx"]')).not.toBeNull();
  });
  it("hydrates an initial shared company response and restores Claims, including after StrictMode effect replay", () => {
    const html = brandCompanyAvowHtml(`<html><head>${claimsHead}</head><body></body></html>`, AVOW_WORKSPACE_MANIFEST);
    const doc = parse(html);
    expectAvow(doc, AVOW_WORKSPACE_MANIFEST);
    expect(doc.getElementById(AVOW_COMPANY_HEAD_BACKUP)).not.toBeNull();
    const replayCleanup = applyCompanyAvowPwaHead(doc, AVOW_WORKSPACE_MANIFEST);
    expectAvow(doc, AVOW_WORKSPACE_MANIFEST);
    expect(doc.getElementById(AVOW_COMPANY_HEAD_BACKUP)).toBeNull();
    replayCleanup(); expectClaims(doc);
    const cleanup = applyCompanyAvowPwaHead(doc, AVOW_WORKSPACE_MANIFEST);
    expectAvow(doc, AVOW_WORKSPACE_MANIFEST);
    cleanup(); expectClaims(doc);
  });
  it.each(["whipclaimsivr.com", "preview.manus.computer", "unknown.example.test"])("restores a skipped platform manifest only on canonical Claims, not aliases: %s", hostname => {
    const doc = parse(brandCompanyAvowHtml('<html><head><title>Claims Desk</title></head><body></body></html>', AVOW_WORKSPACE_MANIFEST));
    Object.defineProperty(doc, "location", { value: { hostname } });
    const cleanup = applyCompanyAvowPwaHead(doc, AVOW_WORKSPACE_MANIFEST);
    expectAvow(doc, AVOW_WORKSPACE_MANIFEST);
    cleanup();
    expect(doc.title).toBe("Claims Desk");
    const manifest = doc.head.querySelector('link[rel="manifest"]');
    if (hostname === "whipclaimsivr.com") expect(manifest?.getAttribute("href")).toBe("/__manus/pwa/manifest.webmanifest");
    else expect(manifest).toBeNull();
  });
  it("does not disturb an unrelated stylesheet or viewport meta tag", () => {
    const doc = parse(`<html><head>${claimsHead}<link rel="stylesheet" href="/style.css"><meta name="viewport" content="width=device-width"></head></html>`);
    const stylesheet = doc.querySelector('link[rel="stylesheet"]'); const viewport = doc.querySelector('meta[name="viewport"]');
    const cleanup = applyCompanyAvowPwaHead(doc, AVOW_WORKSPACE_MANIFEST);
    expect(doc.querySelector('link[rel="stylesheet"]')).toBe(stylesheet);
    expect(doc.querySelector('meta[name="viewport"]')).toBe(viewport);
    cleanup();
    expect(doc.querySelector('link[rel="stylesheet"]')).toBe(stylesheet);
    expect(doc.querySelector('meta[name="viewport"]')).toBe(viewport);
  });
});

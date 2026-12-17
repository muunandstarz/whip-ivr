// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { SoftphoneRoute, isSoftphoneModuleLoadFailure } from "./SoftphoneRoute";
let root: Root; let host: HTMLDivElement;
beforeEach(() => {
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"]) expect(process.env[key] ?? "").toBe("");
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("No network allowed"); }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const fail = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module: synthetic-retired-chunk"));
const clickRetry = async () => { await act(async () => host.querySelector("button")!.click()); };
describe("isolated phone route loading", () => {
  it("shows loading until the real module resolves", async () => {
    let resolve!: (value: { default: React.ComponentType }) => void;
    const loader = () => new Promise<{ default: React.ComponentType }>(yes => { resolve = yes; });
    await act(async () => root.render(<SoftphoneRoute loadPage={loader} />));
    expect(host.textContent).toContain("Opening phone workspace");
    await act(async () => resolve({ default: () => <div>Phone workspace loaded</div> }));
    expect(host.textContent).toContain("Phone workspace loaded");
  });
  it("retries a transient code failure without remounting a persistent phone sibling", async () => {
    const unmount = vi.fn();
    function PersistentPhone() { useEffect(() => unmount, []); return <div id="persistent-inert-phone" />; }
    const loader = vi.fn().mockImplementationOnce(fail).mockResolvedValue({ default: () => <div>Recovered phone</div> });
    await act(async () => root.render(<><SoftphoneRoute loadPage={loader} /><PersistentPhone /></>));
    const sibling = host.querySelector("#persistent-inert-phone");
    expect(host.textContent).toContain("Phone workspace could not open");
    await clickRetry(); expect(host.textContent).toContain("Recovered phone");
    expect(loader).toHaveBeenCalledTimes(2); expect(unmount).not.toHaveBeenCalled();
    expect(host.querySelector("#persistent-inert-phone")).toBe(sibling);
  });
  it("limits a retired URL to two manual retries, gives safe guidance, never reloads", async () => {
    const reload = vi.spyOn(window.location, "reload").mockImplementation(() => {});
    const loader = vi.fn(fail); await act(async () => root.render(<SoftphoneRoute loadPage={loader} />));
    await clickRetry(); await clickRetry();
    expect(loader).toHaveBeenCalledTimes(3); expect(host.querySelector("button")).toBeNull();
    expect(host.textContent).toContain("Retry limit reached");
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/softphone");
    expect(reload).not.toHaveBeenCalled();
  });
  it("does not misclassify render failure as a stale import or automatically retry it", async () => {
    function BrokenPhone() { throw new Error("Synthetic render failure"); return null; }
    await act(async () => root.render(<SoftphoneRoute loadPage={async () => ({ default: BrokenPhone })} />));
    expect(host.textContent).toContain("encountered an error"); expect(host.querySelector("button")).toBeNull();
    expect(isSoftphoneModuleLoadFailure(new Error("404 inside Aircall frame"))).toBe(false);
  });
});

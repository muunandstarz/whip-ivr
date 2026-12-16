// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScalarDraftProvider, useScalarDraftState, restoreScalarRecord, scalarRows, scalarValue, stringList, draftIdForTab, saveContextIsCurrent } from "./docgenDraftState";

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"]) vi.stubEnv(key, "");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function Fields() {
  const [form, setForm] = useScalarDraftState("form", { name: "Default", isMinor: true, amount: "" }, restoreScalarRecord);
  const [sections, setSections] = useScalarDraftState("customSections", [{ id: "a", title: "", content: "", enabled: false }], scalarRows(() => ({ id: "", title: "", content: "", enabled: false as boolean })));
  const [order, setOrder] = useScalarDraftState("sectionOrder", ["a"], stringList);
  const [handler, setHandler] = useScalarDraftState("handlerName", "Default handler", scalarValue);
  return <><output>{JSON.stringify({ form, sections, order, handler })}</output><button onClick={() => {
    setForm({ name: "", isMinor: false, amount: "0001.20" });
    setSections([{ id: "custom-2", title: "Heading", content: "Body\nnext line", enabled: false }]);
    setOrder(["signature", "custom-2", "body"]); setHandler("");
  }}>Edit</button></>;
}

describe("explicit scalar draft contracts", () => {
  it("accepts only default-declared scalar fields with matching types", () => {
    expect(restoreScalarRecord({ name: "", enabled: false, amount: "$00.10", upload: new File(["x"], "x.pdf"), review: {}, count: Infinity }, { name: "Default", enabled: true, amount: "", count: 3 })).toEqual({ name: "", enabled: false, amount: "$00.10", count: 3 });
    expect(restoreScalarRecord({ name: false, enabled: "false" }, { name: "Default", enabled: true })).toEqual({ name: "Default", enabled: true });
  });
  it("restores only typed row fields, not file objects, arbitrary nested state or URLs outside the row schema", () => {
    const codec = scalarRows(() => ({ description: "", qty: "1", rate: "" }));
    expect(codec([{ description: "Tow", qty: "02", rate: "000.50", file: { bytes: "PRIVATE" }, objectURL: "blob:private" }, null], [])).toEqual([{ description: "Tow", qty: "02", rate: "000.50" }]);
  });
  it("roundtrips intentional blanks, booleans, exact money strings, section contents and order through a keyed React remount", async () => {
    let captured: Record<string, unknown> = {};
    await act(async () => root.render(<ScalarDraftProvider initialDraft={{ transientFile: "private" }} onDraftChange={value => { captured = value; }}><Fields /></ScalarDraftProvider>));
    await act(async () => host.querySelector("button")!.click());
    const saved = JSON.parse(JSON.stringify(captured));
    expect(saved).toEqual({ scalarDraftVersion: 1, form: { name: "", isMinor: false, amount: "0001.20" }, customSections: [{ id: "custom-2", title: "Heading", content: "Body\nnext line", enabled: false }], sectionOrder: ["signature", "custom-2", "body"], handlerName: "" });
    await act(async () => root.render(<ScalarDraftProvider key="loaded" initialDraft={saved} onDraftChange={value => { captured = value; }}><Fields /></ScalarDraftProvider>));
    expect(JSON.parse(host.querySelector("output")!.textContent!)).toEqual({ form: saved.form, sections: saved.customSections, order: saved.sectionOrder, handler: "" });
    expect(captured).toEqual(saved);
  });
  it("restores known older flat scalar form fields without admitting extra keys", async () => {
    let captured: Record<string, unknown> = {};
    await act(async () => root.render(<ScalarDraftProvider initialDraft={{ name: "Older draft", amount: "005.00", source: "blob:private" }} onDraftChange={value => { captured = value; }}><Fields /></ScalarDraftProvider>));
    expect(captured.form).toEqual({ name: "Older draft", amount: "005.00", isMinor: true });
    expect(captured).not.toHaveProperty("source");
  });
  it("binds generic IDs only to their owning tab and keeps finalized references separate", () => {
    expect(draftIdForTab({ tabKey: "denial", id: 44 }, "claimant-contact")).toBeUndefined();
    expect(draftIdForTab({ tabKey: "estimate-header-swap", id: 55 }, "estimate-header-swap")).toBe(55);
    expect(draftIdForTab(undefined, "estimate-header-swap")).toBeUndefined();
  });
  it.each([
    { context: 1, tab: "denial", mounted: true },
    { context: 0, tab: "ror", mounted: true },
    { context: 0, tab: "denial", mounted: false },
  ])("fences obsolete contexts/tabs/unmount: %j", current => {
    expect(saveContextIsCurrent({ context: 0, tab: "denial" }, current)).toBe(false);
    expect(saveContextIsCurrent({ context: 0, tab: "denial" }, { context: 0, tab: "denial", mounted: true })).toBe(true);
  });
});

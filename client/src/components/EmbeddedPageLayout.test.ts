// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import path from "node:path";
import { transformSync } from "esbuild";
import { jsxLocPlugin } from "@builder.io/vite-plugin-jsx-loc";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let container: HTMLDivElement;
let root: Root;
let errors: ReturnType<typeof vi.spyOn>;
const fragmentErrors = () => errors.mock.calls.filter(args => args.some(value => String(value).includes("React.Fragment")));
async function instrument(source: string, file: string) {
  const plugin = jsxLocPlugin();
  const result = await (plugin.transform as Function)(source, file);
  expect(result?.code).toContain("data-loc");
  return result.code as string;
}
async function instrumentedLayout() {
  const file = path.resolve("client/src/components/EmbeddedPageLayout.tsx");
  const code = await instrument(readFileSync(file, "utf8"), file);
  const js = transformSync(code, { loader: "tsx", format: "cjs", jsxFactory: "React.createElement", jsxFragment: "React.Fragment" }).code;
  const module = { exports: {} as { default?: React.ComponentType<any> } };
  const shell = ({ children }: { children: React.ReactNode }) => React.createElement("main", { "data-testid": "standalone-shell" }, children);
  new Function("require", "module", "exports", "React", js)(
    (name: string) => { if (name === "@/components/WhipLayout") return shell; throw new Error(`Unexpected runtime import ${name}`); },
    module, module.exports, React,
  );
  return module.exports.default!;
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("embedded page layout with real preview instrumentation", () => {
  it("reproduces the old alias warning as a positive control", async () => {
    const code = await instrument("const PageLayout = React.Fragment; return <PageLayout><div>Control</div></PageLayout>;", "/client/alias-control.tsx");
    const js = transformSync(code, { loader: "tsx", jsxFactory: "React.createElement", jsxFragment: "React.Fragment" }).code;
    const element = new Function("React", js)(React);
    await act(async () => root.render(element));
    expect(fragmentErrors().length).toBeGreaterThan(0);
  });
  it("consumes injected location props without adding an embedded DOM wrapper", async () => {
    const Layout = await instrumentedLayout();
    await act(async () => root.render(React.createElement(Layout, { embedded: true, "data-loc": "instrumented/page.tsx:10" },
      React.createElement("section", { "data-loc": "instrumented/page.tsx:11" }, "First"),
      React.createElement("section", null, "Second"),
    )));
    expect(fragmentErrors()).toHaveLength(0);
    expect(Array.from(container.children).map(child => child.tagName)).toEqual(["SECTION", "SECTION"]);
    expect(container.firstElementChild?.getAttribute("data-loc")).toBe("instrumented/page.tsx:11");
    expect(container.querySelector('[data-testid="standalone-shell"]')).toBeNull();
  });
  it("retains exactly one standalone Whip shell", async () => {
    const Layout = await instrumentedLayout();
    await act(async () => root.render(React.createElement(Layout, { embedded: false, "data-loc": "instrumented/page.tsx:10" }, React.createElement("section", null, "Body"))));
    expect(fragmentErrors()).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid="standalone-shell"]')).toHaveLength(1);
    expect(container.querySelector("main > section")?.textContent).toBe("Body");
  });
  it.each(["IntakeRecords", "HandlerQueue", "CallbackLog"])("%s uses the safe boundary while retaining descendant instrumentation", async name => {
    const file = path.resolve(`client/src/pages/${name}.tsx`);
    const source = readFileSync(file, "utf8");
    const code = await instrument(source, file);
    expect(source).not.toMatch(/const PageLayout\s*=\s*embedded\s*\?\s*React.Fragment/);
    expect(code).toMatch(/<EmbeddedPageLayout[^>]*data-loc=/);
    expect(code).toMatch(/<div[^>]*data-loc=/);
    if (name === "IntakeRecords") {
      expect(source).toMatch(/<tr\s+key=\{r\.key\}/);
      expect(code).toMatch(/<tr\b(?=[^>]*key=\{r\.key\})(?=[^>]*data-loc=)[^>]*>/);
      expect(code).not.toMatch(/<React.Fragment[^>]*data-loc=/);
    }
  });
});

// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  let finish!: () => void;
  const editorReady = new Promise<void>(resolve => { finish = resolve; });
  return { user: { id: 7, role: "admin", handlerProfileId: null } as any, loading: false, impersonating: false, id: undefined as string | undefined, fetched: true, listLoading: false, files: [] as any[], list: vi.fn(), mutate: vi.fn(), editorImported: vi.fn(), editorMounted: vi.fn(), editorReady, finish, navigate: vi.fn(), refetch: vi.fn() };
});
// The real entry, native admission branch, native list and library are under test.
// Only app providers/services and the separately deferred editor are isolated.
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: m.user, loading: m.loading }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ isImpersonating: m.impersonating }) }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: any) => <main>{children}</main> }));
vi.mock("wouter", () => ({ Link: ({ href, children, ...props }: any) => <a href={href} {...props}>{children}</a>, useLocation: () => [m.id ? `/avowprint/${m.id}` : "/avowprint", m.navigate], useRoute: () => [!!m.id, m.id ? { id: m.id } : null] }));
vi.mock("@/pages/AvowPrint", async () => {
  m.editorImported();
  await m.editorReady;
  return { AvowEditor: ({ id, nativeAdmin, onBack }: any) => { m.editorMounted({ id, nativeAdmin }); return <section><h2>Synthetic native editor</h2><input aria-label="Retained edit" /><button onClick={() => onBack("total_loss")}>Back to native TL</button></section>; } };
});
vi.mock("@/lib/trpc", () => {
  const mutation = { useMutation: () => ({ mutateAsync: m.mutate, isPending: false }) };
  return { trpc: { useUtils: () => ({ avowprint: { list: { invalidate: m.refetch } } }), avowprint: { list: { useQuery: (input: any, options: any) => { m.list(input, options); return { data: m.files, isFetchedAfterMount: m.fetched, isLoading: m.listLoading, error: null, refetch: m.refetch }; } }, create: mutation, deleteDraft: mutation } } };
});
import AvowStandalone from "./AvowStandalone";
const ID = "11111111-1111-4111-8111-111111111111";
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks();
  m.user = { id: 7, role: "admin", handlerProfileId: null }; m.loading = false; m.impersonating = false; m.id = undefined; m.fetched = true; m.listLoading = false; m.files = [];
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"]) vi.stubEnv(key, "");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Fixture forbids network")));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
async function render() { await act(async () => root.render(<AvowStandalone />)); }

describe("lightweight standalone native opening", () => {
  it("shows library, native logo fallback and create controls while file reads are pending, without editor code or writes", async () => {
    m.fetched = false; m.listLoading = true;
    m.files = [{ id: ID, title: "Cached file must remain fenced", status: "draft", updatedAt: 1 }];
    await render();
    expect(host.textContent).toContain("Big plans. Neat paperwork.");
    expect(host.querySelector('[data-avow-brand-fallback]')).not.toBeNull();
    expect(host.textContent).not.toContain("Cached file must remain fenced");
    expect(host.querySelector('button')?.textContent).toContain("Watch walkthrough");
    expect(Array.from(host.querySelectorAll("button")).find(button => button.textContent?.includes("New signing document"))?.disabled).toBe(false);
    expect(m.list).toHaveBeenCalledWith({ kind: "standalone", query: undefined, scope: "my_files" }, { retry: false });
    expect(m.editorImported).not.toHaveBeenCalled(); expect(m.editorMounted).not.toHaveBeenCalled(); expect(m.mutate).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
  it.each(["loading", "signed-out", "impersonating", "handler-view", "invalid-id"])("does not load editor or private list before the existing native %s fence", async mode => {
    m.id = ID;
    if (mode === "loading") m.loading = true;
    if (mode === "signed-out") m.user = null;
    if (mode === "impersonating") m.impersonating = true;
    if (mode === "handler-view") m.user.handlerProfileId = 12;
    if (mode === "invalid-id") m.id = "invalid";
    await render();
    expect(m.editorImported).not.toHaveBeenCalled(); expect(m.editorMounted).not.toHaveBeenCalled(); expect(m.mutate).not.toHaveBeenCalled();
    if (mode !== "invalid-id") expect(m.list).not.toHaveBeenCalled();
    else expect(host.textContent).toContain("Big plans. Neat paperwork.");
  });
  it("imports only when opening an admitted exact-ID editor and keeps chrome and editor identity stable", async () => {
    m.id = ID; await render();
    await vi.waitFor(() => expect(m.editorImported).toHaveBeenCalledOnce());
    expect(host.textContent).toContain("Opening saved file editor");
    expect(host.querySelector(".avow-masthead")).not.toBeNull();
    expect(m.list).not.toHaveBeenCalled(); expect(m.editorMounted).not.toHaveBeenCalled(); expect(m.mutate).not.toHaveBeenCalled();
    await act(async () => { m.finish(); await m.editorReady; });
    await vi.waitFor(async () => { await act(async () => {}); expect(host.textContent).toContain("Synthetic native editor"); });
    expect(m.editorMounted).toHaveBeenCalledWith({ id: ID, nativeAdmin: true });
    const input = host.querySelector<HTMLInputElement>('[aria-label="Retained edit"]')!; input.value = "Private local edit"; input.focus();
    await render(); expect(host.querySelector('[aria-label="Retained edit"]')).toBe(input); expect(input.value).toBe("Private local edit"); expect(document.activeElement).toBe(input);
    await act(async () => Array.from(host.querySelectorAll("button")).find(button => button.textContent === "Back to native TL")!.click());
    expect(m.navigate).toHaveBeenCalledWith("/doc-generator?tab=tl-settlement"); expect(m.mutate).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
  it("retains code-only preload alignment and no static editor/TL/PDF dependencies", () => {
    const text = readFileSync("client/src/pages/AvowStandalone.tsx", "utf8");
    const source = ts.createSourceFile("AvowStandalone.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const imports = source.statements.filter(ts.isImportDeclaration).map(node => (node.moduleSpecifier as ts.StringLiteral).text);
    for (const name of ["AvowPrint", "TLPacketForm", "AvowCccPrefill", "useAvowDocument", "AvowSigningPanel", "DocgenPdfPreview", "AvowFieldEditor"]) expect(imports.some(path => path.endsWith(`/${name}`))).toBe(false);
    expect(text).toContain('lazyAvowTool("Saved file editor", () => import("./AvowPrint")');
    expect(readFileSync("client/src/App.tsx", "utf8")).toContain('lazy(() => import("./pages/AvowStandalone"))');
    expect(readFileSync("client/src/lib/claimsDeskRoutePreload.ts", "utf8")).toContain('return import("@/pages/AvowStandalone")');
    for (const path of ["client/src/components/avowprint/AvowNativeWorkspace.tsx", "client/src/components/avowprint/AvowNativeList.tsx"]) expect(readFileSync(path, "utf8")).not.toMatch(/from ["'][^"']*(?:AvowPrint|TLPacketForm|AvowCccPrefill|DocgenPdfPreview|AvowFieldEditor)["']/);
  });
});

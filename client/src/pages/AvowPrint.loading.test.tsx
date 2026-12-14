// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyAttachments, type AvowDocument } from "@shared/avowprint";

// Deferred modules and fictional in-memory DTOs only: no backend/PDF/provider.
const m = vi.hoisted(() => {
  const gate = () => {
    let resolve!: () => void;
    const ready = new Promise<void>(done => { resolve = done; });
    return { started: vi.fn(), ready, resolve, mounted: vi.fn(), unmounted: vi.fn() };
  };
  return {
    user: { id: 1, role: "admin", handlerProfileId: null } as any,
    loading: false, impersonating: false, fetched: true, signingFetched: true,
    file: null as AvowDocument | null,
    list: vi.fn(), get: vi.fn(), requests: vi.fn(), mutate: vi.fn(), refetch: vi.fn(),
    sources: vi.fn(), signing: vi.fn(), drive: vi.fn(), tl: vi.fn(), ccc: vi.fn(),
    field: gate(), composer: gate(), preview: gate(),
  };
});
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: m.user, loading: m.loading }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ isImpersonating: m.impersonating }) }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: any) => <main>{children}</main> }));
vi.mock("wouter", () => ({ Link: ({ children, href }: any) => <a href={href}>{children}</a>, useSearch: () => "", useLocation: () => ["/avowprint", vi.fn()], useRoute: () => [false, null] }));
// Isolate the page's dependency boundary. The real AvowLibrary ->
// deferred AvowTeamSigningView -> DocgenPdfPreview edge is checked below.
vi.mock("@/components/avowprint/AvowLibrary", () => ({ AvowLibrary: ({ kind, files }: any) => <h1>{kind} files {files?.length ?? "loading"}</h1> }));
vi.mock("@/components/avowprint/AvowSigningPanel", () => {
  m.signing();
  return {
    AvowRecipients: ({ draft, onChange }: any) => <input aria-label="Deferred recipient" value={draft.recipients[0].name} onChange={event => onChange({ ...draft, recipients: [{ ...draft.recipients[0], name: event.target.value }] })} />,
    AvowRequestHistory: () => <p>Deferred signing history</p>, VersionHistory: () => <p>Frozen history</p>,
  };
});
vi.mock("@/components/avowprint/AvowPacketSources", () => ({ AvowPacketSources: ({ children, sourceActions, footer }: any) => { m.sources(); return <section>{sourceActions}{children}{footer}</section>; } }));
vi.mock("@/components/avowprint/CompanyAvowDriveImport", () => { m.drive(); return { CompanyAvowDriveImport: () => <p>Drive import</p> }; });
vi.mock("@/components/avowprint/TLPacketForm", () => ({ default: () => { m.tl(); return <p>TL form</p>; } }));
vi.mock("@/components/avowprint/AvowCccPrefill", () => ({ default: () => { m.ccc(); return <p>CCC</p>; } }));
vi.mock("@/components/avowprint/AvowFieldEditor", async () => {
  m.field.started(); await m.field.ready;
  return { default: () => { React.useEffect(() => { m.field.mounted(); return () => { m.field.unmounted(); }; }, []); return <p>Deferred field editor</p>; } };
});
vi.mock("@/components/avowprint/AvowCompositionEditor", async () => {
  m.composer.started(); await m.composer.ready;
  return { AvowCompositionEditor: ({ body, onChange }: any) => <textarea aria-label="Deferred wording" value={body} onChange={event => onChange(event.target.value)} /> };
});
vi.mock("@/components/DocgenPdfPreview", async () => {
  m.preview.started(); await m.preview.ready;
  return { default: () => <p>Deferred PDF preview</p> };
});
vi.mock("@/lib/trpc", () => {
  const query = (data: any, fetched = true) => ({ data, isSuccess: true, isFetchedAfterMount: fetched, isLoading: false, isFetching: false, error: null, refetch: m.refetch });
  const mutation = { useMutation: () => ({ mutateAsync: m.mutate, isPending: false }) };
  return { trpc: {
    useUtils: () => ({ avowprint: { list: { invalidate: m.refetch } }, avowprintSigning: { requests: { invalidate: m.refetch } } }),
    avowprint: {
      list: { useQuery: (input: any, options: any) => { m.list(input, options); return query([]); } },
      get: { useQuery: (input: any, options: any) => { m.get(input, options); return query(m.file, m.fetched); } },
      create: mutation, deleteDraft: mutation, save: mutation, generate: mutation,
    },
    avowprintSigning: {
      readiness: { useQuery: () => query({ enabled: true, sealReady: true, senderReady: true, reasons: [] }) },
      requests: { useQuery: (input: any, options: any) => { m.requests(input, options); return query([], m.signingFetched); } },
      initializeSeal: mutation, send: mutation,
    },
  } };
});
import { AvowWorkspace } from "./AvowPrint";
const ID = "11111111-1111-4111-8111-111111111111";
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, "");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected fixture network")));
  m.user = { id: 1, role: "admin", handlerProfileId: null }; m.loading = false; m.impersonating = false; m.fetched = true; m.signingFetched = true;
  const version = { id: "version", number: 1, sha256: "a".repeat(64), size: 100, pages: 1, filename: "fixture.pdf", url: "/synthetic/frozen", revision: 1, createdAt: 1, build: "fixture" };
  m.file = { id: ID, avowId: "AVOW-FIXTURE", kind: "standalone", title: "Synthetic draft", claimNumber: null, revision: 1, status: "preview_ready", draft: { tl: null, recipients: [{ id: "signer", name: "Fixture signer", email: "signer@example.test", role: "signer", order: 1, authentication: "email" }], fields: [], routing: "sequential", attachments: { ...emptyAttachments(), document: ["original"] } }, assets: [], versions: [version], currentVersion: version, events: [], createdAt: 1, updatedAt: 1 };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
async function render(id?: string, kind: "standalone" | "total_loss" = "standalone") { await act(async () => root.render(<AvowWorkspace kind={kind} id={id} onOpen={() => {}} onBack={() => {}} />)); }
async function click(label: string) {
  const button = Array.from(host.querySelectorAll("button")).find(node => node.getAttribute("aria-label") === label || node.textContent?.trim() === label);
  expect(button).toBeDefined(); await act(async () => button!.click());
}
async function change(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => { Object.getOwnPropertyDescriptor(input.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function settled(text: string) { await vi.waitFor(async () => { await act(async () => {}); expect(host.textContent).toContain(text); }); }

describe("AvowPrint page-local deferred tooling", () => {
  it("requests no editor-only tools for native/Total Loss libraries or blocked/unverified accounts", async () => {
    await render(); expect(host.textContent).toContain("standalone files");
    await render(undefined, "total_loss"); expect(host.textContent).toContain("total_loss files");
    m.loading = true; await render(ID); expect(host.textContent).toContain("Loading your account");
    m.loading = false; m.user = null; await render(ID); expect(host.textContent).toContain("Sign in");
    m.user = { id: 1, role: "admin", handlerProfileId: 9 }; await render(ID); expect(host.textContent).toContain("Exit Handler View");
    for (const started of [m.sources, m.signing, m.drive, m.tl, m.ccc, m.field.started, m.composer.started, m.preview.started]) expect(started).not.toHaveBeenCalled();
    expect(m.get).not.toHaveBeenCalled(); expect(m.requests).not.toHaveBeenCalled(); expect(m.mutate).not.toHaveBeenCalled();
    expect(m.list).toHaveBeenCalledWith({ kind: "total_loss", query: undefined, scope: "my_files" }, { retry: false });
  });

  it("retains fresh document/signing gates before any editor source, field or PDF tool loads", async () => {
    m.fetched = false; await render(ID); expect(host.textContent).toContain("Opening your saved file");
    for (const started of [m.sources, m.signing, m.drive, m.tl, m.ccc, m.field.started, m.composer.started, m.preview.started]) expect(started).not.toHaveBeenCalled();
    m.fetched = true; m.signingFetched = false; await render(ID);
    await settled("Deferred signing history"); expect(host.textContent).toContain("Checking signing requests before opening this file");
    expect(m.sources).not.toHaveBeenCalled(); expect(m.field.started).not.toHaveBeenCalled(); expect(m.preview.started).not.toHaveBeenCalled();
    expect(m.get).toHaveBeenCalledWith({ id: ID }, { enabled: true, retry: false, refetchOnWindowFocus: false });
    expect(m.requests).toHaveBeenCalledWith({ documentId: ID }, { retry: false, refetchInterval: 30000, refetchOnWindowFocus: true });
    expect(m.mutate).not.toHaveBeenCalled();
  });

  it("loads only selected native tools and keeps title/recipient identity, focus, edits and fail-closed review while imports settle", async () => {
    await render(ID); await settled("Write");
    expect(m.drive).not.toHaveBeenCalled(); expect(m.tl).not.toHaveBeenCalled(); expect(m.ccc).not.toHaveBeenCalled();
    expect(m.composer.started).not.toHaveBeenCalled(); expect(m.field.started).not.toHaveBeenCalled(); expect(m.preview.started).not.toHaveBeenCalled();
    const title = host.querySelector<HTMLInputElement>("label input")!;
    await change(title, "Unsaved title"); title.focus(); title.setSelectionRange(2, 6);
    await click("Write from scratch"); await settled("Opening document composer");
    expect(host.querySelector("label input")).toBe(title); expect(document.activeElement).toBe(title); expect(title.selectionStart).toBe(2);
    await act(async () => { m.composer.resolve(); await m.composer.ready; });
    await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('[aria-label="Deferred wording"]')).not.toBeNull(); });
    await change(host.querySelector<HTMLTextAreaElement>('[aria-label="Deferred wording"]')!, "Private unsaved wording");
    await click("2 · Recipients & fields"); await settled("Opening field editor");
    const recipient = host.querySelector<HTMLInputElement>('[aria-label="Deferred recipient"]')!;
    await change(recipient, "Edited signer"); recipient.focus(); recipient.setSelectionRange(1, 4);
    await render(ID);
    await act(async () => { m.field.resolve(); await m.field.ready; }); await settled("Deferred field editor");
    expect(host.querySelector('[aria-label="Deferred recipient"]')).toBe(recipient); expect(recipient.value).toBe("Edited signer"); expect(document.activeElement).toBe(recipient); expect(recipient.selectionStart).toBe(1);
    expect(host.querySelector("label input")).toBe(title); expect(title.value).toBe("Unsaved title"); expect(m.field.mounted).toHaveBeenCalledOnce(); expect(m.field.unmounted).not.toHaveBeenCalled();
    await click("3 · Review & send"); await settled("Opening pdf preview");
    const review = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(review.disabled).toBe(true); expect(review.checked).toBe(false);
    expect(host.querySelector('[aria-label="Deferred recipient"]')).toBe(recipient);
    await act(async () => { m.preview.resolve(); await m.preview.ready; }); await settled("Deferred PDF preview");
    expect(review.disabled).toBe(true); expect(host.querySelector('button[aria-label="Send with AvowPrint"]')?.hasAttribute("disabled")).toBe(true);
    await click("1 · Add document"); expect(host.querySelector<HTMLTextAreaElement>('[aria-label="Deferred wording"]')!.value).toBe("Private unsaved wording");
    expect(m.field.started).toHaveBeenCalledOnce(); expect(m.composer.started).toHaveBeenCalledOnce(); expect(m.preview.started).toHaveBeenCalledOnce();
    expect(m.mutate).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
});

describe("persistent AvowPrint import boundary", () => {
  it("keeps the seven PDF/field/composer/Drive/signing tools behind module-scope lazy boundaries without moving or changing public exports", () => {
    const text = readFileSync("client/src/pages/AvowPrint.tsx", "utf8");
    const source = ts.createSourceFile("AvowPrint.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const imports = source.statements.filter(ts.isImportDeclaration).map(node => (node.moduleSpecifier as ts.StringLiteral).text);
    for (const name of ["DocgenPdfPreview", "AvowFieldEditor", "AvowSigningPanel", "AvowCompositionEditor", "CompanyAvowDriveImport"]) expect(imports.some(path => path.endsWith(`/${name}`))).toBe(false);
    const lazyDeclarations = source.statements.filter(ts.isVariableStatement).flatMap(node => node.declarationList.declarations).filter(node => node.initializer && ts.isCallExpression(node.initializer) && node.initializer.expression.getText(source) === "lazyAvowTool");
    expect(lazyDeclarations.map(node => node.name.getText(source))).toEqual(["DocgenPdfPreview", "AvowFieldEditor", "AvowRecipients", "AvowRequestHistory", "VersionHistory", "AvowCompositionEditor", "CompanyAvowDriveImport"]);
    for (const name of ["AvowEditor", "AvowWorkspace", "TotalLossWorkspace"]) expect(text).toContain(`export function ${name}(`);
    expect(text).toContain("export default function AvowPrint()");
    expect(text).not.toContain("location.reload");
    expect(text).toContain("refetchInterval: 30000, refetchOnWindowFocus: true");
    expect(imports).toContain("@/components/avowprint/useAvowDocument");
  });
  it("does not load the team-status PDF dependency until a team file is opened", () => {
    const text = readFileSync("client/src/components/avowprint/AvowLibrary.tsx", "utf8");
    const source = ts.createSourceFile("AvowLibrary.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const imports = source.statements.filter(ts.isImportDeclaration).map(node => (node.moduleSpecifier as ts.StringLiteral).text);
    expect(imports.some(path => path.endsWith("/AvowTeamSigningView"))).toBe(false);
    const declarations = source.statements.filter(ts.isVariableStatement).flatMap(node => node.declarationList.declarations);
    const team = declarations.find(node => node.name.getText(source) === "AvowTeamSigningView");
    expect(team?.initializer && ts.isCallExpression(team.initializer) && team.initializer.expression.getText(source)).toBe("lazyAvowTool");
    expect(team?.getText(source)).toContain('import("./AvowTeamSigningView")');
    expect(text).toContain("<AvowTeamSigningView");
  });
});

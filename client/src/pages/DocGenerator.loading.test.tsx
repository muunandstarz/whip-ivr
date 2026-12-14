// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { observable } from "@trpc/server/observable";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const gate = () => {
    let resolve!: () => void;
    const ready = new Promise<void>(done => { resolve = done; });
    return { started: vi.fn(), mounted: vi.fn(), unmounted: vi.fn(), props: vi.fn(), ready, resolve };
  };
  return { search: "", navigate: vi.fn(), pdf: gate(), receipt: gate(), closure: gate(), notice: gate(), repair: gate(), tl: gate(), dv: gate(), pip: gate(), medical: gate(), acord: gate() };
});
vi.mock("wouter", () => ({ useSearch: () => m.search, useLocation: () => ["/document-generator", m.navigate] }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: any) => <main data-testid="whip-shell">{children}</main> }));
vi.mock("@/components/DocumentWorkspaceNavigation", () => ({ default: () => <span>Existing workspace navigation</span> }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: 7, name: "Synthetic handler" }, loading: false }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ impersonating: null, isImpersonating: false }) }));
vi.mock("@/hooks/useKlutchSignoff", () => ({ useKlutchSignoff: () => ({}) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/DocgenPdfPreview", async () => { m.pdf.started(); await m.pdf.ready; return { default: () => <div>Deferred PDF preview</div> }; });
vi.mock("@/components/TotalReconReceiptForm", async () => { m.receipt.started(); await m.receipt.ready; return { default: () => <div>Deferred payment receipt</div> }; });
vi.mock("@/components/PendingClosureForm", async () => { m.closure.started(); await m.closure.ready; return { default: () => <div>Deferred pending closure</div> }; });
vi.mock("@/components/TlNoticeLetters", async () => {
  m.notice.started(); await m.notice.ready;
  return { default: (props: any) => {
    m.notice.props(props);
    const [value, setValue] = React.useState(props.initialDraft?.tlNoticeDraft?.claimantName || "");
    React.useEffect(() => { m.notice.mounted(); return () => m.notice.unmounted(); }, []);
    return <input aria-label="Synthetic notice claimant" value={value} onChange={event => {
      setValue(event.target.value); props.onDraftChange({ tlNoticeDraft: { claimantName: event.target.value } });
    }} />;
  } };
});
vi.mock("@/components/InsuranceDirectRepairUpload", async () => { m.repair.started(); await m.repair.ready; return { default: () => <div>Deferred repair upload</div> }; });
vi.mock("./AvowPrint", async () => { m.tl.started(); await m.tl.ready; return { TotalLossWorkspace: () => <div>Deferred native Total Loss signing</div> }; });
vi.mock("@/components/InsuranceDirectDvReview", async () => { m.dv.started(); await m.dv.ready; return { default: () => <div>Deferred DV review</div> }; });
vi.mock("@/components/PipBillReviewWorkflow", async () => {
  m.pip.started(); await m.pip.ready;
  return { default: () => {
    const [value, setValue] = React.useState("");
    React.useEffect(() => { m.pip.mounted(); return () => m.pip.unmounted(); }, []);
    return <input aria-label="Synthetic PIP bill" value={value} onChange={event => setValue(event.target.value)} />;
  } };
});
vi.mock("@/components/MedicalDemandReviewWorkflow", async () => { m.medical.started(); await m.medical.ready; return { default: () => <div>Deferred medical demand</div> }; });
vi.mock("@/components/AcordCertificateBuilder", async () => { m.acord.started(); await m.acord.ready; return { default: () => <div>Deferred ACORD certificate</div> }; });

import DocGenerator from "./DocGenerator";
import { trpc } from "@/lib/trpc";

type Pending = { path: string; next: (value: unknown) => void; fail: () => void };
let host: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;
let client: ReturnType<typeof trpc.createClient>;
let requests: string[];
let held: Set<string>;
let pending: Pending[];
let fixtures: Record<string, unknown>;
const gates = [m.pdf, m.receipt, m.closure, m.notice, m.repair, m.tl, m.dv, m.pip, m.medical, m.acord];
const optional = ["docgen.getRecentDocs", "docgen.getDrafts", "docgen.listUsers"];

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"]) vi.stubEnv(key, "");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External network is forbidden in DocGenerator fixtures"); }));
  m.search = ""; requests = []; held = new Set(); pending = [];
  fixtures = {
    "docgen.getFavorites": [{ tabKey: "blank-letterhead" }],
    "docgen.getSharedTemplates": [{ id: 1, tabKey: "tl-notice-letters", tabLabel: "TL Notice Letters", templateName: "Synthetic shared notice", formData: {}, isRead: false, createdAt: new Date() }],
    "docgen.getRecentDocs": [], "docgen.getDrafts": [], "docgen.listUsers": [], "handlers.list": [],
  };
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client = trpc.createClient({ links: [() => ({ op }) => observable(observer => {
    requests.push(op.path);
    const entry: Pending = {
      path: op.path,
      next: data => { observer.next({ result: { data } } as any); observer.complete(); },
      fail: () => observer.error(new Error("Synthetic private read failure") as any),
    };
    if (held.has(op.path)) pending.push(entry);
    else entry.next(fixtures[op.path] ?? (op.type === "mutation" ? { id: 101 } : []));
    return () => { pending = pending.filter(item => item !== entry); };
  })] });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); queryClient.clear();
  vi.unstubAllGlobals(); vi.unstubAllEnvs();
});
async function render(initialTab?: React.ComponentProps<typeof DocGenerator>["initialTab"]) {
  await act(async () => root.render(<trpc.Provider client={client} queryClient={queryClient}><QueryClientProvider client={queryClient}><DocGenerator initialTab={initialTab} /></QueryClientProvider></trpc.Provider>));
}
async function until(check: () => void) {
  await vi.waitFor(async () => { await act(async () => { await new Promise(done => setTimeout(done, 1)); }); check(); });
}
async function click(text: string) {
  const button = Array.from(host.querySelectorAll("button")).find(node => node.textContent?.trim() === text);
  expect(button, `Missing button ${text}`).toBeDefined();
  await act(async () => button!.click());
}
async function choose(tab: string) {
  const select = host.querySelector<HTMLSelectElement>("#docgen-mobile-form")!;
  await act(async () => { select.value = tab; select.dispatchEvent(new Event("change", { bubbles: true })); });
}
async function type(label: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  expect(input).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return input;
}
async function finish(path: string, value: unknown, error = false) {
  const entry = pending.find(item => item.path === path);
  expect(entry, `No pending ${path}`).toBeDefined();
  await act(async () => error ? entry!.fail() : entry!.next(value));
}
async function moduleReady(gate: typeof m.tl, check: () => void) {
  await act(async () => { gate.resolve(); await gate.ready; }); await until(check);
}
function shell() {
  expect(host.querySelector('[data-testid="whip-shell"]')).not.toBeNull();
  expect(host.querySelector('[aria-label="Document Generator navigation"]')).not.toBeNull();
  expect(host.querySelector("#docgen-mobile-form")).not.toBeNull();
  expect(host.textContent).toContain("Existing workspace navigation");
}
function count(path: string) { return requests.filter(item => item === path).length; }

describe("Document Generator actual loading and query behavior", () => {
  it("opens Blank Letterhead and truthful favorite/unread navigation without requesting any specialist or optional list", async () => {
    await render(); shell();
    await until(() => expect(host.querySelector('button[title="Remove from favorites"]')).not.toBeNull());
    expect(host.textContent).toContain("Blank Letterhead");
    const shared = Array.from(host.querySelectorAll("button")).find(node => node.querySelector("span")?.textContent === "Shared with Me")!;
    expect(shared.querySelector(".docgen-nav-count")?.textContent).toBe("1");
    expect(count("docgen.getFavorites")).toBe(1); expect(count("docgen.getSharedTemplates")).toBe(1);
    for (const path of optional) expect(count(path)).toBe(0);
    for (const gate of gates) expect(gate.started).not.toHaveBeenCalled();
    await click("Save Draft");
    await until(() => expect(count("docgen.saveDraft")).toBe(1));
    expect(count("docgen.getDrafts")).toBe(0);
  });

  it("loads Recent and Drafts only on entry, re-fetches on re-entry and never presents pending/error reads as empty", async () => {
    for (const path of optional.slice(0, 2)) held.add(path);
    await render();
    await click("Recent");
    expect(count(optional[0])).toBe(1); expect(count(optional[1])).toBe(0);
    expect(host.textContent).toContain("Loading recent documents…"); expect(host.textContent).not.toContain("No recent documents yet.");
    await finish(optional[0], [{ id: 10, documentName: "Synthetic recent", tabKey: "blank-letterhead", tabLabel: "Blank Letterhead", status: "draft", createdAt: new Date() }]);
    await until(() => expect(host.textContent).toContain("Synthetic recent"));
    await click("Recent"); await click("Recent");
    expect(count(optional[0])).toBe(2); expect(host.textContent).not.toContain("Synthetic recent");
    await finish(optional[0], null, true);
    await until(() => expect(host.textContent).toContain("Recent documents unavailable."));
    expect(host.textContent).not.toContain("No recent documents yet.");
    await click("My Documents"); expect(count(optional[1])).toBe(1);
    expect(host.textContent).toContain("Loading saved drafts…"); expect(host.textContent).not.toContain("No saved drafts yet.");
    await finish(optional[1], []); await until(() => expect(host.textContent).toContain("No saved drafts yet."));
    await click("My Documents"); await click("My Documents"); expect(count(optional[1])).toBe(2);
    expect(host.textContent).toContain("Loading saved drafts…");
    expect(count("docgen.listUsers")).toBe(0);
  });

  it("defers recipient-directory entry and keeps unread failures unknown rather than zero", async () => {
    held.add("docgen.listUsers"); held.add("docgen.getSharedTemplates");
    queryClient.setQueryData([["docgen", "getSharedTemplates"], { type: "query" }], fixtures["docgen.getSharedTemplates"]);
    await render();
    expect(host.querySelector('[aria-label="Checking unread templates"]')).not.toBeNull();
    await click("Shared with Me");
    expect(host.textContent).toContain("Loading shared templates…"); expect(host.textContent).not.toContain("No templates have been shared");
    await finish("docgen.getSharedTemplates", null, true);
    await until(() => expect(host.querySelector('[aria-label="Unread templates unavailable"]')).not.toBeNull());
    expect(host.textContent).toContain("Shared templates unavailable.");
    await click("Share Template"); expect(count("docgen.listUsers")).toBe(1);
    expect(host.textContent).toContain("Loading handlers…");
    await finish("docgen.listUsers", []); await until(() => expect(host.textContent).not.toContain("Loading handlers…"));
    await click("Cancel"); await click("Share Template"); expect(count("docgen.listUsers")).toBe(2);
    expect(host.textContent).toContain("Loading handlers…");
  });

  it("refreshes Shared with Me on each entry without replacing its truthful startup unread requirement", async () => {
    await render();
    await until(() => expect(count("docgen.getSharedTemplates")).toBe(1));
    held.add("docgen.getSharedTemplates");
    await click("Shared with Me");
    expect(count("docgen.getSharedTemplates")).toBe(2);
    await until(() => expect(host.textContent).toContain("Loading shared templates…"));
    expect(host.textContent).not.toContain("Synthetic shared notice");
    await finish("docgen.getSharedTemplates", fixtures["docgen.getSharedTemplates"]);
    await until(() => expect(host.textContent).toContain("Synthetic shared notice"));
    const shared = Array.from(host.querySelectorAll("button")).find(node => node.querySelector("span")?.textContent === "Shared with Me")!;
    expect(shared.querySelector(".docgen-nav-count")?.textContent).toBe("1");
    await act(async () => shared.click()); await act(async () => shared.click());
    expect(count("docgen.getSharedTemplates")).toBe(3);
    await until(() => expect(host.textContent).toContain("Loading shared templates…"));
    for (const path of optional) expect(count(path)).toBe(0);
  });

  it("requests native Total Loss only when selected and leaves navigation usable while the import is delayed", async () => {
    await render(); await choose("tl-settlement"); shell();
    await until(() => expect(m.tl.started).toHaveBeenCalledOnce());
    expect(host.textContent).toContain("Loading TL Settlement & Release…");
    for (const gate of gates.filter(gate => gate !== m.tl)) expect(gate.started).not.toHaveBeenCalled();
    await choose("blank-letterhead"); expect(host.textContent).not.toContain("Loading TL Settlement & Release…");
    await choose("tl-settlement"); expect(m.tl.started).toHaveBeenCalledOnce();
    await moduleReady(m.tl, () => expect(host.textContent).toContain("Deferred native Total Loss signing"));
    await click("Recent"); expect(host.textContent).toContain("Deferred native Total Loss signing");
  });

  it("retains PIP input and instance when a different medical pane is loading and on ordinary query updates", async () => {
    await render("pip-bill-review"); shell();
    expect(host.textContent).toContain("Medical / PIP Bill Review");
    expect(host.textContent).toContain("PIP Bill Review");
    await moduleReady(m.pip, () => expect(host.querySelector('[aria-label="Synthetic PIP bill"]')).not.toBeNull());
    const input = await type("Synthetic PIP bill", "Unsaved bill amount 123.45");
    await click("Medical Demand Review"); shell();
    expect(host.textContent).toContain("Loading Medical Demand Review…");
    expect(host.querySelector('[aria-label="Synthetic PIP bill"]')).toBe(input);
    expect(input.value).toBe("Unsaved bill amount 123.45"); expect(m.pip.mounted).toHaveBeenCalledOnce(); expect(m.pip.unmounted).not.toHaveBeenCalled();
    await click("PIP Bill Review"); await click("Recent");
    expect(input.value).toBe("Unsaved bill amount 123.45");
    await moduleReady(m.medical, () => expect(host.textContent).toContain("Deferred medical demand"));
    expect(host.querySelector('[aria-label="Synthetic PIP bill"]')).toBe(input); expect(m.pip.mounted).toHaveBeenCalledOnce();
    expect(m.medical.started).toHaveBeenCalledOnce();
  });

  it("keeps a loaded notice form mounted through library reads, forwards scalar draft data and the original logo, and clears only explicitly", async () => {
    await render("tl-notice-letters"); shell();
    expect(host.textContent).toContain("Loading TL Notice Letters…");
    await moduleReady(m.notice, () => expect(host.querySelector('[aria-label="Synthetic notice claimant"]')).not.toBeNull());
    const input = await type("Synthetic notice claimant", "Synthetic claimant");
    await click("My Documents"); await until(() => expect(host.textContent).toContain("No saved drafts yet."));
    await render("tl-notice-letters");
    expect(host.querySelector('[aria-label="Synthetic notice claimant"]')).toBe(input); expect(input.value).toBe("Synthetic claimant");
    expect(m.notice.mounted).toHaveBeenCalledOnce(); expect(m.notice.unmounted).not.toHaveBeenCalled();
    expect(m.notice.props.mock.lastCall![0]).toMatchObject({ initialDraft: { tlNoticeDraft: { claimantName: "Synthetic claimant" } }, logoBase64: expect.stringMatching(/^iVBOR/) });
    await click("Clear Form");
    expect(host.querySelector<HTMLInputElement>('[aria-label="Synthetic notice claimant"]')!.value).toBe("");
    expect(m.notice.mounted).toHaveBeenCalledTimes(2);
  });

  it("retains no private-list data across an admission-style unmount and re-entry with the same QueryClient", async () => {
    fixtures["docgen.getDrafts"] = [{ id: 7, tabKey: "blank-letterhead", tabLabel: "Previous account private draft", formData: {}, updatedAt: new Date() }];
    await render(); await click("My Documents"); await until(() => expect(host.textContent).toContain("Previous account private draft"));
    await act(async () => root.render(null));
    await act(async () => { await new Promise(done => setTimeout(done, 10)); });
    held.add("docgen.getDrafts"); held.add("docgen.getFavorites"); held.add("docgen.getSharedTemplates");
    await render(); await click("My Documents");
    expect(host.textContent).not.toContain("Previous account private draft"); expect(host.textContent).toContain("Loading saved drafts…");
    expect(host.querySelector('button[title="Checking favorites"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="Checking unread templates"]')).not.toBeNull();
    expect(count("docgen.getDrafts")).toBe(2);
    await finish("docgen.getDrafts", []); await until(() => expect(host.textContent).toContain("No saved drafts yet."));
  });
});

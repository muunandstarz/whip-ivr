// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Synthetic transport and deferred module fixtures only; no backend or network.
const m = vi.hoisted(() => {
  const gate = () => {
    let resolve!: () => void;
    const ready = new Promise<void>(done => { resolve = done; });
    return { started: vi.fn(), ready, resolve, rendered: vi.fn(), mounted: vi.fn(), unmounted: vi.fn() };
  };
  return {
    search: "",
    id: null as string | null,
    fetched: true,
    accessError: null as Error | null,
    google: true,
    authorized: true,
    admin: false,
    userId: 7,
    documentFetched: true,
    documentError: null as Error | null,
    document: null as { id: string; ownerUserId: number; canWrite: boolean } | null,
    navigate: vi.fn(),
    mutate: vi.fn(),
    editor: gate(),
    reader: gate(),
    templates: gate(),
    workflows: gate(),
    members: gate(),
  };
});
vi.mock("wouter", () => ({
  Link: ({ children, href, ...props }: any) => <a href={href} {...props}>{children}</a>,
  useLocation: () => ["/avowprint/workspace", m.navigate],
  useSearch: () => m.search,
  useRoute: () => [!!m.id, m.id ? { id: m.id } : null],
}));
vi.mock("@/const", () => ({ getLoginUrl: () => "/synthetic-login" }));
vi.mock("@/lib/trpc", () => {
  const query = (data: unknown) => ({
    data, isLoading: false, isFetching: false, isFetchedAfterMount: true,
    error: null, refetch: vi.fn(),
  });
  const mutation = { useMutation: () => ({ mutateAsync: m.mutate, isPending: false }) };
  return {
    trpc: {
      avowWorkspace: {
        me: { useQuery: () => ({
          ...query({
            googleAuthenticated: m.google, authorized: m.authorized,
            owner: m.admin, role: "member", nativeAdmin: false, claimsAccess: false,
            profile: { userId: m.userId, name: "Synthetic member", email: "member@example.test", title: "" },
          }),
          isFetchedAfterMount: m.fetched, error: m.accessError,
        }) },
        document: { useQuery: () => ({
          ...query(m.document), isFetchedAfterMount: m.documentFetched,
          error: m.documentError,
        }) },
        privacy: { useQuery: () => query({ confidential: false, revision: 0, canChange: false, available: false }) },
        setPrivacy: mutation,
        senderReadiness: { useQuery: () => query({ ready: false }) },
        dashboard: { useQuery: () => query({ stats: {}, recentDocuments: [] }) },
        folders: { useQuery: () => query([]) },
        create: mutation, logout: mutation, accept: mutation,
      },
      useUtils: () => ({ avowWorkspace: {
        files: { invalidate: vi.fn() }, me: { invalidate: vi.fn() }, invalidate: vi.fn(),
      } }),
    },
  };
});
vi.mock("@/components/avowprint/CompanyAvowHome", () => ({
  CompanyAvowHome: ({ name }: any) => <h1>Immediate Home for {name}</h1>,
}));
vi.mock("@/components/avowprint/CompanyAvowLibrary", () => ({
  COMPANY_VISIBILITY: "Synthetic company-wide viewing notice.",
  CompanyAvowLibrary: () => <h1>Documents</h1>,
}));
vi.mock("./AvowPrint", async () => {
  m.editor.started();
  await m.editor.ready;
  return { AvowEditor: (props: any) => {
    m.editor.rendered(props);
    React.useEffect(() => { m.editor.mounted(props); return () => { m.editor.unmounted(props); }; }, []);
    return <h1>Deferred sender editor</h1>;
  } };
});
vi.mock("@/components/avowprint/CompanyAvowReadOnly", async () => {
  m.reader.started();
  await m.reader.ready;
  return { CompanyAvowReadOnly: (props: any) => {
    m.reader.rendered(props);
    return <h1>Deferred read-only file</h1>;
  } };
});
vi.mock("@/components/avowprint/CompanyAvowTemplates", async () => {
  m.templates.started();
  await m.templates.ready;
  return { CompanyAvowTemplates: (props: any) => {
    m.templates.rendered(props);
    return <h1>Deferred templates</h1>;
  } };
});
vi.mock("@/components/avowprint/CompanyAvowWorkflows", async () => {
  m.workflows.started();
  await m.workflows.ready;
  return { CompanyAvowWorkflows: (props: any) => {
    m.workflows.rendered(props);
    return <h1>Deferred workflows</h1>;
  } };
});
vi.mock("@/components/avowprint/CompanyAvowMembers", async () => {
  m.members.started();
  await m.members.ready;
  return { CompanyAvowMembers: (props: any) => {
    m.members.rendered(props);
    return <h1>Deferred team settings</h1>;
  } };
});

import AvowCompanyWorkspace, { AvowWorkspaceJoin } from "./AvowWorkspace";
const ID = "10000000-0000-4000-8000-000000000001";
const gates = [m.editor, m.reader, m.templates, m.workflows, m.members];
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, "");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  m.search = ""; m.id = null; m.fetched = true; m.accessError = null;
  m.google = true; m.authorized = true; m.admin = false;
  m.userId = 7;
  m.documentFetched = true; m.documentError = null; m.document = null;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
});
async function render(node: React.ReactNode = <AvowCompanyWorkspace />) {
  await act(async () => root.render(node));
}
async function click(text: string) {
  const button = Array.from(host.querySelectorAll("button")).find(node => node.textContent === text);
  expect(button).toBeDefined();
  await act(async () => button!.click());
}
function shell() {
  expect(host.querySelector(".avow-masthead")).not.toBeNull();
  expect(host.querySelector('[aria-label="Company workspace navigation"]')).not.toBeNull();
  expect(host.querySelector('a[href="#company-workspace-main"]')).not.toBeNull();
}
async function resolveModule(gate: typeof m.editor, text: string) {
  await act(async () => {
    gate.resolve();
    await gate.ready;
  });
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(host.textContent).toContain(text);
  });
}

describe("company entry and local deferred loading", () => {
  it("does not request any deferred module on Home, sign-in, failed/unverified admission or invitation entry", async () => {
    await render(); shell();
    expect(host.textContent).toContain("Immediate Home for Synthetic member");
    m.fetched = false; m.id = ID;
    await render(); expect(host.textContent).toContain("Opening AvowPrint…");
    m.fetched = true; m.accessError = new Error("Synthetic admission failure");
    await render(); expect(host.textContent).toContain("Synthetic admission failure");
    m.accessError = null; m.google = false;
    await render(); expect(host.textContent).toContain("Continue with Google");
    m.google = true; m.authorized = false;
    await render(); expect(host.textContent).toContain("Company Google account required");
    m.id = null; m.search = "token=invalid";
    await render(<AvowWorkspaceJoin />);
    expect(host.textContent).toContain("missing or invalid");
    for (const gate of gates) expect(gate.started).not.toHaveBeenCalled();
    expect(m.mutate).not.toHaveBeenCalled();
  });

  it("does not request a file module before fresh registry ownership, or for invalid, missing and failed company reads", async () => {
    m.id = "invalid"; await render();
    expect(host.textContent).toContain("Invalid company file link");
    m.id = ID; m.documentFetched = false; m.document = { id: ID, ownerUserId: 7, canWrite: true };
    await render(); expect(host.textContent).toContain("Checking company file and sender access…");
    m.documentFetched = true; m.document = null;
    await render(); expect(host.textContent).toContain("Company file unavailable");
    m.documentError = new Error("Synthetic company read failure");
    await render(); expect(host.textContent).toContain("Synthetic company read failure");
    expect(host.textContent).toContain("Retry opening file");
    for (const gate of gates) expect(gate.started).not.toHaveBeenCalled();
  });

  it("loads only the verified sender editor and keeps shell, notice and back navigation usable while its import is pending", async () => {
    m.id = ID; m.document = { id: ID, ownerUserId: 7, canWrite: true };
    await render();
    await vi.waitFor(() => expect(m.editor.started).toHaveBeenCalledOnce());
    shell(); expect(host.textContent).toContain("Opening company editor…");
    expect(host.textContent).toContain("Synthetic company-wide viewing notice.");
    expect(m.reader.started).not.toHaveBeenCalled();
    expect(m.editor.rendered).not.toHaveBeenCalled();
    await click("Back to company files");
    expect(m.navigate).toHaveBeenCalledWith("/avowprint/workspace?area=files");
    await resolveModule(m.editor, "Deferred sender editor");
    expect(m.editor.rendered).toHaveBeenCalledWith(expect.objectContaining({
      id: ID, companyWorkspace: true, nativeAdmin: false, claimsAccess: false,
      initialDocument: m.document,
    }));
    // A workspace rerender reuses the module-scope lazy component.
    await render(); expect(m.editor.started).toHaveBeenCalledOnce();
    expect(m.mutate).not.toHaveBeenCalled();
  });

  it("loads only read-only code for another sender even when the viewer is a company administrator", async () => {
    m.id = ID; m.admin = true; m.document = { id: ID, ownerUserId: 99, canWrite: false };
    await render();
    await vi.waitFor(() => expect(m.reader.started).toHaveBeenCalledOnce());
    shell(); expect(host.textContent).toContain("Opening read-only company file…");
    expect(m.editor.rendered).not.toHaveBeenCalled();
    expect(m.editor.started).not.toHaveBeenCalled();
    await resolveModule(m.reader, "Deferred read-only file");
    expect(m.reader.rendered).toHaveBeenCalledWith(expect.objectContaining({ id: ID }));
    expect(m.mutate).not.toHaveBeenCalled();
  });

  it("does not request administrator settings for an ordinary member", async () => {
    m.search = "area=members"; await render(); shell();
    expect(host.textContent).toContain("Team settings are available to company administrators only.");
    expect(m.members.started).not.toHaveBeenCalled();
  });

  it.each([
    ["templates", m.templates, "Opening company templates…", "Deferred templates"],
    ["workflows", m.workflows, "Opening company workflows…", "Deferred workflows"],
    ["members", m.members, "Opening team settings…", "Deferred team settings"],
  ] as const)("defers %s until selected without suspending Home or navigation", async (area, gate, loading, loaded) => {
    m.search = `area=${area}`; m.admin = true;
    await render();
    await vi.waitFor(() => expect(gate.started).toHaveBeenCalledOnce());
    shell(); expect(host.textContent).toContain(loading);
    expect(gate.rendered).not.toHaveBeenCalled();
    expect(m.editor.started).not.toHaveBeenCalled();
    expect(m.reader.started).not.toHaveBeenCalled();
    await click("Home");
    expect(host.textContent).toContain("Immediate Home for Synthetic member");
    // Returning before the module resolves still uses the same pending import.
    await click(area === "members" ? "Team settings" : area === "templates" ? "Templates" : "Workflows");
    expect(host.textContent).toContain(loading);
    await resolveModule(gate, loaded);
    expect(gate.started).toHaveBeenCalledOnce();
    expect(m.mutate).not.toHaveBeenCalled();
  });
});

describe("bounded same-mount company handoff admission", () => {
  it("never hands cached or failed company/account grants to a child, even when a DTO remains present", async () => {
    m.editor.resolve(); m.reader.resolve();
    m.id = ID; m.document = { id: ID, ownerUserId: 7, canWrite: true };
    m.fetched = false;
    await render();
    expect(m.editor.rendered).not.toHaveBeenCalled();
    m.fetched = true; m.documentFetched = false;
    await render();
    expect(host.textContent).toContain("Checking company file and sender access…");
    expect(m.editor.rendered).not.toHaveBeenCalled();
    m.documentFetched = true; m.documentError = new Error("Synthetic revoked company access");
    await render();
    expect(host.textContent).toContain("Synthetic revoked company access");
    expect(m.editor.rendered).not.toHaveBeenCalled();
    m.documentError = null; m.document = { id: "20000000-0000-4000-8000-000000000002", ownerUserId: 7, canWrite: true };
    await render();
    expect(host.textContent).toContain("Company file unavailable");
    expect(m.editor.rendered).not.toHaveBeenCalled();
    expect(m.reader.rendered).not.toHaveBeenCalled();
    m.document = { id: ID, ownerUserId: 7, canWrite: true };
    m.accessError = new Error("Synthetic failed company admission");
    await render();
    expect(m.editor.rendered).not.toHaveBeenCalled();
    expect(m.reader.rendered).not.toHaveBeenCalled();
  });

  it("passes the exact authorized DTO to the owner only and remounts/rechecks on account and ID changes, not on same-mount updates", async () => {
    m.editor.resolve(); m.reader.resolve();
    m.id = ID; m.document = { id: ID, ownerUserId: 7, canWrite: true };
    await render();
    await vi.waitFor(() => expect(m.editor.mounted).toHaveBeenCalledOnce());
    expect(m.editor.rendered.mock.lastCall![0].initialDocument).toBe(m.document);
    m.document = { ...m.document };
    await render();
    expect(m.editor.mounted).toHaveBeenCalledOnce();
    expect(m.editor.unmounted).not.toHaveBeenCalled();
    // Account switch retires the prior editor before any cached file DTO is
    // allowed to initialize the replacement editor.
    m.userId = 8; m.documentFetched = false;
    await render();
    expect(m.editor.unmounted).toHaveBeenCalledOnce();
    expect(m.editor.mounted).toHaveBeenCalledOnce();
    m.document = { id: ID, ownerUserId: 8, canWrite: true };
    m.documentFetched = true;
    await render();
    expect(m.editor.mounted).toHaveBeenCalledTimes(2);
    expect(m.editor.rendered.mock.lastCall![0]).toMatchObject({ companyUserId: 8, initialDocument: m.document });
    // An ID switch has its own post-mount read and cannot reuse the prior DTO.
    const nextId = "20000000-0000-4000-8000-000000000002";
    m.id = nextId; m.documentFetched = false;
    await render();
    expect(m.editor.unmounted).toHaveBeenCalledTimes(2);
    expect(m.editor.mounted).toHaveBeenCalledTimes(2);
    m.document = { id: nextId, ownerUserId: 8, canWrite: true };
    m.documentFetched = true;
    await render();
    expect(m.editor.mounted).toHaveBeenCalledTimes(3);
    expect(m.editor.rendered.mock.lastCall![0]).toMatchObject({ id: nextId, initialDocument: m.document });
    expect(m.reader.rendered).not.toHaveBeenCalled();
  });

  it("retains the read-only leaf's own fresh native reads instead of treating another sender's DTO as editor admission", async () => {
    m.editor.resolve(); m.reader.resolve();
    m.id = ID; m.document = { id: ID, ownerUserId: 99, canWrite: true };
    await render();
    await vi.waitFor(() => expect(m.reader.rendered).toHaveBeenCalled());
    expect(m.reader.rendered.mock.lastCall![0].initialDocument).toBeUndefined();
    expect(m.editor.rendered).not.toHaveBeenCalled();
  });
});

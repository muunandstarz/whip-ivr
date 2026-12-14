// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { parse as parseCss } from "postcss";
import type { AvowSummary, AvowSummaryRequest } from "@shared/avowprint";
import type { WorkspaceFolder } from "@shared/avowWorkspaceFolders";

// All identities and transport results here are synthetic in-memory fixtures.
// No browser automation, backend, database, email, storage or network calls.
const m = vi.hoisted(() => ({
  path: "/avowprint/workspace",
  search: "",
  fileId: null as string | null,
  user: { id: 7, role: "user", email: "member@example.test" } as {
    id: number;
    role: string;
    email: string;
  } | null,
  access: {
    googleAuthenticated: true,
    authorized: true,
    role: "member",
    owner: false,
    claimsAccess: false,
    nativeAdmin: false,
    profile: {
      userId: 7,
      name: "Example member",
      email: "member@example.test",
      title: "Reviewer",
    },
    senderReady: true,
  },
  accessFetched: true,
  files: [] as (AvowSummary & {
    ownerUserId: number;
    folderId: string | null;
    folderName: string | null;
  })[],
  folders: [] as WorkspaceFolder[],
  dashboard: {
    asOf: 1,
    stats: {
      totalDocuments: 0,
      drafts: 0,
      awaitingSignatures: 0,
      completed: 0,
      attention: 0,
    },
    recentDocuments: [],
  } as import("@shared/avowWorkspaceDashboard").CompanyAvowDashboard,
  dashboardError: null as Error | null,
  dashboardFetched: true,
  dashboardFetching: false,
  dashboardQuery: vi.fn(),
  dashboardRefetch: vi.fn(),
  filesFetching: false,
  filesFetched: true,
  requests: [] as any[],
  members: [] as any[],
  preview: {
    subject: "Exact server subject",
    html: "<html><body><h1>Exact branded backend email</h1><a href='https://example.test/inert'>Inert preview link</a></body></html>",
    text: "Exact server text",
    from: "sender@example.test",
  },
  navigate: vi.fn(),
  refetch: vi.fn(),
  invite: vi.fn(),
  accept: vi.fn(),
  create: vi.fn(),
  createMutationOptions: vi.fn(),
  profile: vi.fn(),
  privacy: { confidential: false, revision: 2, canChange: true, available: false },
  privacyPreference: { confidentialByDefault: false, revision: 3, available: false },
  privacyQuery: vi.fn(),
  setPrivacy: vi.fn(),
  setPrivacyPreference: vi.fn(),
  privacyRead: vi.fn(),
  preferenceRead: vi.fn(),
  change: vi.fn(),
  revoke: vi.fn(),
  logout: vi.fn(),
  invalidate: vi.fn(),
  nativeEditor: vi.fn(),
  readOnly: vi.fn(),
  previewQuery: vi.fn(),
  workspaceMeQuery: vi.fn(),
  senderReadinessQuery: vi.fn(),
  claimsLogout: vi.fn(),
  filesQuery: vi.fn(),
  filesQueryOptions: vi.fn(),
  filesRefetch: vi.fn(),
  folderRefetch: vi.fn(),
  createFolder: vi.fn(),
  renameFolder: vi.fn(),
  removeFolder: vi.fn(),
  moveFile: vi.fn(),
  templates: vi.fn(),
}));
vi.mock("wouter", () => ({
  Link: ({ children, href, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useLocation: () => [m.path, m.navigate],
  useRoute: () => [!!m.fileId, m.fileId ? { id: m.fileId } : null],
  useSearch: () => m.search,
}));
vi.mock("@/pages/RentalHandoff", () => ({
  default: () => <div>Isolated rental login form</div>,
}));
vi.mock("@/components/RentalHandoffPwa", () => ({
  default: ({ children }: any) => <>{children}</>,
}));
vi.mock("@/const", () => ({
  getLoginUrl: () => "https://provider.example.test/sign-in",
}));
vi.mock("./AvowPrint", () => ({
  AvowEditor: (props: any) => {
    m.nativeEditor(props);
    return <div data-native-editor>Native sender editor</div>;
  },
}));
vi.mock("@/components/avowprint/CompanyAvowReadOnly", () => ({
  CompanyAvowReadOnly: (props: any) => {
    m.readOnly(props);
    return <div data-read-only>Native read-only file</div>;
  },
}));
vi.mock("@/components/avowprint/CompanyAvowTemplates", () => ({
  CompanyAvowTemplates: (props: { onOpen: (id: string) => void }) => {
    m.templates(props);
    return (
      <section aria-label="Shared company templates">
        <button
          onClick={() => props.onOpen("10000000-0000-4000-8000-000000000001")}
        >
          Open copied template document
        </button>
      </section>
    );
  },
}));
vi.mock("@/components/avowprint/CompanyAvowWorkflows", () => ({
  CompanyAvowWorkflows: (props: { onOpen: (id: string) => void }) => (
    <section aria-label="Company document workflows">
      <button
        onClick={() => props.onOpen("10000000-0000-4000-8000-000000000002")}
      >
        Open workflow document
      </button>
    </section>
  ),
}));
vi.mock("@/lib/trpc", () => {
  const query = (data: () => any, fetched = () => true, refetch = m.refetch) => ({
    useQuery: () => ({
      data: data(),
      isFetchedAfterMount: fetched(),
      isLoading: false,
      isFetching: false,
      error: null,
      refetch,
    }),
  });
  const mutation = (fn: any) => ({
    useMutation: () => ({ mutateAsync: fn, isPending: false, reset: vi.fn() }),
  });
  return {
    trpc: {
      auth: {
        me: query(() => m.user),
        access: query(
          () => ({
            claimsDesk: m.access.claimsAccess,
            workspace: m.access.authorized,
            workspaceAdmin: m.access.role === "admin",
            companyOwner: m.access.owner,
          }),
          () => m.accessFetched
        ),
        logout: mutation(m.claimsLogout),
      },
      rentalHandoff: { session: query(() => ({ actor: null })) },
      avowprintSigning: { requests: query(() => m.requests) },
      avowWorkspace: {
        dashboard: {
          useQuery: (_input: any, options: any) => {
            m.dashboardQuery(options);
            return {
              data: m.dashboard,
              isFetchedAfterMount: m.dashboardFetched,
              isLoading: false,
              isFetching: m.dashboardFetching,
              error: m.dashboardError,
              refetch: m.dashboardRefetch,
            };
          },
        },
        document: query(() => {
          const file = m.files.find(file => file.id === m.fileId);
          return (
            file && {
              ...file,
              canWrite: file.ownerUserId === m.access.profile.userId,
            }
          );
        }),
        me: query(
          () => {
            m.workspaceMeQuery();
            return m.access;
          },
          () => m.accessFetched
        ),
        senderReadiness: {
          useQuery: (_input: any, options: any) => {
            m.senderReadinessQuery(options?.enabled === true);
            return {
              data: { ready: m.access.senderReady },
              isLoading: false,
              isFetching: false,
              error: null,
            };
          },
        },
        files: {
          useQuery: (input: any, options: any) => {
            m.filesQuery(input);
            m.filesQueryOptions(options);
            return {
              data: m.files,
              isFetchedAfterMount: m.filesFetched,
              isLoading: false,
              isFetching: m.filesFetching,
              error: null,
              refetch: m.filesRefetch,
            };
          },
        },
        folders: {
          useQuery: () => ({
            data: m.folders,
            isFetchedAfterMount: true,
            isLoading: false,
            isFetching: false,
            error: null,
            refetch: m.folderRefetch,
          }),
        },
        create: {
          useMutation: (options: any) => {
            m.createMutationOptions(options);
            return mutation(m.create).useMutation();
          },
        },
        createFolder: mutation(m.createFolder),
        renameFolder: mutation(m.renameFolder),
        removeFolder: mutation(m.removeFolder),
        moveFile: mutation(m.moveFile),
        profile: mutation(m.profile),
        privacy: query(() => { m.privacyQuery(); return m.privacy; }, () => true, m.privacyRead),
        privacyPreferences: query(() => m.privacyPreference, () => true, m.preferenceRead),
        setPrivacy: mutation(m.setPrivacy),
        setPrivacyPreferences: mutation(m.setPrivacyPreference),
        members: query(() => m.members),
        invitations: query(() => []),
        preview: {
          useQuery: (input: any, options: any) => {
            m.previewQuery(input, options);
            return {
              data: m.preview,
              isFetching: false,
              refetch: async () => ({ data: m.preview, error: null }),
            };
          },
        },
        invite: mutation(m.invite),
        changeMember: mutation(m.change),
        revokeInvitation: mutation(m.revoke),
        accept: mutation(m.accept),
        logout: mutation(m.logout),
      },
      useUtils: () => ({
        auth: { me: { setData: vi.fn() } },
        avowWorkspace: {
          files: { invalidate: m.invalidate },
          dashboard: { invalidate: m.invalidate },
          document: { invalidate: m.invalidate },
          privacy: { invalidate: m.invalidate },
          folders: { invalidate: m.invalidate },
          privacyPreferences: { invalidate: m.invalidate },
          me: { invalidate: m.invalidate, setData: vi.fn() },
          invalidate: m.invalidate,
        },
        invalidate: m.invalidate,
      }),
    },
  };
});

import AvowCompanyWorkspace, { AvowWorkspaceJoin } from "./AvowWorkspace";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { CompanyAvowMembers } from "@/components/avowprint/CompanyAvowMembers";
import { CompanyApplicationAccess } from "@/components/avowprint/CompanyApplicationAccess";
import {
  companyFileMatches,
  companyFileStatus,
  nativeCopyUrl,
} from "@/components/avowprint/CompanyAvowLibrary";
const ID = "10000000-0000-4000-8000-000000000001";
const FOLDER_ID = "10000000-0000-4000-8000-000000000002";
const SECOND_FOLDER_ID = "10000000-0000-4000-8000-000000000003";
const folder = (overrides: Partial<WorkspaceFolder> = {}): WorkspaceFolder => ({
  id: FOLDER_ID,
  name: "Shared contracts",
  ownerUserId: 7,
  revision: 4,
  createdAt: 1,
  updatedAt: 1,
  documentCount: 0,
  canManage: true,
  ...overrides,
});
const file = (
  overrides: Partial<
    AvowSummary & {
      ownerUserId: number;
      folderId: string | null;
      folderName: string | null;
    }
  > = {}
): AvowSummary & {
  ownerUserId: number;
  folderId: string | null;
  folderName: string | null;
} => ({
  id: ID,
  title: "Synthetic company file",
  avowId: "AVOW-TEST",
  kind: "standalone",
  claimNumber: null,
  revision: 1,
  createdAt: 1,
  updatedAt: 1,
  status: "draft",
  ownerUserId: 7,
  folderId: null,
  folderName: null,
  ...overrides,
});
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, "");
  m.privacy = { confidential: false, revision: 2, canChange: true, available: false };
  m.privacyPreference = { confidentialByDefault: false, revision: 3, available: false };
  m.privacyRead.mockImplementation(async () => ({ data: m.privacy }));
  m.preferenceRead.mockImplementation(async () => ({ data: m.privacyPreference }));
  m.setPrivacyPreference.mockImplementation(async input => {
    m.privacyPreference = { ...m.privacyPreference, confidentialByDefault: input.confidentialByDefault, revision: input.revision + 1 };
    return m.privacyPreference;
  });
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  m.path = "/avowprint/workspace";
  m.fileId = null;
  m.search = "area=files";
  m.user = { id: 7, role: "user", email: "member@example.test" };
  m.access = {
    googleAuthenticated: true,
    authorized: true,
    role: "member",
    owner: false,
    claimsAccess: false,
    nativeAdmin: false,
    profile: {
      userId: 7,
      name: "Example member",
      email: "member@example.test",
      title: "Reviewer",
    },
    senderReady: true,
  };
  m.accessFetched = true;
  m.files = [];
  m.folders = [];
  m.dashboard = {
    asOf: 1,
    stats: {
      totalDocuments: 0,
      drafts: 0,
      awaitingSignatures: 0,
      completed: 0,
      attention: 0,
    },
    recentDocuments: [],
  };
  m.dashboardError = null;
  m.dashboardFetched = true;
  m.dashboardFetching = false;
  m.dashboardRefetch.mockImplementation(async () => ({
    data: m.dashboard,
    error: null,
  }));
  m.filesFetching = false;
  m.filesFetched = true;
  m.requests = [];
  m.members = [];
  m.accept.mockResolvedValue({ success: true });
  m.refetch.mockResolvedValue({ data: m.access });
  m.filesRefetch.mockImplementation(async () => ({
    data: m.files,
    error: null,
  }));
  m.folderRefetch.mockImplementation(async () => ({
    data: m.folders,
    error: null,
  }));
  m.create.mockResolvedValue({ id: ID });
  m.createFolder.mockResolvedValue({ id: FOLDER_ID });
  m.renameFolder.mockResolvedValue({ success: true });
  m.removeFolder.mockResolvedValue({ success: true });
  m.moveFile.mockResolvedValue({ success: true });
  m.invalidate.mockResolvedValue(undefined);
  m.invite.mockResolvedValue({ id: ID, status: "pending" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  window.history.replaceState(null, "", "/avowprint/workspace");
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  localStorage.removeItem("whip-theme");
  document.documentElement.classList.remove("dark", "high-contrast");
  vi.unstubAllEnvs();
});
async function render(node: React.ReactNode) {
  await act(async () => root.render(node));
}
describe("AvowPrint appearance in the real company shell", () => {
  it("toggles in place without losing a typed library search or invoking a mutation", async () => {
    localStorage.setItem("whip-theme", "light");
    await render(<ThemeProvider><AvowCompanyWorkspace /></ThemeProvider>);
    const search = host.querySelector<HTMLInputElement>('input[placeholder="Search title or reference"]')!;
    expect(search).not.toBeNull();
    await fill(search, "Keep my document search");
    const toggle = host.querySelector<HTMLButtonElement>('button[aria-label="Switch to dark mode"]')!;
    expect(toggle.closest(".company-masthead__actions")).not.toBeNull();
    await act(async () => toggle.click());
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(host.querySelector('input[placeholder="Search title or reference"]')).toBe(search);
    expect(search.value).toBe("Keep my document search");
    expect(localStorage.getItem("whip-theme")).toBe("dark");
    expect(m.navigate).not.toHaveBeenCalled();
    for (const mutation of [m.create, m.profile, m.logout, m.invite, m.setPrivacy, m.setPrivacyPreference]) {
      expect(mutation).not.toHaveBeenCalled();
    }
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Switch to light mode"]')!.click());
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(search.value).toBe("Keep my document search");
  });

  it("offers the toggle before sign-in without changing Google sign-in links", async () => {
    localStorage.setItem("whip-theme", "light");
    m.access = { ...m.access, googleAuthenticated: false, authorized: false };
    await render(<ThemeProvider><AvowCompanyWorkspace /></ThemeProvider>);
    const login = Array.from(host.querySelectorAll("a")).find(a => a.textContent?.includes("Continue with Google"))!;
    const href = login.getAttribute("href");
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Switch to dark mode"]')!.click());
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(login.getAttribute("href")).toBe(href);
    expect(host.textContent).toContain("Big plans.");
    expect(m.logout).not.toHaveBeenCalled();
    expect(m.create).not.toHaveBeenCalled();
  });
});
async function click(text: string) {
  const button = Array.from(host.querySelectorAll("button")).find(
    button => button.textContent === text
  );
  expect(button).toBeDefined();
  await act(async () => button!.click());
}
async function fill(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function dialogClick(text: string) {
  const button = Array.from(
    document.querySelectorAll('[role="dialog"] button')
  ).find(button => button.textContent === text);
  expect(button).toBeDefined();
  await act(async () => (button as HTMLButtonElement).click());
}
async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("company workspace access and sender controls", () => {
  it("keeps an accessible Beta pill beside the unchanged company brand link on library and document pages", async () => {
    m.files = [file()];
    for (const fileId of [null, ID]) {
      m.fileId = fileId;
      await render(<AvowCompanyWorkspace />);
      const badges = host.querySelectorAll('[role="note"]');
      expect(badges).toHaveLength(1);
      const badge = badges[0];
      expect(badge.textContent).toBe("Beta");
      expect(badge.getAttribute("aria-label")).toBe("Beta — pilot testing");
      expect(badge.getAttribute("title")).toBe("Beta — pilot testing");
      expect(badge.closest(".avow-masthead")).not.toBeNull();
      const brandLink = badge.previousElementSibling;
      expect(brandLink?.getAttribute("href")).toBe("/avowprint/workspace");
      expect(brandLink?.getAttribute("aria-label")).toBe(
        "AvowPrint company workspace"
      );
      expect(
        brandLink?.querySelector('.avow-brand img[alt="AvowPrint"]')
      ).not.toBeNull();
      expect(badge.closest("a")).toBeNull();
      expect(badge.hasAttribute("hidden")).toBe(false);
      expect(badge.hasAttribute("aria-hidden")).toBe(false);
      expect(badge.className).toContain("dark:text-blue-200");
      expect(badge.className).not.toMatch(/animate-|transition/);
    }
  });
  it("keeps the signout icon and official Whip logo together in the company header's second column", async () => {
    m.files = [file()];
    for (const fileId of [null, ID]) {
      m.fileId = fileId;
      await render(<AvowCompanyWorkspace />);
      const header = host.querySelector("header.avow-masthead--company")!;
      const brand = header.querySelector(".company-masthead__brand")!;
      const actions = header.querySelector(".company-masthead__actions")!;
      const signout = actions.querySelector<HTMLButtonElement>(
        'button[aria-label="Sign out of AvowPrint"]'
      )!;
      const whip = actions.querySelector('img[alt="Whip"]')!;
      expect(Array.from(header.children)).toEqual([brand, actions]);
      expect(Array.from(actions.children)).toEqual([signout, whip]);
      expect(actions.classList.contains("flex-wrap")).toBe(false);
      expect(signout.classList.contains("company-workspace__signout")).toBe(true);
      expect(signout.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(whip.getAttribute("src")).toBe(
        "/manus-storage/public/whip-official-email_e2c32253.png"
      );
      expect(brand.querySelector('.avow-brand img[alt="AvowPrint"]')).not.toBeNull();
      expect(brand.querySelector(".avow-brand > span")?.textContent).toBe("byWhip");
      expect(brand.querySelector('[aria-label="Beta — pilot testing"]')).not.toBeNull();
      signout.focus();
      expect(document.activeElement).toBe(signout);
    }
  });
  it("keeps denied-account signout in the same accessible company action group", async () => {
    m.access.authorized = false;
    await render(<AvowCompanyWorkspace />);
    const signout = host.querySelector<HTMLButtonElement>(
      '.company-masthead__actions button[aria-label="Sign out of AvowPrint"]'
    )!;
    expect(signout.classList.contains("company-workspace__signout")).toBe(true);
    expect(signout.nextElementSibling?.getAttribute("alt")).toBe("Whip");
    await act(async () => signout.click());
    expect(m.logout).toHaveBeenCalledOnce();
    expect(m.claimsLogout).not.toHaveBeenCalled();
  });
  it("persists scoped two-column, no-wrap action, phone-brand and accessible target styles", () => {
    // DOM emulation cannot prove geometry; these guard the layout contract for
    // real-browser checks at 320/360/390/768/1440px, not measured positions.
    const stylesheet = parseCss(readFileSync(
      "client/src/components/avowprint/CompanyAvowWorkspace.css",
      "utf8"
    ));
    const declarations = (selector: string, media = "screen") => {
      const values: Record<string, string> = {};
      stylesheet.walkRules(rule => {
        const parent = rule.parent;
        if (
          !rule.selectors.includes(selector) ||
          parent?.type !== "atrule" ||
          parent.name !== "media" ||
          parent.params !== media
        ) return;
        rule.walkDecls(declaration => {
          values[declaration.prop] = declaration.value;
        });
      });
      return values;
    };
    expect(declarations(".avow-masthead.avow-masthead--company")).toMatchObject({
      display: "grid",
      "grid-template-columns": "minmax(0, 1fr) max-content",
      "align-items": "start",
    });
    expect(declarations(".avow-masthead--company .company-masthead__brand")).toMatchObject({
      "min-width": "0",
      "flex-wrap": "wrap",
    });
    expect(declarations(".avow-masthead--company .company-masthead__actions")).toMatchObject({
      display: "flex",
      "flex-wrap": "nowrap",
      "align-self": "start",
      "justify-self": "end",
    });
    expect(declarations(".avow-masthead--company .avow-brand > img")).toMatchObject({
      "min-width": "0",
      "max-width": "100%",
      "flex-shrink": "1",
    });
    expect(declarations(".avow-masthead--company .avow-brand > img", "(max-width: 600px)")).toMatchObject({
      width: "128px",
    });
    expect(declarations(".avow-masthead--company .company-masthead__whip", "(max-width: 600px)")).toMatchObject({
      width: "48px",
      height: "24px",
    });
    expect(declarations(".company-workspace__signout")).toMatchObject({
      "min-width": "44px",
      "min-height": "44px",
    });
    expect(declarations(".company-workspace__signout:focus-visible")).toMatchObject({
      outline: "2px solid #2457dc",
      "outline-offset": "3px",
    });
    expect(declarations(".company-workspace__signout:focus-visible", "(forced-colors: active)")).toMatchObject({
      "outline-color": "Highlight",
    });
  });
  it("offers the current provider login when logged out", async () => {
    m.user = null;
    m.access.googleAuthenticated = false;
    await render(<AvowCompanyWorkspace />);
    expect(
      host.querySelector(
        'a[href="https://whipclaimsivr.com/api/avowprint/google/start"]'
      )
    ).not.toBeNull();
    expect(m.nativeEditor).not.toHaveBeenCalled();
  });
  it("preserves explicit existing-account confirmation for a first Google link", async () => {
    m.access.googleAuthenticated = false;
    m.search = "googleError=link_required";
    await render(<AvowCompanyWorkspace />);
    const confirm = host.querySelector(
      'a[href="https://provider.example.test/sign-in"]'
    );
    expect(confirm?.textContent).toBe("Confirm my existing account");
    expect(host.textContent).not.toContain("admitted automatically");
    expect(host.textContent).toContain("Continue with Google");
    expect(m.nativeEditor).not.toHaveBeenCalled();
  });
  it("denies access before mounting any file controls", async () => {
    m.access.authorized = false;
    m.fileId = ID;
    await render(<AvowCompanyWorkspace />);
    expect(host.textContent).toContain("Company Google account required");
    expect(host.textContent).toContain(
      "Sign in with your drivewhip.com or drivewhip.page Google account."
    );
    expect(host.textContent).not.toContain("admitted automatically");
    expect(m.nativeEditor).not.toHaveBeenCalled();
    expect(m.readOnly).not.toHaveBeenCalled();
  });
  it("waits for a fresh Google admission check instead of adopting cached authorization", async () => {
    m.accessFetched = false;
    m.fileId = ID;
    m.files = [file()];
    await render(<AvowCompanyWorkspace />);
    expect(host.textContent).toContain("Opening AvowPrint…");
    expect(m.nativeEditor).not.toHaveBeenCalled();
  });
  it("opens the native editor only for the verified sender", async () => {
    m.fileId = ID;
    m.files = [file()];
    await render(<AvowCompanyWorkspace />);
    expect(m.nativeEditor).toHaveBeenCalledWith(
      expect.objectContaining({
        id: ID,
        nativeAdmin: false,
        claimsAccess: false,
        companyWorkspace: true,
      })
    );
    expect(m.readOnly).not.toHaveBeenCalled();
  });
  it("does not promote a workspace administrator to global native signing admin", async () => {
    m.fileId = ID;
    m.files = [file()];
    m.access.role = "admin";
    m.access.nativeAdmin = false;
    await render(<AvowCompanyWorkspace />);
    expect(m.nativeEditor).toHaveBeenCalledWith(
      expect.objectContaining({ nativeAdmin: false })
    );
  });
  it("passes the verified native-admin claim to the native editor", async () => {
    m.fileId = ID;
    m.files = [file()];
    m.access.nativeAdmin = true;
    await render(<AvowCompanyWorkspace />);
    expect(m.nativeEditor).toHaveBeenCalledWith(
      expect.objectContaining({ nativeAdmin: true })
    );
  });
  it("opens other senders' files read-only even for administrators", async () => {
    m.fileId = ID;
    m.files = [file({ ownerUserId: 99 })];
    m.user!.role = "admin";
    m.access.owner = true;
    await render(<AvowCompanyWorkspace />);
    expect(m.readOnly).toHaveBeenCalled();
    expect(m.nativeEditor).not.toHaveBeenCalled();
  });
  it("keeps completed evidence in the sender native status/new-version flow", async () => {
    m.fileId = ID;
    m.files = [
      file({
        signing: {
          awaitingSignatures: false,
          latestRequest: {
            id: "request",
            status: "completed",
            versionNumber: 1,
            createdAt: 1,
            expiresAt: 2,
            isCurrentVersion: true,
          },
        },
      }),
    ];
    m.requests = [{ id: "request", status: "completed" }];
    await render(<AvowCompanyWorkspace />);
    expect(m.nativeEditor).toHaveBeenCalled();
    expect(m.readOnly).not.toHaveBeenCalled();
  });
  it("does not open a legacy direct-ID file absent from the company registry", async () => {
    m.fileId = ID;
    await render(<AvowCompanyWorkspace />);
    expect(host.textContent).toContain("Company file unavailable");
    expect(m.nativeEditor).not.toHaveBeenCalled();
  });
  it("signs out through the workspace mutation and never Claims logout", async () => {
    await render(<AvowCompanyWorkspace />);
    const logoutButton = host.querySelector(
      'button[aria-label="Sign out of AvowPrint"]'
    );
    expect(logoutButton).not.toBeNull();
    await act(async () =>
      logoutButton!.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    );
    expect(m.logout).toHaveBeenCalledOnce();
    expect(m.claimsLogout).not.toHaveBeenCalled();
    expect(m.invalidate).toHaveBeenCalled();
  });
  it("only requests sender readiness in the strict administrator team settings area", async () => {
    m.access.owner = true;
    await render(<AvowCompanyWorkspace />);
    expect(m.senderReadinessQuery).toHaveBeenLastCalledWith(false);
    await click("Team settings");
    expect(m.senderReadinessQuery).toHaveBeenLastCalledWith(true);
  });
  it("never shows Claims/Total Loss/Gmail links in the company library", async () => {
    await render(<AvowCompanyWorkspace />);
    expect(host.textContent).toContain("Company files");
    expect(host.textContent).toContain("My files");
    expect(
      host.querySelector('a[href="/doc-generator?tab=tl-settlement"]')
    ).toBeNull();
    expect(host.querySelector('a[href="/rental-handoff"]')).toBeNull();
    expect(host.textContent).toContain(
      "Company-visible files are shared; confidential files are visible only to their creator."
    );
    expect(host.textContent).toContain("Only the sender can edit, send or manage signing requests");
    expect(host.querySelector("h1")?.textContent).toBe("Documents");
  });
});

describe("shared company folder organization", () => {
  it("keeps all files, Unfiled, folder, ownership and search inputs separate", async () => {
    m.folders = [folder()];
    await render(<AvowCompanyWorkspace />);
    expect(m.filesQuery).toHaveBeenLastCalledWith({
      mine: false,
      query: undefined,
    });
    expect(host.textContent).toContain("They do not restrict company access");
    await click("Unfiled");
    expect(m.filesQuery).toHaveBeenLastCalledWith({
      mine: false,
      query: undefined,
      folderId: null,
    });
    await click("Shared contracts");
    await click("My files");
    await fill(
      host.querySelector('input[placeholder="Search title or reference"]')!,
      "  contract  "
    );
    expect(m.filesQuery).toHaveBeenLastCalledWith({
      mine: true,
      query: "contract",
      folderId: FOLDER_ID,
    });
    expect(
      host
        .querySelector('select[aria-label="Folder view"]')
        ?.getAttribute("class")
    ).toBeTruthy();
    await choose(
      host.querySelector('select[aria-label="Folder view"]')!,
      "all"
    );
    expect(m.filesQuery).toHaveBeenLastCalledWith({
      mine: true,
      query: "contract",
    });
    expect(host.querySelector('button[aria-pressed="true"]')?.textContent).toBe(
      "All files"
    );
  });
  it("keeps multi-character search editable on the same focused input through query loading and response refreshes", async () => {
    m.files = [file()];
    await render(<AvowCompanyWorkspace />);
    const search = () =>
      host.querySelector<HTMLInputElement>(
        'input[placeholder="Search title or reference"]'
      )!;
    const input = search();
    input.focus();
    await fill(input, "a");
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: "a" });

    // A changed query has no fresh result yet. Keep its toolbar mounted and
    // editable, but never adopt the old query's cached file controls.
    m.filesFetched = false;
    m.filesFetching = true;
    await render(<AvowCompanyWorkspace />);
    expect(host.textContent).toContain("Loading company files…");
    expect(
      host.querySelector('[aria-label="Open file: Synthetic company file"]')
    ).toBeNull();
    expect(search()).toBe(input);
    expect(input.disabled).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("a");
    expect(input.selectionStart).toBe(1);
    expect(input.selectionEnd).toBe(1);

    // Type the rest before any response finishes, not as one whole-value fill.
    for (const query of ["aa", "aaj", "aaja", "aajay"]) {
      await fill(input, query);
      expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query });
      expect(search()).toBe(input);
      expect(input.disabled).toBe(false);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe(query);
      expect(input.selectionStart).toBe(query.length);
      expect(input.selectionEnd).toBe(query.length);
    }

    m.filesFetched = true;
    m.filesFetching = false;
    m.files = [file({ title: "Aajay agreement" })];
    await render(<AvowCompanyWorkspace />);
    expect(host.textContent).toContain("Aajay agreement");
    input.setSelectionRange(1, 3);
    for (const fetching of [true, false]) {
      m.filesFetching = fetching;
      await render(<AvowCompanyWorkspace />);
      expect(search()).toBe(input);
      expect(input.disabled).toBe(false);
      expect(input.value).toBe("aajay");
      expect(document.activeElement).toBe(input);
      expect(input.selectionStart).toBe(1);
      expect(input.selectionEnd).toBe(3);
    }
    expect(m.nativeEditor).not.toHaveBeenCalled();
    expect(m.create).not.toHaveBeenCalled();
    expect(m.moveFile).not.toHaveBeenCalled();
  });
  it("accepts search edits during explicit canonical refresh without unlocking sender mutations", async () => {
    let resolveFiles!: (result: any) => void;
    let resolveFolders!: (result: any) => void;
    m.filesRefetch.mockImplementationOnce(
      () => new Promise(resolve => { resolveFiles = resolve; })
    );
    m.folderRefetch.mockImplementationOnce(
      () => new Promise(resolve => { resolveFolders = resolve; })
    );
    await render(<AvowCompanyWorkspace />);
    const input = host.querySelector<HTMLInputElement>(
      'input[placeholder="Search title or reference"]'
    )!;
    input.focus();
    await fill(input, "aa");
    await click("Refresh files");
    expect(host.textContent).toContain("Refreshing…");
    expect(input.disabled).toBe(false);
    await fill(input, "aaj");
    await fill(input, "aaja");
    await fill(input, "aajay");
    expect(m.filesQuery).toHaveBeenLastCalledWith({
      mine: false,
      query: "aajay",
    });
    await click("New document");
    await click("New folder");
    expect(m.create).not.toHaveBeenCalled();
    expect(m.createFolder).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    input.setSelectionRange(2, 2);
    for (const resolve of [resolveFiles, resolveFolders]) {
      await act(async () => resolve({ data: [], error: null }));
      expect(
        host.querySelector('input[placeholder="Search title or reference"]')
      ).toBe(input);
      expect(input.value).toBe("aajay");
      expect(document.activeElement).toBe(input);
      expect(input.selectionStart).toBe(2);
      expect(input.selectionEnd).toBe(2);
    }
    expect(m.filesRefetch).toHaveBeenCalledOnce();
    expect(m.folderRefetch).toHaveBeenCalledOnce();
    expect(m.navigate).not.toHaveBeenCalled();
  });
  it("keeps search independent of a pending sender mutation without admitting a duplicate create", async () => {
    let resolveCreate!: (result: { id: string }) => void;
    m.create.mockImplementationOnce(
      () => new Promise(resolve => { resolveCreate = resolve; })
    );
    await render(<AvowCompanyWorkspace />);
    const input = host.querySelector<HTMLInputElement>(
      'input[placeholder="Search title or reference"]'
    )!;
    input.focus();
    await fill(input, "J");
    await click("New document");
    for (const query of ["Ja", "Jas", "Jasm", "Jasmi", "Jasmin", "Jasmine"]) {
      await fill(input, query);
      expect(input.disabled).toBe(false);
      expect(input.value).toBe(query);
      expect(document.activeElement).toBe(input);
      await click("New document");
      expect(m.create).toHaveBeenCalledOnce();
    }
    expect(m.filesQuery).toHaveBeenLastCalledWith({
      mine: false,
      query: "Jasmine",
    });
    expect(m.navigate).not.toHaveBeenCalled();
    await act(async () => resolveCreate({ id: ID }));
    expect(m.create).toHaveBeenCalledOnce();
    expect(m.filesRefetch).not.toHaveBeenCalled();
    expect(m.folderRefetch).not.toHaveBeenCalled();
    expect(
      host.querySelector('input[placeholder="Search title or reference"]')
    ).toBe(input);
    expect(input.value).toBe("Jasmine");
    expect(m.navigate).toHaveBeenCalledOnce();
    expect(m.navigate).toHaveBeenCalledWith(`/avowprint/workspace/${ID}`);
  });
  it("retains the document tab and search input identity across area switches and fresh access responses", async () => {
    await render(<AvowCompanyWorkspace />);
    const input = host.querySelector<HTMLInputElement>(
      'input[placeholder="Search title or reference"]'
    )!;
    await fill(input, "aajay");
    await click("Pending");
    for (const area of ["Home", "Templates", "Workflows", "Profile"]) {
      await click(area);
      expect(
        host.querySelector('input[placeholder="Search title or reference"]')
      ).toBe(input);
      expect(input.closest("[hidden]")).not.toBeNull();
      m.access = { ...m.access, profile: { ...m.access.profile } };
      await render(<AvowCompanyWorkspace />);
      await click("Documents");
      expect(
        host.querySelector('input[placeholder="Search title or reference"]')
      ).toBe(input);
      expect(input.closest("[hidden]")).toBeNull();
      expect(input.value).toBe("aajay");
      expect(
        host.querySelector(
          '[aria-label="File status filters"] button[aria-pressed="true"]'
        )?.textContent
      ).toBe("Pending");
      expect(m.filesQuery).toHaveBeenLastCalledWith({
        mine: false,
        query: "aajay",
      });
    }
    expect(m.create).not.toHaveBeenCalled();
    expect(m.nativeEditor).not.toHaveBeenCalled();
  });
  it("uses the verified selected shared folder and opens a confirmed draft without refreshing whole lists", async () => {
    m.folders = [folder()];
    await render(<AvowCompanyWorkspace />);
    await click("Shared contracts");
    await click("New document");
    expect(m.create).toHaveBeenCalledOnce();
    expect(m.create).toHaveBeenCalledWith({ folderId: FOLDER_ID });
    expect(m.filesRefetch).not.toHaveBeenCalled();
    expect(m.folderRefetch).not.toHaveBeenCalled();
    expect(m.invalidate).toHaveBeenCalledWith(undefined, {
      refetchType: "none",
    });
    expect(m.navigate).toHaveBeenCalledWith(`/avowprint/workspace/${ID}`);
  });
  it.each(["files", "folders"] as const)(
    "retains one confirmed Library draft after navigation failure, even if explicit recovery's %s read fails",
    async failedRead => {
      m.folders = [folder()];
      m.create.mockResolvedValue({ id: SECOND_FOLDER_ID });
      m.create.mockResolvedValueOnce({ id: ID });
      await render(<AvowCompanyWorkspace />);
      await click("Shared contracts");
      await click("My files");
      await fill(
        host.querySelector('input[placeholder="Search title or reference"]')!,
        "  retained contract  "
      );
      const createButton = Array.from(
        host.querySelectorAll<HTMLButtonElement>("button")
      ).find(button => button.textContent === "New document")!;
      m.navigate.mockImplementationOnce(() => { throw new Error("Synthetic navigation failure"); });
      await act(async () => {
        createButton.click();
        createButton.click();
      });
      expect(m.createMutationOptions).toHaveBeenCalledWith({ retry: false });
      expect(m.create).toHaveBeenCalledOnce();
      expect(m.create).toHaveBeenCalledWith({ folderId: FOLDER_ID });
      expect(m.navigate).toHaveBeenCalledWith(`/avowprint/workspace/${ID}`);
      m.navigate.mockClear();
      expect(m.filesRefetch).not.toHaveBeenCalled();
      expect(m.folderRefetch).not.toHaveBeenCalled();
      expect(host.textContent).toContain("Your draft was created, but could not be opened");
      expect(createButton.disabled).toBe(true);
      await act(async () => { createButton.click(); createButton.click(); });
      expect(m.create).toHaveBeenCalledOnce();
      const failedRefetch = failedRead === "files" ? m.filesRefetch : m.folderRefetch;
      failedRefetch.mockResolvedValueOnce({ error: new Error(`Synthetic ${failedRead} read failure`) });
      await click("Refresh files");
      expect(m.navigate).not.toHaveBeenCalled();
      expect(host.textContent).toContain(`Synthetic ${failedRead} read failure`);
      expect(host.textContent).not.toContain("Document created.");
      expect(createButton.disabled).toBe(true);
      await act(async () => {
        createButton.click();
        createButton.click();
      });
      expect(m.create).toHaveBeenCalledOnce();
      // The Library stays mounted across area navigation, including its recovery ID.
      await click("Home");
      await click("Documents");
      expect(
        host.querySelector<HTMLInputElement>(
          'input[placeholder="Search title or reference"]'
        )?.value
      ).toBe("  retained contract  ");
      expect(m.filesQuery).toHaveBeenLastCalledWith({
        mine: true,
        query: "retained contract",
        folderId: FOLDER_ID,
      });
      m.navigate.mockClear();
      let resolveFiles!: (result: any) => void;
      let resolveFolders!: (result: any) => void;
      m.filesRefetch.mockImplementationOnce(
        () => new Promise(resolve => { resolveFiles = resolve; })
      );
      m.folderRefetch.mockImplementationOnce(
        () => new Promise(resolve => { resolveFolders = resolve; })
      );
      await click("Refresh files");
      expect(m.create).toHaveBeenCalledOnce();
      expect(m.navigate).not.toHaveBeenCalled();
      await act(async () => resolveFiles({ data: m.files, error: null }));
      expect(m.navigate).not.toHaveBeenCalled();
      await act(async () => resolveFolders({ data: m.folders, error: null }));
      expect(m.filesRefetch).toHaveBeenCalledTimes(2);
      expect(m.folderRefetch).toHaveBeenCalledTimes(2);
      expect(m.invalidate).toHaveBeenCalledWith(undefined, {
        refetchType: "none",
      });
      expect(m.navigate).toHaveBeenCalledOnce();
      expect(m.navigate).toHaveBeenCalledWith(`/avowprint/workspace/${ID}`);
      // Do not release the retained ID before real route navigation unmounts Library.
      expect(createButton.disabled).toBe(true);
      await click("New document");
      expect(m.create).toHaveBeenCalledOnce();
      expect(m.navigate).toHaveBeenCalledOnce();
    }
  );
  it("keeps an unconfirmed Library create blocked until explicit refresh without creating or opening automatically", async () => {
    m.create.mockRejectedValueOnce(new Error("Synthetic lost create response"));
    await render(<AvowCompanyWorkspace />);
    await click("New document");
    expect(m.create).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("The change could not be confirmed");
    expect(m.filesRefetch).not.toHaveBeenCalled();
    expect(m.folderRefetch).not.toHaveBeenCalled();
    expect(m.navigate).not.toHaveBeenCalled();
    await click("New document");
    expect(m.create).toHaveBeenCalledOnce();
    await click("Refresh files");
    expect(m.filesRefetch).toHaveBeenCalledOnce();
    expect(m.folderRefetch).toHaveBeenCalledOnce();
    expect(m.create).toHaveBeenCalledOnce();
    expect(m.navigate).not.toHaveBeenCalled();
    const createButton = Array.from(
      host.querySelectorAll<HTMLButtonElement>("button")
    ).find(button => button.textContent === "New document")!;
    expect(createButton.disabled).toBe(false);
    await click("New document");
    expect(m.create).toHaveBeenCalledTimes(2);
    expect(m.navigate).toHaveBeenCalledOnce();
    expect(m.navigate).toHaveBeenCalledWith(`/avowprint/workspace/${ID}`);
  });
  it.each(["All files", "Unfiled"])(
    "omits folder input for a new document in %s",
    async view => {
      await render(<AvowCompanyWorkspace />);
      await click(view);
      await click("New document");
      expect(m.create).toHaveBeenCalledWith({});
    }
  );
  it("allows an ordinary Google user to create a named shared folder", async () => {
    await render(<AvowCompanyWorkspace />);
    expect(host.textContent).not.toContain("Team settings");
    await click("New folder");
    const input = document.querySelector<HTMLInputElement>(
      '[role="dialog"] input'
    )!;
    await fill(input, "  Shared operations  ");
    await dialogClick("Create folder");
    expect(m.createFolder).toHaveBeenCalledOnce();
    expect(m.createFolder).toHaveBeenCalledWith({ name: "Shared operations" });
    expect(m.filesRefetch).toHaveBeenCalledOnce();
    expect(m.folderRefetch).toHaveBeenCalledOnce();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain("Shared folder created");
  });
  it("uses canonical revisions to rename and remove an empty managed folder", async () => {
    m.folders = [folder()];
    await render(<AvowCompanyWorkspace />);
    await click("Shared contracts");
    await click("Rename folder");
    await fill(
      document.querySelector<HTMLInputElement>('[role="dialog"] input')!,
      "Updated contracts"
    );
    await dialogClick("Save folder name");
    expect(m.renameFolder).toHaveBeenCalledWith({
      id: FOLDER_ID,
      name: "Updated contracts",
      revision: 4,
    });
    await click("Remove folder");
    await dialogClick("Confirm remove folder");
    expect(m.removeFolder).toHaveBeenCalledWith({ id: FOLDER_ID, revision: 4 });
    expect(m.filesRefetch).toHaveBeenCalledTimes(2);
    expect(m.folderRefetch).toHaveBeenCalledTimes(2);
    expect(m.filesQuery).toHaveBeenLastCalledWith({
      mine: false,
      query: undefined,
    });
  });
  it("disables nonempty folder removal with guidance, and hides management without canManage", async () => {
    m.folders = [folder({ documentCount: 2 })];
    await render(<AvowCompanyWorkspace />);
    await click("Shared contracts");
    const button = Array.from(host.querySelectorAll("button")).find(
      button => button.textContent === "Remove folder"
    )!;
    expect(button.disabled).toBe(true);
    expect(host.textContent).toContain(
      "Each sender must move their files first"
    );
    expect(m.removeFolder).not.toHaveBeenCalled();
    m.folders = [folder({ documentCount: 2, canManage: false })];
    await render(<AvowCompanyWorkspace />);
    expect(host.textContent).not.toContain("Rename folder");
    expect(host.textContent).not.toContain("Remove folder");
  });
  it("only shows moving controls for the sender, even if the viewer is an administrator", async () => {
    m.access.owner = true;
    m.files = [
      file({
        ownerUserId: 99,
        folderId: FOLDER_ID,
        folderName: "Shared contracts",
      }),
    ];
    m.folders = [folder()];
    await render(<AvowCompanyWorkspace />);
    expect(host.textContent).toContain("Folder: Shared contracts");
    expect(
      host.querySelector(
        'button[aria-label="Move file: Synthetic company file"]'
      )
    ).toBeNull();
    expect(
      host.querySelector(
        'button[aria-label="Open file: Synthetic company file"]'
      )
    ).not.toBeNull();
  });
  it("moves a completed sender file with expected current folder without changing native revision or downloads", async () => {
    m.folders = [
      folder(),
      folder({ id: SECOND_FOLDER_ID, name: "Completed records" }),
    ];
    m.files = [
      file({
        folderId: FOLDER_ID,
        folderName: "Shared contracts",
        status: "completed",
        signing: {
          awaitingSignatures: false,
          latestCompleted: {
            id: "request",
            versionNumber: 1,
            completedUrl: "/api/avowprint/requests/request/completed",
            auditUrl: "/api/avowprint/requests/request/audit",
          },
        },
      }),
    ];
    await render(<AvowCompanyWorkspace />);
    await click("Move to folder");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "signed PDF and signing history stay unchanged"
    );
    await choose(
      document.querySelector('select[aria-label="Destination folder"]')!,
      SECOND_FOLDER_ID
    );
    await dialogClick("Confirm move");
    expect(m.moveFile).toHaveBeenCalledWith({
      documentId: ID,
      folderId: SECOND_FOLDER_ID,
      expectedFolderId: FOLDER_ID,
    });
    expect(m.filesRefetch).toHaveBeenCalledOnce();
    expect(m.folderRefetch).toHaveBeenCalledOnce();
    expect(m.files[0].revision).toBe(1);
    expect(
      host.querySelector('a[href="/api/avowprint/requests/request/completed"]')
    ).not.toBeNull();
    expect(
      host.querySelector('a[href="/api/avowprint/requests/request/audit"]')
    ).not.toBeNull();
  });
  it("moves a sender file back to Unfiled with a null destination", async () => {
    m.folders = [folder()];
    m.files = [file({ folderId: FOLDER_ID, folderName: "Shared contracts" })];
    await render(<AvowCompanyWorkspace />);
    await click("Move to folder");
    await choose(
      document.querySelector('select[aria-label="Destination folder"]')!,
      ""
    );
    await dialogClick("Confirm move");
    expect(m.moveFile).toHaveBeenCalledWith({
      documentId: ID,
      folderId: null,
      expectedFolderId: FOLDER_ID,
    });
  });
  it("singleflights an explicit move, then requires canonical refresh on an uncertain response without optimistic updates", async () => {
    let reject!: (error: Error) => void;
    m.moveFile.mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        })
    );
    m.folders = [folder()];
    m.files = [file()];
    await render(<AvowCompanyWorkspace />);
    await click("Move to folder");
    await choose(
      document.querySelector('select[aria-label="Destination folder"]')!,
      FOLDER_ID
    );
    const button = Array.from(
      document.querySelectorAll('[role="dialog"] button')
    ).find(
      button => button.textContent === "Confirm move"
    ) as HTMLButtonElement;
    await act(async () => {
      button.click();
      button.click();
    });
    expect(m.moveFile).toHaveBeenCalledOnce();
    expect(button.disabled).toBe(true);
    expect(host.textContent).toContain("Folder: Unfiled");
    await act(async () => reject(new Error("Synthetic lost response")));
    expect(
      document.querySelector('[role="dialog"] [role="alert"]')?.textContent
    ).toContain("could not be confirmed");
    expect(
      document.querySelector('[role="dialog"] [role="alert"]')?.textContent
    ).toContain("Refresh files and folders before trying another change");
    expect(button.disabled).toBe(true);
    expect(m.filesRefetch).not.toHaveBeenCalled();
    await dialogClick("Refresh files and folders");
    expect(m.filesRefetch).toHaveBeenCalledOnce();
    expect(m.folderRefetch).toHaveBeenCalledOnce();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(m.moveFile).toHaveBeenCalledOnce();
  });
  it("does not announce mutation success when canonical refresh fails or retry the mutation silently", async () => {
    m.folders = [folder()];
    m.filesRefetch.mockResolvedValueOnce({
      data: m.files,
      error: new Error("Synthetic refresh failure"),
    });
    await render(<AvowCompanyWorkspace />);
    await click("Shared contracts");
    await click("Rename folder");
    await fill(
      document.querySelector<HTMLInputElement>('[role="dialog"] input')!,
      "New contracts"
    );
    await dialogClick("Save folder name");
    expect(
      document.querySelector('[role="dialog"] [role="alert"]')?.textContent
    ).toContain("change was saved");
    expect(host.textContent).not.toContain("Shared folder renamed");
    expect(m.renameFolder).toHaveBeenCalledOnce();
    await dialogClick("Refresh files and folders");
    expect(m.renameFolder).toHaveBeenCalledOnce();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  it("does not render cached file controls while a new canonical result is pending", async () => {
    m.files = [file()];
    m.filesFetching = true;
    await render(<AvowCompanyWorkspace />);
    expect(host.textContent).toContain("Loading company files");
    expect(
      host.querySelector(
        'button[aria-label="Open file: Synthetic company file"]'
      )
    ).toBeNull();
    expect(
      host.querySelector(
        'button[aria-label="Move file: Synthetic company file"]'
      )
    ).toBeNull();
  });
  it("requires a fresh selected folder instead of creating into a stale deleted folder", async () => {
    m.folders = [folder()];
    await render(<AvowCompanyWorkspace />);
    await click("Shared contracts");
    m.folders = [];
    await render(<AvowCompanyWorkspace />);
    expect(host.textContent).toContain("This folder is no longer available");
    const button = Array.from(host.querySelectorAll("button")).find(
      button => button.textContent === "New document"
    )!;
    expect(button.disabled).toBe(true);
    expect(m.create).not.toHaveBeenCalled();
  });
});

describe("neutral application admission", () => {
  const mounted = vi.fn();
  function ClaimsOnly() {
    useEffect(() => {
      mounted();
    }, []);
    return <div>Claims providers</div>;
  }
  beforeEach(() => mounted.mockClear());
  it("never mounts Claims children for a workspace-only employee manually opening /", async () => {
    m.path = "/";
    await render(
      <CompanyApplicationAccess>
        <ClaimsOnly />
      </CompanyApplicationAccess>
    );
    expect(mounted).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Your AvowPrint workspace is ready");
    await click("Open company workspace");
    expect(m.navigate).toHaveBeenCalledWith("/avowprint/workspace");
  });
  it("never mounts Claims children while admission is unverified", async () => {
    m.accessFetched = false;
    await render(
      <CompanyApplicationAccess>
        <ClaimsOnly />
      </CompanyApplicationAccess>
    );
    expect(mounted).not.toHaveBeenCalled();
  });
  it("preserves Claims children only with an independent Claims grant", async () => {
    m.access.claimsAccess = true;
    await render(
      <CompanyApplicationAccess>
        <ClaimsOnly />
      </CompanyApplicationAccess>
    );
    expect(mounted).toHaveBeenCalledOnce();
  });
  it("preserves native Claims Handler View without requesting strict workspace profile access", async () => {
    m.user!.role = "admin";
    m.access.claimsAccess = true;
    await render(
      <CompanyApplicationAccess>
        <ClaimsOnly />
      </CompanyApplicationAccess>
    );
    expect(mounted).toHaveBeenCalledOnce();
    expect(m.workspaceMeQuery).not.toHaveBeenCalled();
  });
});

describe("independent rental login access", () => {
  it("lets logged-out shops reach their login form without mounting Claims children", async () => {
    m.path = "/rental-handoff";
    m.user = null;
    const mounted = vi.fn();
    function ClaimsOnly() {
      useEffect(() => {
        mounted();
      }, []);
      return <div>Claims providers</div>;
    }
    await render(
      <CompanyApplicationAccess>
        <ClaimsOnly />
      </CompanyApplicationAccess>
    );
    expect(host.textContent).toContain("Isolated rental login form");
    expect(mounted).not.toHaveBeenCalled();
  });
});

describe("explicit employee invitation acceptance", () => {
  it("never accepts on mount; only one explicit button click consumes the token", async () => {
    const token = "a".repeat(43);
    m.search = `token=${token}`;
    window.history.replaceState(null, "", `/avowprint/join?token=${token}`);
    const storage = vi.spyOn(Storage.prototype, "setItem");
    await render(<AvowWorkspaceJoin />);
    expect(m.accept).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain(token);
    await click("Accept invitation");
    expect(m.accept).toHaveBeenCalledOnce();
    expect(m.accept).toHaveBeenCalledWith({ token });
    expect(window.location.search).toBe("");
    expect(host.textContent).toContain("Invitation accepted");
    expect(storage).not.toHaveBeenCalled();
    storage.mockRestore();
  });
  it("shows the canonical Google login for a valid invitation when signed out", async () => {
    const token = "a".repeat(43);
    m.search = `token=${token}`;
    m.access.googleAuthenticated = false;
    await render(<AvowWorkspaceJoin />);
    expect(
      host.querySelector(
        `a[href="https://whipclaimsivr.com/api/avowprint/google/start?joinToken=${token}"]`
      )
    ).not.toBeNull();
    expect(m.accept).not.toHaveBeenCalled();
  });
  it("accepts a valid invitation for a Google-authenticated nonmember only on click", async () => {
    const token = "b".repeat(43);
    m.search = `token=${token}`;
    m.access.authorized = false;
    m.access.googleAuthenticated = true;
    await render(<AvowWorkspaceJoin />);
    expect(m.accept).not.toHaveBeenCalled();
    await click("Accept invitation");
    expect(m.accept).toHaveBeenCalledWith({ token });
  });
  it("does not accept invalid or missing tokens", async () => {
    m.search = "token=invalid";
    await render(<AvowWorkspaceJoin />);
    expect(host.textContent).toContain("missing or invalid");
    expect(m.accept).not.toHaveBeenCalled();
  });
});

describe("inert exact invitation previews", () => {
  it("requires preview and explicit Send; never creates a fake identity or grants admin in the invite form", async () => {
    await render(
      <CompanyAvowMembers owner={false} currentUserId={7} senderReady />
    );
    expect(m.invite).not.toHaveBeenCalled();
    expect(host.textContent).toContain(
      "Only the company owner can change administrator roles."
    );
    expect(host.textContent).not.toContain("admitted automatically");
    expect(host.textContent).toContain("Optional sharing invitation");
    expect(m.previewQuery).toHaveBeenCalledWith(expect.anything(), {
      enabled: false,
      retry: false,
    });
    const inputs = host.querySelectorAll("input");
    await fill(inputs[0], "Example employee");
    await fill(inputs[1], "employee@drivewhip.com");
    await click("Preview invitation email");
    const iframe = host.querySelector("iframe")!;
    expect(iframe).not.toBeNull();
    expect(iframe.getAttribute("sandbox")).toBe("");
    expect(iframe.getAttribute("srcdoc")).toBe(m.preview.html);
    expect(m.invite).not.toHaveBeenCalled();
    // Fresh membership/invitation reads return lists, not the session fixture.
    m.refetch.mockResolvedValue({ data: [] });
    await click("Send member invitation");
    expect(m.invite).toHaveBeenCalledOnce();
    expect(m.invite).toHaveBeenCalledWith({
      name: "Example employee",
      email: "employee@drivewhip.com",
    });
    expect(inputs[0].value).toBe("");
    expect(inputs[1].value).toBe("");
    expect(host.querySelector("iframe")).toBeNull();
    expect(host.textContent).toContain("not confirmation of inbox delivery");
    expect(host.querySelector("select")).toBeNull();
  });
  it("only the owner sees administrator appointment controls", async () => {
    m.members = [
      {
        userId: 99,
        name: "Example employee",
        email: "employee@example.test",
        role: "member",
        active: true,
        revision: 3,
        lastSignedIn: null,
      },
    ];
    await render(
      <CompanyAvowMembers owner={false} currentUserId={7} senderReady />
    );
    expect(host.textContent).not.toContain("Make administrator");
    await render(<CompanyAvowMembers owner currentUserId={7} senderReady />);
    expect(host.textContent).toContain("Make administrator");
    expect(host.textContent).not.toContain("Remove access");
    expect(host.textContent).not.toContain("Restore access");
  });
  it("keeps inactive member records from claiming blocked admission and limits admin toggles to the owner", async () => {
    m.members = [
      {
        userId: 99,
        name: "Example employee",
        email: "employee@example.test",
        role: "admin",
        active: false,
        revision: 3,
        lastSignedIn: null,
      },
    ];
    await render(
      <CompanyAvowMembers owner={false} currentUserId={7} senderReady />
    );
    expect(host.textContent).toContain("Administrator role disabled");
    expect(host.textContent).not.toContain("Access removed");
    expect(host.textContent).not.toContain("Enable administrator role");
    await render(<CompanyAvowMembers owner currentUserId={7} senderReady />);
    await click("Enable administrator role");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Verified company Google sign-in remains open"
    );
    expect(
      document.querySelector('[role="dialog"]')?.textContent
    ).not.toContain("Future workspace access is denied");
    await dialogClick("Confirm change");
    expect(m.change).toHaveBeenCalledWith({
      userId: 99,
      role: "admin",
      active: true,
      revision: 3,
    });
    expect(host.textContent).toContain("Administrative role settings updated");
  });
});

describe("native company filter semantics", () => {
  it("retains drafts, pending and completed history without conflating earlier copies", () => {
    const pending = file({ signing: { awaitingSignatures: true } });
    const completed = file({
      signing: {
        awaitingSignatures: false,
        latestCompleted: { id: "older", versionNumber: 1 },
      },
    });
    expect(companyFileMatches(file(), "Drafts")).toBe(true);
    expect(companyFileMatches(pending, "Pending")).toBe(true);
    expect(companyFileMatches(completed, "Completed")).toBe(true);
    expect(companyFileMatches(completed, "Drafts")).toBe(true);
    expect(companyFileStatus(file())).toBe("Draft");
    const now = 1_800_000_000_000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const request: AvowSummaryRequest = {
      id: "request",
      versionNumber: 2,
      status: "active",
      createdAt: 1,
      expiresAt: now - 1,
      isCurrentVersion: true,
    };
    const withRequest = (
      overrides: Partial<AvowSummaryRequest> = {}
    ) => file({
      signing: {
        awaitingSignatures: true,
        latestRequest: { ...request, ...overrides },
        latestCompleted: {
          id: "older",
          versionNumber: 1,
          completedUrl: "/api/avowprint/requests/older/completed",
          auditUrl: "/api/avowprint/requests/older/audit",
        },
      },
    });
    try {
      expect(companyFileStatus(withRequest())).toBe("Expired");
      expect(companyFileStatus(withRequest({ isCurrentVersion: false }))).toBe(
        "Expired · earlier version"
      );
      expect(companyFileStatus(withRequest({ expiresAt: now }))).toBe("Expired");
      expect(companyFileStatus(withRequest({ expiresAt: now + 1 }))).toBe(
        "Awaiting signatures"
      );
      expect(companyFileStatus(withRequest({
        expiresAt: now + 1, isCurrentVersion: false,
      }))).toBe("Awaiting signatures · earlier version");
      expect(companyFileStatus(withRequest({ status: "completing" }))).toBe(
        "Finalizing signed PDF"
      );
      expect(companyFileStatus(withRequest({ status: "completed" }))).toBe(
        "Completed"
      );
      expect(companyFileStatus(withRequest({
        status: "completed", isCurrentVersion: false,
      }))).toBe("Completed · earlier version");
      expect(companyFileMatches(withRequest(), "Pending")).toBe(true);
      expect(companyFileMatches(withRequest(), "Completed")).toBe(true);
      expect(nativeCopyUrl(
        "older", withRequest().signing?.latestCompleted?.completedUrl, "completed"
      )).toBe("/api/avowprint/requests/older/completed");
      expect(nativeCopyUrl(
        "older", withRequest().signing?.latestCompleted?.auditUrl, "audit"
      )).toBe("/api/avowprint/requests/older/audit");
    } finally {
      clock.mockRestore();
    }
  });
  it("rejects invented or external completed download links", () => {
    expect(
      nativeCopyUrl("id", "https://example.test/fake", "completed")
    ).toBeUndefined();
    expect(
      nativeCopyUrl("id", "/api/avowprint/requests/id/completed", "completed")
    ).toBe("/api/avowprint/requests/id/completed");
  });
});

it("offers shared Templates to an ordinary company user and opens the copied document in the company shell", async () => {
  await render(<AvowCompanyWorkspace />);
  expect(m.templates).not.toHaveBeenCalled();
  await click("Templates");
  expect(
    host.querySelector('[aria-label="Shared company templates"]')
  ).toBeTruthy();
  expect(m.templates).toHaveBeenCalled();
  expect(m.nativeEditor).not.toHaveBeenCalled();
  await click("Open copied template document");
  expect(m.navigate).toHaveBeenLastCalledWith(`/avowprint/workspace/${ID}`);
  expect(m.create).not.toHaveBeenCalled();
  expect(m.invite).not.toHaveBeenCalled();
});

it("opens the company workflow builder without Claims/Total Loss navigation and opens its independent draft", async () => {
  await render(<AvowCompanyWorkspace />);
  const workflows = Array.from(
    host.querySelectorAll<HTMLButtonElement>("button")
  ).find(node => node.textContent === "Workflows")!;
  await act(async () => workflows.click());
  expect(
    host.querySelector('[aria-label="Company document workflows"]')
  ).not.toBeNull();
  expect(host.textContent).not.toContain("Total Loss Settlement");
  const open = Array.from(
    host.querySelectorAll<HTMLButtonElement>("button")
  ).find(node => node.textContent === "Open workflow document")!;
  await act(async () => open.click());
  expect(m.navigate).toHaveBeenCalledWith(
    "/avowprint/workspace/10000000-0000-4000-8000-000000000002"
  );
  expect(m.create).not.toHaveBeenCalled();
  expect(m.invite).not.toHaveBeenCalled();
});

describe("company v2 home and navigation", () => {
  beforeEach(() => {
    m.search = "";
  });
  it("defaults to actionable Home without mutations or invented company controls", async () => {
    await render(<AvowCompanyWorkspace />);
    expect(host.querySelector('button[aria-current="page"]')?.textContent).toBe(
      "Home"
    );
    expect(host.textContent).toContain("Welcome, Example member.");
    expect(host.textContent).toContain("No company files yet");
    expect(host.textContent).toContain("Write from scratch");
    expect(m.create).not.toHaveBeenCalled();
    expect(m.invite).not.toHaveBeenCalled();
    expect(m.filesQuery).not.toHaveBeenCalled();
    expect(host.textContent).not.toMatch(
      /Upgrade|Billing|Notifications|Switch company|Signers directory/
    );
    expect(m.dashboardQuery).toHaveBeenCalledWith(
      expect.objectContaining({ refetchOnMount: "always", retry: false })
    );
  });
  it("uses server totals rather than counting the bounded recent list", async () => {
    m.dashboard.stats = {
      totalDocuments: 123,
      drafts: 100,
      awaitingSignatures: 12,
      completed: 8,
      attention: 3,
    };
    m.dashboard.recentDocuments = [
      {
        id: ID,
        title: "Recent synthetic file",
        status: "completing",
        ownerName: "Synthetic owner",
        updatedAt: 1,
      },
    ];
    await render(<AvowCompanyWorkspace />);
    expect(
      Array.from(host.querySelectorAll(".company-home__stat strong")).map(
        node => node.textContent
      )
    ).toEqual(["123", "100", "12", "8", "3"]);
    expect(host.textContent).toContain("Finalizing signed PDF");
    const open = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Open file: Recent synthetic file"]'
    )!;
    await act(async () => open.click());
    expect(m.navigate).toHaveBeenLastCalledWith(`/avowprint/workspace/${ID}`);
  });
  it("keeps cached counts unknown until the fresh dashboard check finishes", async () => {
    m.dashboardFetched = false;
    m.dashboard.stats.totalDocuments = 999;
    await render(<AvowCompanyWorkspace />);
    expect(host.textContent).toContain("Loading company overview");
    expect(host.textContent).not.toContain("999");
    expect(
      host.querySelectorAll(".company-home__stat strong")[0].textContent
    ).toBe("—");
    await click("New document");
    expect(m.create).toHaveBeenCalledOnce();
    expect(m.navigate).toHaveBeenLastCalledWith(`/avowprint/workspace/${ID}`);
  });
  it("shows honest overview errors and retries without creating a document", async () => {
    m.dashboardError = new Error("Synthetic overview failure");
    await render(<AvowCompanyWorkspace />);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "Could not load the company overview. Please try again."
    );
    expect(host.textContent).not.toContain("Synthetic overview failure");
    expect(host.textContent).not.toContain("No company files yet");
    await click("Retry overview");
    expect(m.dashboardRefetch).toHaveBeenCalledOnce();
    expect(m.create).not.toHaveBeenCalled();
  });
  it("opens exact awaiting documents, can switch to the legacy Pending view, and preserves search across areas", async () => {
    m.files = [file({ signing: { awaitingSignatures: true } })];
    await render(<AvowCompanyWorkspace />);
    await click("View awaiting signatures");
    expect(m.navigate).toHaveBeenLastCalledWith(
      "/avowprint/workspace?area=files&dashboardCategory=awaitingSignatures"
    );
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined, dashboardCategory: "awaitingSignatures" });
    expect(host.querySelector('[aria-label="Home document category"]')?.textContent).toContain("Awaiting signatures");
    expect(host.querySelectorAll('[aria-label="File status filters"] button[aria-pressed="true"]')).toHaveLength(0);
    await click("Pending");
    expect(
      host.querySelector(
        '[aria-label="File status filters"] button[aria-pressed="true"]'
      )?.textContent
    ).toBe("Pending");
    await fill(
      host.querySelector('input[placeholder="Search title or reference"]')!,
      "retained search"
    );
    await click("Home");
    await click("Documents");
    expect(
      host.querySelector<HTMLInputElement>(
        'input[placeholder="Search title or reference"]'
      )?.value
    ).toBe("retained search");
    expect(m.filesQuery).toHaveBeenLastCalledWith({
      mine: false,
      query: "retained search",
    });
  });
  it("creates an explicit sender-owned blank native composition and requests composer entry", async () => {
    await render(<AvowCompanyWorkspace />);
    const write = Array.from(
      host.querySelectorAll<HTMLButtonElement>("button")
    ).find(node => node.textContent?.includes("Write from scratch"))!;
    await act(async () => {
      write.click();
      write.click();
    });
    expect(m.create).toHaveBeenCalledOnce();
    expect(m.create).toHaveBeenCalledWith({ composition: { body: "" } });
    expect(m.dashboardRefetch).not.toHaveBeenCalled();
    expect(m.folderRefetch).not.toHaveBeenCalled();
    expect(m.navigate).toHaveBeenLastCalledWith(
      `/avowprint/workspace/${ID}?source=write`
    );
    expect(m.invite).not.toHaveBeenCalled();
  });
  it("opens one native company draft for an explicit Drive action without importing automatically", async () => {
    await render(<AvowCompanyWorkspace />);
    const drive = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(node => node.textContent?.trim() === "Import from Drive")!;
    await act(async () => { drive.click(); drive.click(); });
    expect(m.create).toHaveBeenCalledOnce(); expect(m.create).toHaveBeenCalledWith({});
    expect(m.dashboardRefetch).not.toHaveBeenCalled(); expect(m.folderRefetch).not.toHaveBeenCalled();
    expect(m.navigate).toHaveBeenLastCalledWith(`/avowprint/workspace/${ID}?source=drive`);
    expect(m.invite).not.toHaveBeenCalled();
  });
  it("opens a confirmed draft even when a subsequent overview read would fail", async () => {
    m.dashboardError = new Error("Synthetic read failure");
    m.dashboardRefetch.mockResolvedValue({
      data: m.dashboard,
      error: new Error("Synthetic read failure"),
    });
    await render(<AvowCompanyWorkspace />);
    await click("New document");
    expect(m.create).toHaveBeenCalledWith({});
    expect(m.dashboardRefetch).not.toHaveBeenCalled();
    expect(m.navigate).toHaveBeenLastCalledWith(`/avowprint/workspace/${ID}`);
    await click("New document");
    expect(m.create).toHaveBeenCalledOnce();
  });
  it.each([
    ["loading", "New document", false],
    ["loading", "Write from scratch", true],
    ["error", "New document", false],
    ["error", "Write from scratch", true],
    ["background refresh", "New document", false],
    ["background refresh", "Write from scratch", true],
  ] as const)("keeps %s independent of the %s action", async (state, action, written) => {
    if (state === "loading") m.dashboardFetched = false;
    if (state === "error") m.dashboardError = new Error("Failed query: start transaction read only params:");
    if (state === "background refresh") m.dashboardFetching = true;
    await render(<AvowCompanyWorkspace />);
    const button = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(node => node.textContent?.includes(action))!;
    expect(button.disabled).toBe(false);
    await act(async () => { button.click(); button.click(); });
    expect(m.create).toHaveBeenCalledOnce();
    expect(m.create).toHaveBeenCalledWith(written ? { composition: { body: "" } } : {});
    expect(m.navigate).toHaveBeenLastCalledWith(`/avowprint/workspace/${ID}${written ? "?source=write" : ""}`);
    expect(host.textContent).not.toMatch(/Failed query|start transaction|params:/);
  });
  it("still prevents blind duplicate creation after an uncertain mutation response", async () => {
    m.create.mockRejectedValueOnce(new Error("Synthetic uncertain response"));
    await render(<AvowCompanyWorkspace />);
    await click("New document");
    await click("Write from scratch");
    expect(m.create).toHaveBeenCalledOnce();
    expect(m.navigate).not.toHaveBeenCalled();
    expect(host.textContent).toContain("The creation could not be confirmed");
    await click("Refresh before another change");
    expect(m.dashboardRefetch).toHaveBeenCalledOnce();
    expect(m.folderRefetch).not.toHaveBeenCalled();
    await click("New document");
    expect(m.create).toHaveBeenCalledTimes(2);
    expect(m.navigate).toHaveBeenLastCalledWith(`/avowprint/workspace/${ID}`);
  });
  it("shows only administrator Team settings and preserves typed query-area navigation", async () => {
    m.search = "area=files&filter=pending";
    await render(<AvowCompanyWorkspace />);
    const nav = host.querySelector(
      '[aria-label="Company workspace navigation"]'
    )!;
    expect(nav.textContent).toBe("HomeDocumentsTemplatesWorkflowsProfile");
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe(
      "Documents"
    );
    expect(m.dashboardQuery).not.toHaveBeenCalled();
    m.access.owner = true;
    await render(<AvowCompanyWorkspace />);
    expect(nav.textContent).toContain("Team settings");
  });
});


describe("exact Home statistics navigation", () => {
  const categories = [
    ["Company documents", undefined],
    ["Drafts", "drafts"],
    ["Awaiting signatures", "awaitingSignatures"],
    ["Completed documents", "completed"],
    ["Needs attention", "attention"],
  ] as const;

  it.each(categories)("opens %s company-wide and resets incompatible retained filters even at zero", async (label, dashboardCategory) => {
    m.folders = [folder()];
    await render(<AvowCompanyWorkspace />);
    const input = host.querySelector<HTMLInputElement>('input[placeholder="Search title or reference"]')!;
    await click("Shared contracts");
    await click("My files");
    await click("Completed");
    await fill(input, "stale search hiding the card results");
    await click("Home");
    const tile = host.querySelector<HTMLButtonElement>(`button[aria-label="View ${label.toLowerCase()}"]`)!;
    expect(tile.querySelector("strong")?.textContent).toBe("0");
    await act(async () => tile.click());
    expect(m.navigate).toHaveBeenLastCalledWith(`/avowprint/workspace?area=files${dashboardCategory ? `&dashboardCategory=${dashboardCategory}` : ""}`);
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined, ...(dashboardCategory ? { dashboardCategory } : {}) });
    expect(host.querySelector('input[placeholder="Search title or reference"]')).toBe(input);
    expect(input.value).toBe("");
    expect(host.querySelector('[aria-label="File ownership"] button[aria-pressed="true"]')?.textContent).toBe("Company files");
    expect(host.querySelector('[aria-label="Folder view"]')?.getAttribute("value") ?? "all").toBe("all");
    if (dashboardCategory) {
      expect(host.querySelector('[aria-label="Home document category"]')?.textContent).toContain(label);
      expect(host.textContent).toContain("No company documents currently match this category.");
      expect(host.querySelectorAll('[aria-label="File status filters"] button[aria-pressed="true"]')).toHaveLength(0);
    } else {
      expect(host.querySelector('[aria-label="Home document category"]')).toBeNull();
      expect(host.querySelector('[aria-label="File status filters"] button[aria-pressed="true"]')?.textContent).toBe("All");
      expect(host.textContent).toContain("No files yet");
    }
    expect(m.create).not.toHaveBeenCalled();
    expect(m.moveFile).not.toHaveBeenCalled();
  });

  it.each(categories.slice(1))("consumes the exact server result for %s without applying a second coarse client filter", async (_label, dashboardCategory) => {
    m.search = `area=files&dashboardCategory=${dashboardCategory}&filter=pending`;
    // The transport is mocked, not the library: these rows deliberately lack
    // the old tab's status flags. Exact categories must trust server matching.
    m.files = [file({ title: "Exact category result", ownerUserId: 99 })];
    await render(<AvowCompanyWorkspace />);
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined, dashboardCategory });
    expect(host.textContent).toContain("Exact category result");
    const open = host.querySelector<HTMLButtonElement>('button[aria-label="Open file: Exact category result"]')!;
    await act(async () => open.click());
    expect(m.navigate).toHaveBeenLastCalledWith(`/avowprint/workspace/${ID}`);
    expect(host.querySelector('button[aria-label="Move file: Exact category result"]')).toBeNull();
    expect(m.create).not.toHaveBeenCalled();
  });

  it("clears a category explicitly and does not reapply the broad Completed tab to a new Home draft category", async () => {
    m.search = "area=files&dashboardCategory=completed";
    m.files = [file({ title: "New current-version preview", signing: { awaitingSignatures: false, latestCompleted: { id: "old-completion", versionNumber: 1 } } })];
    await render(<AvowCompanyWorkspace />);
    await click("Clear category");
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined });
    expect(m.navigate).toHaveBeenLastCalledWith("/avowprint/workspace?area=files");
    expect(host.querySelector('[aria-label="Home document category"]')).toBeNull();
    await click("Completed");
    await click("Home");
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="View drafts"]')!.click());
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined, dashboardCategory: "drafts" });
    expect(host.textContent).toContain("New current-version preview");
    expect(host.querySelectorAll('[aria-label="File status filters"] button[aria-pressed="true"]')).toHaveLength(0);
    await click("All");
    expect(host.querySelector('[aria-label="Home document category"]')).toBeNull();
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined });
    expect(host.querySelector('[aria-label="File status filters"] button[aria-pressed="true"]')?.textContent).toBe("All");
  });

  it("restores changed/back category URLs, rejects unknown categories, and preserves legacy pending deep links", async () => {
    m.search = "area=files&dashboardCategory=drafts";
    await render(<AvowCompanyWorkspace />);
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined, dashboardCategory: "drafts" });
    const input = host.querySelector<HTMLInputElement>('input[placeholder="Search title or reference"]')!;
    await fill(input, "discard on explicit category route");
    await click("My files");
    m.search = "area=files&dashboardCategory=attention";
    await render(<AvowCompanyWorkspace />);
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined, dashboardCategory: "attention" });
    expect(input.value).toBe("");
    m.search = "area=files&dashboardCategory=drafts";
    await render(<AvowCompanyWorkspace />);
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined, dashboardCategory: "drafts" });
    m.search = "area=files&dashboardCategory=not-a-category&filter=pending";
    await render(<AvowCompanyWorkspace />);
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined });
    expect(host.querySelector('[aria-label="Home document category"]')).toBeNull();
    expect(host.querySelector('[aria-label="File status filters"] button[aria-pressed="true"]')?.textContent).toBe("Pending");
  });

  it("still opens an exact company list when overview counts are unavailable instead of inventing zeros", async () => {
    m.search = "";
    m.dashboardError = new Error("Synthetic overview unavailable");
    await render(<AvowCompanyWorkspace />);
    const tile = host.querySelector<HTMLButtonElement>('button[aria-label="View needs attention"]')!;
    expect(tile.querySelector("strong")?.textContent).toBe("—");
    await act(async () => tile.click());
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined, dashboardCategory: "attention" });
    expect(host.textContent).toContain("No company documents currently match this category.");
    expect(m.create).not.toHaveBeenCalled();
  });
});


it("reactivates the current company query when the same Home category is selected again without remounting Documents", async () => {
  await render(<AvowCompanyWorkspace />);
  const input = host.querySelector<HTMLInputElement>('input[placeholder="Search title or reference"]')!;
  for (const _activation of [1, 2]) {
    await click("Home");
    expect(m.filesQueryOptions).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="View needs attention"]')!.click());
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined, dashboardCategory: "attention" });
    expect(m.filesQueryOptions).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: true }));
    // Actual QueryClient activation/refetch counts are verified separately in
    // AvowWorkspace.performance.test.tsx, not by this hook-shaped fixture.
    expect(m.filesRefetch).not.toHaveBeenCalled();
    expect(host.querySelector('input[placeholder="Search title or reference"]')).toBe(input);
  }
  expect(m.create).not.toHaveBeenCalled();
});


describe("company privacy integration", () => {
  it("saves the future-only default separately without auto-saving edited profile fields", async () => {
    m.privacyPreference.available = true;
    await render(<AvowCompanyWorkspace />); await click("Profile");
    const name = Array.from(host.querySelectorAll("label")).find(node => node.textContent?.startsWith("Display name"))!.querySelector<HTMLInputElement>("input")!;
    await fill(name, "Unsaved display name");
    const preference = host.querySelector<HTMLInputElement>("[data-company-privacy]")!;
    await act(async () => preference.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Existing files will not change.");
    await dialogClick("Save preference");
    expect(m.setPrivacyPreference).toHaveBeenCalledOnce();
    expect(m.setPrivacyPreference).toHaveBeenCalledWith({ confidentialByDefault: true, revision: 3, confirmed: true });
    expect(m.profile).not.toHaveBeenCalled(); expect(name.value).toBe("Unsaved display name");
    expect(m.setPrivacy).not.toHaveBeenCalled(); expect(m.create).not.toHaveBeenCalled();
    await click("Save profile");
    expect(m.profile).toHaveBeenCalledWith({ name: "Unsaved display name", title: "Reviewer" });
    expect(m.setPrivacyPreference).toHaveBeenCalledOnce();
  });
  it("badges only owner rows with returned confidentiality metadata, without per-row privacy queries", async () => {
    m.files = [
      { ...file({ title: "Owned confidential" }), confidential: true },
      { ...file({ id: FOLDER_ID, title: "Other owner", ownerUserId: 88 }), confidential: true },
      file({ id: SECOND_FOLDER_ID, title: "Legacy missing metadata" }),
    ] as typeof m.files;
    await render(<AvowCompanyWorkspace />);
    const rows = Array.from(host.querySelectorAll("article"));
    expect(rows[0].textContent).toContain("Confidential");
    expect(rows[1].textContent).not.toContain("Confidential");
    expect(rows[2].textContent).not.toContain("Confidential");
    expect(m.privacyQuery).not.toHaveBeenCalled();
    expect(m.filesQuery).toHaveBeenLastCalledWith({ mine: false, query: undefined });
  });
});

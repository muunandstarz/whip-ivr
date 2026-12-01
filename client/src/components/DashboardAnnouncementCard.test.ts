// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamUpdate } from "@shared/teamUpdates";

type AnnouncementFixture = {
  id: number;
  title: string;
  message: string;
  kind: "feature" | "message";
  actionLabel: string | null;
  actionHref: string | null;
  isActive: boolean;
};
type DashboardFixture = {
  announcement: AnnouncementFixture | null;
  fallback: { title: string; message: string };
  teamUpdates: { items: TeamUpdate[]; latest: TeamUpdate | null; windowDays: 30 };
  viewer: { name: string; isHandlerPreview: boolean };
  birthdayNames: string[];
  upcomingBirthdays: { name: string; daysAway: number; dateLabel: string }[];
};
type BirthdayFixture = {
  preference: { isOptedIn: boolean; birthMonth: number | null; birthDay: number | null } | null;
};

const mocks = vi.hoisted(() => ({
  user: { id: 1, role: "admin", name: "Morgan Admin" },
  impersonating: null as { id: number; name: string } | null,
  isImpersonating: false,
  dashboard: undefined as DashboardFixture | undefined,
  birthday: undefined as BirthdayFixture | undefined,
  announcements: [] as AnnouncementFixture[],
  loading: false,
  birthdayLoading: false,
  error: null as Error | null,
  dashboardQuery: vi.fn(), birthdayQuery: vi.fn(), listQuery: vi.fn(),
  saveHook: vi.fn(), archiveHook: vi.fn(), birthdaySaveHook: vi.fn(),
  save: vi.fn(), archive: vi.fn(), saveBirthday: vi.fn(),
  dashboardInvalidate: vi.fn(), listInvalidate: vi.fn(), birthdayInvalidate: vi.fn(),
  success: vi.fn(), toastError: vi.fn(),
  scriptsQuery: vi.fn(), mailFeaturesQuery: vi.fn(), settingsMutation: vi.fn(),
}));

vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({
  impersonating: mocks.impersonating, isImpersonating: mocks.isImpersonating,
}) }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.toastError } }));
vi.mock("@/lib/trpc", () => ({ trpc: {
  useUtils: () => ({ announcements: {
    getDashboardMessage: { invalidate: mocks.dashboardInvalidate },
    list: { invalidate: mocks.listInvalidate },
    getBirthdayPreference: { invalidate: mocks.birthdayInvalidate },
  } }),
  announcements: {
    getDashboardMessage: { useQuery: mocks.dashboardQuery },
    getBirthdayPreference: { useQuery: mocks.birthdayQuery },
    list: { useQuery: mocks.listQuery },
    save: { useMutation: mocks.saveHook },
    archive: { useMutation: mocks.archiveHook },
    setBirthdayPreference: { useMutation: mocks.birthdaySaveHook },
  },
  auth: { me: { useQuery: () => ({ data: mocks.user }) } },
  settings: {
    getCallScripts: { useQuery: mocks.scriptsQuery },
    getMailFeatureControls: { useQuery: mocks.mailFeaturesQuery },
    updateCallScript: { useMutation: mocks.settingsMutation },
    updateMailFeatureControls: { useMutation: mocks.settingsMutation },
  },
} }));
// Settings' actual tabs and card render; its unrelated navigation shell does not.
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => React.createElement("main", null, children),
}));

import DashboardAnnouncementCard from "./DashboardAnnouncementCard";
import Settings from "../pages/Settings";

function dashboardFixture(): DashboardFixture {
  const items: TeamUpdate[] = [
    { id: "release:coi-links", title: "Certificate workspace improvements", message: "Open the updated certificate workspace before preparing a COI.", actionLabel: "Open certificates", actionHref: "/kb/metrocars-coi?state=MD#builder", publishedAt: Date.parse("2026-12-01T12:00:00Z"), source: "release" },
    { id: "announcement:42", title: "Callback checklist updated", message: "Use the current checklist when returning a call.", actionLabel: "Open callbacks", actionHref: "/callbacks", publishedAt: Date.parse("2026-11-28T12:00:00Z"), source: "announcement" },
    { id: "release:mailroom", title: "Mailroom queue improvements", message: "Review assigned mail in the updated queue.", actionLabel: "Open mailroom", actionHref: "/mailroom", publishedAt: Date.parse("2026-11-21T12:00:00Z"), source: "release" },
    { id: "release:knowledge", title: "Knowledge search improvements", message: "Find the latest handling guidance in knowledge search.", actionLabel: "Search knowledge", actionHref: "/kb?search=guidance", publishedAt: Date.parse("2026-11-15T12:00:00Z"), source: "release" },
    { id: "release:tasks", title: "Task handoffs clarified", message: "Leave the next step on every assigned task.", actionLabel: "Open tasks", actionHref: "/tasks", publishedAt: Date.parse("2026-11-03T12:00:00Z"), source: "release" },
  ];
  return {
    announcement: { id: 42, title: "Existing manual announcement", message: "Existing announcement body", kind: "feature", actionLabel: "Old link", actionHref: "/callbacks", isActive: true },
    fallback: { title: "Good morning, team", message: "Document the facts and keep the next step clear." },
    teamUpdates: { items, latest: items[0], windowDays: 30 },
    viewer: { name: "Morgan Admin", isHandlerPreview: false },
    birthdayNames: [], upcomingBirthdays: [],
  };
}

let root: Root;
let container: HTMLDivElement;
const button = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(element => element.textContent?.trim() === label);
const link = (label: string) => Array.from(container.querySelectorAll<HTMLAnchorElement>("a")).find(element => element.textContent?.trim() === label);
const field = (name: string) => container.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`#announcement-${name}`);
async function click(element: HTMLElement | undefined) {
  expect(element).toBeDefined();
  await act(async () => { element!.click(); });
}
async function change(name: string, value: string) {
  await act(async () => {
    const element = field(name)!;
    expect(element).not.toBeNull();
    const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
async function mount(management = false) {
  await act(async () => { root.render(React.createElement(DashboardAnnouncementCard, { management })); });
}
async function mountSettings() {
  await act(async () => { root.render(React.createElement(Settings)); });
}
async function openEditor() {
  await mount(true);
  await click(button("Add team update"));
}
async function fillFeature(href = "/kb/metrocars-coi?state=MD#builder", label = "Open certificate workspace") {
  await change("title", "  A new team improvement  ");
  await change("message", "  Use the improved workspace for the next request.  ");
  await change("label", label);
  await change("href", href);
}
async function submitForm() {
  // Exercise React's validation guard even if a forged DOM submit bypasses HTML required fields.
  await act(async () => { container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
}
function expectNoEditor() {
  expect(container.querySelector("form")).toBeNull();
  expect(field("title")).toBeNull();
  expect(container.querySelector('[aria-label="Publish a team update"]')).toBeNull();
  expect(container.textContent).not.toMatch(/Add team update|Publish team update|Archive|Edit announcement/);
}

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.setSystemTime(new Date("2026-12-01T17:00:00Z"));
  vi.resetAllMocks();
  mocks.user = { id: 1, role: "admin", name: "Morgan Admin" };
  mocks.impersonating = null; mocks.isImpersonating = false;
  mocks.dashboard = dashboardFixture(); mocks.birthday = { preference: null };
  mocks.announcements = [mocks.dashboard.announcement!];
  mocks.loading = false; mocks.birthdayLoading = false; mocks.error = null;
  mocks.dashboardQuery.mockImplementation(() => ({ data: mocks.dashboard, isLoading: mocks.loading, error: mocks.error }));
  mocks.birthdayQuery.mockImplementation(() => ({ data: mocks.birthday, isLoading: mocks.birthdayLoading }));
  mocks.listQuery.mockImplementation(() => ({ data: mocks.announcements }));
  mocks.saveHook.mockReturnValue({ mutate: mocks.save, isPending: false });
  mocks.archiveHook.mockReturnValue({ mutate: mocks.archive, isPending: false });
  mocks.birthdaySaveHook.mockReturnValue({ mutate: mocks.saveBirthday, isPending: false });
  mocks.dashboardInvalidate.mockResolvedValue(undefined);
  mocks.listInvalidate.mockResolvedValue(undefined);
  mocks.birthdayInvalidate.mockResolvedValue(undefined);
  mocks.scriptsQuery.mockReturnValue({ data: [], refetch: vi.fn() });
  mocks.mailFeaturesQuery.mockReturnValue({ data: { mailroomEnabled: true, mailBotEnabled: true }, refetch: vi.fn() });
  mocks.settingsMutation.mockReturnValue({ mutate: vi.fn(), isPending: false });
  window.history.replaceState(null, "", "/");
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  window.history.replaceState(null, "", "/");
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe("shared dashboard team updates", () => {
  it("renders identical release headlines, summaries, and affected-page links for admins and handlers", async () => {
    await mount();
    const snapshot = () => ({
      headings: Array.from(container.querySelectorAll("h2, h3")).map(element => element.textContent),
      summaries: Array.from(container.querySelectorAll("article p")).map(element => element.textContent),
      links: Array.from(container.querySelectorAll("a")).filter(element => element.textContent !== "Manage updates").map(element => [element.textContent, element.getAttribute("href")]),
    });
    const admin = snapshot();
    expect(container.querySelector("h2")?.textContent).toBe("Certificate workspace improvements");
    expect(link("Open certificates")?.getAttribute("href")).toBe("/kb/metrocars-coi?state=MD#builder");
    mocks.user = { id: 2, role: "user", name: "Jasmine Handler" };
    mocks.dashboard!.viewer.name = "Jasmine Handler";
    await mount();
    expect(snapshot()).toEqual(admin);
    expect(link("Manage updates")).toBeUndefined();
  });

  it.each(["admin", "user"])("keeps edit and publish controls off the normal %s dashboard header", async role => {
    mocks.user.role = role;
    await mount();
    expectNoEditor();
    expect(mocks.listQuery).toHaveBeenLastCalledWith(undefined, expect.objectContaining({ enabled: false }));
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("offers native admins only a Manage updates link directly to the Settings editor", async () => {
    await mount();
    expect(link("Manage updates")?.getAttribute("href")).toBe("/settings?tab=team-updates");
    expect(button("Manage updates")).toBeUndefined();
    expectNoEditor();
  });

  it("removes management links and an already-open editor when an admin enters handler preview", async () => {
    await openEditor();
    expect(field("title")).not.toBeNull();
    mocks.isImpersonating = true; mocks.impersonating = { id: 17, name: "Jasmine Handler" };
    await mount(true);
    expect(container.textContent).toContain("available in Admin View only");
    expectNoEditor();
    expect(link("Manage updates")).toBeUndefined();
    expect(mocks.listQuery).toHaveBeenLastCalledWith(undefined, expect.objectContaining({ enabled: false }));
    await mount();
    expect(container.textContent).toContain("Handler preview");
    expect(link("Manage updates")).toBeUndefined();
    expectNoEditor();
  });

  it("rejects direct management rendering for a non-admin handler", async () => {
    mocks.user.role = "user";
    await mount(true);
    expect(container.textContent).toContain("available in Admin View only");
    expectNoEditor();
    expect(mocks.dashboardQuery).toHaveBeenLastCalledWith({ previewHandlerId: null }, expect.objectContaining({ enabled: false }));
    expect(mocks.listQuery).toHaveBeenLastCalledWith(undefined, expect.objectContaining({ enabled: false }));
  });

  it("shows three recap cards by default, expands all, and collapses without duplicating the headline", async () => {
    await mount();
    const cards = () => Array.from(container.querySelectorAll("[data-team-update]")).map(element => element.getAttribute("data-team-update"));
    expect(container.querySelector('[aria-label="Past 30 days of dashboard updates"]')?.textContent).toContain("What’s new · Past 30 days");
    expect(cards()).toEqual(["announcement:42", "release:mailroom", "release:knowledge"]);
    expect(button("View all 5 updates")?.getAttribute("aria-expanded")).toBe("false");
    expect(button("View all 5 updates")?.getAttribute("aria-controls")).toBe("team-update-recap");
    expect(link("Open tasks")).toBeUndefined();
    await click(button("View all 5 updates"));
    expect(cards()).toHaveLength(4);
    expect(cards()).not.toContain("release:coi-links");
    expect(link("Open tasks")?.getAttribute("href")).toBe("/tasks");
    expect(button("Show fewer updates")?.getAttribute("aria-expanded")).toBe("true");
    await click(button("Show fewer updates"));
    expect(cards()).toHaveLength(3);
    expect(button("View all 5 updates")?.getAttribute("aria-expanded")).toBe("false");
  });

  it("retains the month recap when no update is eligible for the fresh headline", async () => {
    mocks.dashboard!.teamUpdates.latest = null;
    mocks.dashboard!.announcement = null;
    await mount();
    expect(container.querySelector("h2")?.textContent).toBe("Good morning, team");
    expect(container.querySelector('[data-team-update="release:coi-links"]')).not.toBeNull();
    await click(button("View all 5 updates"));
    expect(container.querySelectorAll("[data-team-update]")).toHaveLength(5);
  });

  it.each(["latest", "announcement"] as const)("filters a forged javascript href in the actual %s headline", async location => {
    if (location === "latest") {
      mocks.dashboard!.teamUpdates.latest!.actionHref = "javascript:alert(document.cookie)";
      mocks.dashboard!.teamUpdates.latest!.actionLabel = "Forged headline action";
    } else {
      mocks.dashboard!.teamUpdates.latest = null;
      mocks.dashboard!.announcement!.actionHref = "javascript:alert(document.cookie)";
      mocks.dashboard!.announcement!.actionLabel = "Forged headline action";
    }
    await mount();
    expect(link("Forged headline action")).toBeUndefined();
    expect(Array.from(container.querySelectorAll("a")).some(element => element.getAttribute("href")?.startsWith("javascript:"))).toBe(false);
  });

  it("keeps forged recap text but filters unsafe JavaScript, external, and protocol-relative actions", async () => {
    const unsafe = ["javascript:alert(1)", "https://outside.invalid/steal", "//outside.invalid/steal"];
    for (const [index, href] of unsafe.entries()) mocks.dashboard!.teamUpdates.items[index + 1].actionHref = href;
    await mount();
    expect(container.querySelectorAll("[data-team-update]")).toHaveLength(3);
    expect(container.querySelectorAll("article a")).toHaveLength(0);
    expect(container.textContent).toContain("Callback checklist updated");
    expect(link("Open certificates")?.getAttribute("href")).toBe("/kb/metrocars-coi?state=MD#builder");
  });

  it("greets the selected handler, not the native admin, and scopes both personal query keys", async () => {
    mocks.isImpersonating = true; mocks.impersonating = { id: 17, name: "Jasmine Handler" };
    mocks.dashboard!.viewer = { name: "Jasmine Lane", isHandlerPreview: true };
    await mount();
    expect(container.textContent).toContain("Good morning, Jasmine");
    expect(container.textContent).toContain("Handler preview · Jasmine Lane");
    expect(container.textContent).not.toContain("Good morning, Morgan");
    expect(mocks.dashboardQuery).toHaveBeenLastCalledWith({ previewHandlerId: 17 }, expect.objectContaining({ enabled: true }));
    expect(mocks.birthdayQuery).toHaveBeenLastCalledWith({ previewHandlerId: 17 }, expect.objectContaining({ enabled: true }));
    expect(button("Share your month and day")).toBeUndefined();
  });

  it("does not show raw release-development fields or database metadata in the team briefing", async () => {
    const privateFields = { commitHash: "PRIVATE-COMMIT-abc123", sourceFile: "server/private-router.ts", migration: "PRIVATE-MIGRATION-0042", deploymentNotes: "PRIVATE-DEPLOYMENT-NOTES", createdByUserId: "PRIVATE-AUTHOR-ID" };
    mocks.dashboard = Object.assign(mocks.dashboard!, { development: privateFields });
    for (const update of mocks.dashboard.teamUpdates.items) Object.assign(update, privateFields);
    Object.assign(mocks.dashboard.announcement!, privateFields);
    await mount();
    for (const value of [...Object.keys(privateFields), ...Object.values(privateFields)]) expect(container.textContent).not.toContain(value);
    expect(container.textContent).toContain("Certificate workspace improvements");
    expect(container.textContent).not.toMatch(/weekly recap|This week’s updates/);
  });

  it.each([
    { role: "admin", management: false, preview: false, enabled: true, listEnabled: false },
    { role: "user", management: false, preview: false, enabled: true, listEnabled: false },
    { role: "admin", management: false, preview: true, enabled: true, listEnabled: false },
    { role: "admin", management: true, preview: false, enabled: true, listEnabled: true },
    { role: "user", management: true, preview: false, enabled: false, listEnabled: false },
    { role: "admin", management: true, preview: true, enabled: false, listEnabled: false },
  ])("uses the shared query with focus/60s refresh and guarded admin list: $role management=$management preview=$preview", async testCase => {
    mocks.user.role = testCase.role; mocks.isImpersonating = testCase.preview;
    if (testCase.preview) mocks.impersonating = { id: 17, name: "Jasmine Handler" };
    await mount(testCase.management);
    const input = { previewHandlerId: testCase.preview ? 17 : null };
    expect(mocks.dashboardQuery).toHaveBeenLastCalledWith(input, {
      enabled: testCase.enabled, staleTime: 15_000, refetchInterval: 60_000, refetchOnWindowFocus: true,
    });
    expect(mocks.listQuery).toHaveBeenLastCalledWith(undefined, { enabled: testCase.listEnabled, staleTime: 15_000 });
    expect(mocks.birthdayQuery).toHaveBeenLastCalledWith(input, { enabled: !testCase.management, staleTime: 60_000 });
  });
});

describe("Settings-only team update publishing", () => {
  it("starts a fresh feature instead of editing the visible announcement and publishes trimmed safe fields with no id", async () => {
    await openEditor();
    expect(field("title")!.value).toBe("");
    expect(field("message")!.value).toBe("");
    expect(field("kind")!.value).toBe("feature");
    expect(field("label")!.value).toBe("Open updated page");
    expect(field("href")!.value).toBe("");
    expect(link("Manage updates")).toBeUndefined();
    await fillFeature("  /kb/metrocars-coi?state=MD#builder  ", "  Open certificate workspace  ");
    await click(button("Publish team update"));
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(mocks.save).toHaveBeenCalledWith({
      title: "A new team improvement", message: "Use the improved workspace for the next request.", kind: "feature",
      actionLabel: "Open certificate workspace", actionHref: "/kb/metrocars-coi?state=MD#builder", isActive: true,
    });
    expect(mocks.save.mock.calls[0][0]).not.toHaveProperty("id");
    const callbacks = mocks.saveHook.mock.calls.at(-1)![0];
    await act(async () => { callbacks.onSuccess({ id: 99, endsAt: new Date("2026-12-03T17:00:00Z") }); });
    expect(mocks.dashboardInvalidate).toHaveBeenCalledOnce();
    expect(mocks.listInvalidate).toHaveBeenCalledOnce();
    expect(mocks.success).toHaveBeenCalledWith("Team update published: 48-hour highlight and 30-day recap");
    expect(container.querySelector("form")).toBeNull();
    await click(button("Add team update"));
    expect(field("title")!.value).toBe("");
    expect(field("href")!.value).toBe("");
  });

  it.each([
    ["external", "https://outside.invalid/page", "Open updated page"],
    ["JavaScript", "javascript:alert(1)", "Open updated page"],
    ["protocol-relative", "//outside.invalid/page", "Open updated page"],
    ["encoded protocol-relative", "/%2Foutside.invalid/page", "Open updated page"],
    ["empty href", "", "Open updated page"],
    ["blank href", "   ", "Open updated page"],
    ["empty label", "/kb/metrocars-coi", "   "],
  ])("rejects a feature with an %s action without invoking publication", async (_case, href, label) => {
    await openEditor(); await fillFeature(href, label); await submitForm();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith("Add a page link beginning with / and a button label");
    expect(container.querySelector("form")).not.toBeNull();
    expect(mocks.dashboardInvalidate).not.toHaveBeenCalled();
  });

  it.each(["title", "message"])("rejects an empty %s even on a direct form submit", async name => {
    await openEditor(); await fillFeature(); await change(name, "   "); await submitForm();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith("Add a title and message first");
  });

  it("archives only active manual features and refreshes both team and management queries", async () => {
    mocks.announcements.push(
      { ...mocks.announcements[0], id: 43, title: "Inactive feature", isActive: false },
      { ...mocks.announcements[0], id: 44, title: "Morning-only message", kind: "message" },
    );
    await mount(true);
    expect(container.querySelectorAll("button").length).toBeGreaterThan(0);
    expect(Array.from(container.querySelectorAll("button")).filter(element => element.textContent === "Archive")).toHaveLength(1);
    expect(container.textContent).not.toMatch(/Inactive feature|Morning-only message/);
    await click(button("Archive"));
    expect(mocks.archive).toHaveBeenCalledOnce();
    expect(mocks.archive).toHaveBeenCalledWith({ id: 42 });
    await act(async () => { mocks.archiveHook.mock.calls.at(-1)![0].onSuccess({ ok: true }); });
    expect(mocks.dashboardInvalidate).toHaveBeenCalledOnce();
    expect(mocks.listInvalidate).toHaveBeenCalledOnce();
    expect(mocks.success).toHaveBeenCalledWith("Announcement archived");
  });

  it("renders the actual management card in the native Settings Team Updates deep-link tab", async () => {
    window.history.replaceState(null, "", "/settings?tab=team-updates");
    await mountSettings();
    const tab = container.querySelector<HTMLButtonElement>('[role="tab"][data-state="active"]');
    expect(tab?.textContent).toBe("Team Updates");
    expect(tab?.getAttribute("aria-selected")).toBe("true");
    const panel = container.querySelector('[role="tabpanel"][data-state="active"]');
    expect(panel?.querySelector('[aria-label="Team update management"]')).not.toBeNull();
    expect(panel?.textContent).toContain("Publish team updates");
    await click(button("Add team update"));
    expect(field("title")).not.toBeNull();
    expect(mocks.listQuery).toHaveBeenLastCalledWith(undefined, expect.objectContaining({ enabled: true }));
  });

  it("opens the Team Updates editor through the native Settings tab from the default view", async () => {
    await mountSettings();
    expect(container.querySelector('[role="tab"][data-state="active"]')?.textContent).toBe("Call Scripts");
    expect(field("title")).toBeNull();
    const tab = button("Team Updates")!;
    await act(async () => { tab.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector('[role="tabpanel"][data-state="active"]')?.textContent).toContain("Publish team updates");
    await click(button("Add team update"));
    expect(field("title")).not.toBeNull();
  });

  it.each(["handler", "admin preview"])("keeps native Settings management inaccessible in %s view", async view => {
    mocks.user.role = view === "handler" ? "user" : "admin";
    mocks.isImpersonating = view === "admin preview";
    window.history.replaceState(null, "", "/settings?tab=team-updates");
    await mountSettings();
    expect(container.textContent).toContain("Access restricted to administrators.");
    expect(container.querySelector('[role="tab"]')).toBeNull();
    expectNoEditor();
    expect(mocks.dashboardQuery).not.toHaveBeenCalled();
    expect(mocks.listQuery).not.toHaveBeenCalled();
  });
});

describe("birthday recognition without prompt flashes", () => {
  it("does not show the opt-in prompt for a saved opted-in birthday", async () => {
    mocks.birthday = { preference: { isOptedIn: true, birthMonth: 12, birthDay: 1 } };
    mocks.dashboard!.birthdayNames = ["Jasmine"];
    await mount();
    expect(container.textContent).toContain("Happy birthday, Jasmine!");
    expect(container.textContent).not.toContain("Want a birthday shout-out?");
    expect(button("Share your month and day")).toBeUndefined();
    expect(container.textContent).not.toContain("Birthday recognition");
  });

  it("does not flash the opt-in prompt while birthday preferences load or after an opted-in response", async () => {
    mocks.birthday = undefined; mocks.birthdayLoading = true;
    await mount();
    expect(button("Share your month and day")).toBeUndefined();
    expect(container.textContent).not.toContain("Want a birthday shout-out?");
    mocks.birthday = { preference: { isOptedIn: true, birthMonth: 6, birthDay: 15 } };
    mocks.birthdayLoading = false;
    await mount();
    expect(button("Share your month and day")).toBeUndefined();
    expect(container.querySelector('[aria-label="Close birthday preferences"]')).toBeNull();
    expect(mocks.saveBirthday).not.toHaveBeenCalled();
  });

  it("shows a loaded opt-out prompt only on a normal dashboard and invalidates the birthday and briefing after saving", async () => {
    await mount();
    await click(button("Share your month and day"));
    expect(container.textContent).toContain("Only your month and day are stored");
    await click(button("Save preference"));
    expect(mocks.saveBirthday).toHaveBeenCalledOnce();
    expect(mocks.saveBirthday).toHaveBeenCalledWith({ isOptedIn: false, birthMonth: null, birthDay: null });
    await act(async () => { mocks.birthdaySaveHook.mock.calls.at(-1)![0].onSuccess({ ok: true }); });
    expect(mocks.birthdayInvalidate).toHaveBeenCalledOnce();
    expect(mocks.dashboardInvalidate).toHaveBeenCalledOnce();
    expect(container.querySelector('[aria-label="Close birthday preferences"]')).toBeNull();
    await mount(true);
    expect(button("Share your month and day")).toBeUndefined();
  });
});

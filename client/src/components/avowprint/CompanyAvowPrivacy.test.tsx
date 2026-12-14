// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Only the external transport is mocked. Actual privacy controls, checkbox,
// accessible Radix dialog and buttons run against fictional in-memory records.
const m = vi.hoisted(() => ({
  file: { confidential: false, revision: 3, canChange: true, available: true },
  preference: { confidentialByDefault: false, revision: 8, available: true },
  fetched: true, fetching: false, error: null as Error | null,
  mutationPending: false,
  query: vi.fn(), preferenceQuery: vi.fn(), mutationOptions: vi.fn(),
  save: vi.fn(), savePreference: vi.fn(), read: vi.fn(), readPreference: vi.fn(),
  invalidateFiles: vi.fn(), invalidateDashboard: vi.fn(), invalidateDocument: vi.fn(),
  invalidatePrivacy: vi.fn(), invalidateFolders: vi.fn(), invalidatePreference: vi.fn(), invalidateMe: vi.fn(),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    avowWorkspace: {
      privacy: { useQuery: (input: unknown, options: unknown) => {
        m.query(input, options);
        return { data: m.file, isFetchedAfterMount: m.fetched, isFetching: m.fetching, error: m.error, refetch: m.read };
      } },
      privacyPreferences: { useQuery: (input: unknown, options: unknown) => {
        m.preferenceQuery(input, options);
        return { data: m.preference, isFetchedAfterMount: m.fetched, isFetching: m.fetching, error: m.error, refetch: m.readPreference };
      } },
      setPrivacy: { useMutation: (options: unknown) => {
        m.mutationOptions(options);
        return { mutateAsync: m.save, isPending: m.mutationPending };
      } },
      setPrivacyPreferences: { useMutation: (options: unknown) => {
        m.mutationOptions(options);
        return { mutateAsync: m.savePreference, isPending: m.mutationPending };
      } },
    },
    useUtils: () => ({ avowWorkspace: {
      files: { invalidate: m.invalidateFiles }, dashboard: { invalidate: m.invalidateDashboard },
      document: { invalidate: m.invalidateDocument }, privacy: { invalidate: m.invalidatePrivacy },
      folders: { invalidate: m.invalidateFolders }, privacyPreferences: { invalidate: m.invalidatePreference },
      me: { invalidate: m.invalidateMe },
    } }),
  },
}));
import { CompanyAvowPrivacy, CompanyAvowPrivacyPreferences } from "./CompanyAvowPrivacy";
const ID = "10000000-0000-4000-8000-000000000001";
const OTHER = "10000000-0000-4000-8000-000000000002";
let host: HTMLDivElement;
let root: Root;
let props: React.ComponentProps<typeof CompanyAvowPrivacy>;
const invalidations = () => [m.invalidateFiles, m.invalidateDashboard, m.invalidateDocument, m.invalidatePrivacy, m.invalidateFolders];
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // Defense in depth; these tests never import or call any database/service.
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, "");
  m.file = { confidential: false, revision: 3, canChange: true, available: true };
  m.preference = { confidentialByDefault: false, revision: 8, available: true };
  m.fetched = true; m.fetching = false; m.error = null; m.mutationPending = false;
  m.save.mockImplementation(async input => {
    m.file = { ...m.file, confidential: input.confidential, revision: input.revision + 1 };
    return m.file;
  });
  m.savePreference.mockImplementation(async input => {
    m.preference = { ...m.preference, confidentialByDefault: input.confidentialByDefault, revision: input.revision + 1 };
    return m.preference;
  });
  m.read.mockImplementation(async () => ({ data: m.file, error: null }));
  m.readPreference.mockImplementation(async () => ({ data: m.preference, error: null }));
  for (const invalidate of [...invalidations(), m.invalidatePreference, m.invalidateMe]) invalidate.mockResolvedValue(undefined);
  props = { id: ID, currentUserId: 7, title: "Fictional company document", sourceKey: "original-source" };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
  vi.unstubAllGlobals(); vi.unstubAllEnvs();
});
async function render(preference = false) {
  await act(async () => root.render(preference
    ? <CompanyAvowPrivacyPreferences currentUserId={props.currentUserId!} />
    : <CompanyAvowPrivacy {...props} />));
}
const checkbox = () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
function button(text: string) {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(node => node.textContent?.trim() === text);
  expect(found, text).toBeDefined(); return found!;
}
async function click(element: HTMLElement) { await act(async () => element.click()); }
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

describe("company file access metadata", () => {
  it.each([false, true])("shows only the concise confirmed privacy status for confidential=%s", async confidential => {
    m.file.confidential = confidential;
    await render();
    const status = document.getElementById(checkbox().getAttribute("aria-describedby")!)!;
    expect(status.textContent).toBe(confidential ? "Confidential · Only you" : "Company-visible");
    expect(host.textContent).not.toContain("visible to authorized company workspace members");
    expect(host.textContent).not.toContain("Invited signers can still");
    expect(m.save).not.toHaveBeenCalled();
  });

  it("does not present unavailable or unauthenticated data as confirmed visibility", async () => {
    m.file.available = false; m.file.confidential = true;
    await render();
    expect(host.textContent).toContain("This Preview cannot verify live access restrictions");
    expect(host.textContent).not.toContain("Confidential · Only you");
    props.currentUserId = undefined;
    await render();
    expect(checkbox()).toBeNull();
    expect(host.textContent).not.toContain("Confidential · Only you");
    expect(host.textContent).not.toContain("Company-visible");
    expect(m.query).toHaveBeenLastCalledWith({ id: ID }, expect.objectContaining({ enabled: false, retry: false }));
    expect(m.save).not.toHaveBeenCalled();
  });

  it("opens a confirmation, focuses Cancel and cancels without any mutation or changed visibility", async () => {
    await render();
    expect(checkbox().checked).toBe(false);
    expect(host.querySelector(`p#${checkbox().getAttribute("aria-describedby")}`)?.textContent).toBe("Company-visible");
    expect(host.textContent).not.toContain("visible to authorized company workspace members");
    checkbox().focus(); await click(checkbox());
    expect(dialog()?.textContent).toContain("Make this file confidential?");
    expect(dialog()?.textContent).toContain("Fictional company document");
    expect(dialog()?.textContent).toContain("Invited signers can still use their private signing links");
    expect(document.activeElement).toBe(button("Cancel"));
    expect(m.save).not.toHaveBeenCalled();
    await click(button("Cancel"));
    expect(dialog()).toBeNull(); expect(checkbox().checked).toBe(false);
    expect(m.save).not.toHaveBeenCalled(); expect(m.read).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(checkbox());
  });
  it("confirms once with the frozen CAS payload, reconciles by read and invalidates company views", async () => {
    const pending = deferred<typeof m.file>(); m.save.mockReturnValueOnce(pending.promise);
    await render(); await click(checkbox());
    const confirm = button("Make confidential");
    await act(async () => { confirm.click(); confirm.click(); });
    expect(m.save).toHaveBeenCalledOnce();
    expect(m.save).toHaveBeenCalledWith({ id: ID, confidential: true, revision: 3, confirmed: true });
    expect(m.mutationOptions).toHaveBeenCalledWith({ retry: false });
    expect(button("Cancel").disabled).toBe(true);
    expect(dialog()?.querySelector('[data-slot="dialog-close"]')).toBeNull();
    expect(m.read).not.toHaveBeenCalled();
    m.file = { ...m.file, confidential: true, revision: 4 };
    await act(async () => pending.resolve(m.file));
    await render();
    expect(dialog()).toBeNull(); expect(checkbox().checked).toBe(true);
    expect(host.querySelector(`p#${checkbox().getAttribute("aria-describedby")}`)?.textContent).toBe("Confidential · Only you");
    expect(host.textContent).not.toContain("only you can view this file in the company workspace");
    expect(host.textContent).toContain("File visibility saved.");
    expect(m.read).toHaveBeenCalledOnce();
    for (const invalidate of invalidations()) expect(invalidate).toHaveBeenCalledOnce();
    expect(m.invalidateDocument).toHaveBeenCalledWith({ id: ID });
    expect(m.invalidatePrivacy).toHaveBeenCalledWith({ id: ID });
    expect(m.savePreference).not.toHaveBeenCalled();
  });
  it("warns explicitly before making all retained copies company-visible", async () => {
    m.file.confidential = true; await render(); await click(checkbox());
    expect(dialog()?.textContent).toContain("Make this file company-visible?");
    expect(dialog()?.textContent).toContain("Other authorized employees will gain access to all originals, drafts, previews and completed copies.");
    expect(m.save).not.toHaveBeenCalled();
    await click(button("Make company-visible")); await render();
    expect(m.save).toHaveBeenCalledWith({ id: ID, confidential: false, revision: 3, confirmed: true });
    expect(checkbox().checked).toBe(false);
  });
  it.each(["loading", "fetching", "error"])("never adopts stale visibility or a stale dialog during query %s", async mode => {
    await render(); await click(checkbox());
    if (mode === "loading") m.fetched = false;
    if (mode === "fetching") m.fetching = true;
    if (mode === "error") m.error = new Error("Synthetic read failure");
    await render();
    expect(dialog()).toBeNull(); expect(checkbox()).toBeNull();
    expect(host.textContent).not.toContain("Company-visible");
    expect(host.textContent).not.toContain("Confidential · Only you");
    expect(m.save).not.toHaveBeenCalled();
  });
  it("makes unavailable Preview controls non-actionable without asserting live privacy", async () => {
    m.file.available = false; m.file.confidential = true;
    await render();
    expect(host.textContent).toContain("Available after this update is published");
    expect(checkbox().disabled).toBe(true); expect(checkbox().checked).toBe(true); expect(dialog()).toBeNull();
    await click(checkbox());
    expect(dialog()).toBeNull();
    expect(host.textContent).not.toContain("Confidential · Only you");
    expect(host.textContent).not.toContain("Company-visible");
    expect(m.save).not.toHaveBeenCalled();
  });
  it.each(["permission", "read-only"])("keeps creator-only control disabled for %s", async mode => {
    if (mode === "permission") m.file.canChange = false;
    else props.readOnly = true;
    await render(); expect(checkbox().disabled).toBe(true);
    await click(checkbox()); expect(dialog()).toBeNull(); expect(m.save).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Only the creator can change file visibility.");
  });
  it.each(["document", "identity", "source", "revision", "authorization"])("retires a frozen confirmation when %s changes", async mode => {
    await render(); await click(checkbox()); const retired = button("Make confidential");
    if (mode === "document") props.id = OTHER;
    if (mode === "identity") props.currentUserId = 99;
    if (mode === "source") props.sourceKey = "replacement-pdf";
    if (mode === "revision") m.file = { ...m.file, revision: 4 };
    if (mode === "authorization") m.file = { ...m.file, canChange: false };
    await render(); expect(dialog()).toBeNull();
    await click(retired); expect(m.save).not.toHaveBeenCalled();
  });
  it("does not retry an uncertain save and requires a canonical read before a new confirmation", async () => {
    m.save.mockRejectedValueOnce(new Error("Synthetic connection lost"));
    await render(); await click(checkbox()); await click(button("Make confidential"));
    expect(m.save).toHaveBeenCalledOnce(); expect(dialog()).toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("The change could not be confirmed");
    expect(host.textContent).not.toContain("File visibility saved.");
    await render();
    if (checkbox()) { expect(checkbox().disabled).toBe(true); await click(checkbox()); }
    expect(m.save).toHaveBeenCalledOnce(); expect(m.read).not.toHaveBeenCalled();
    // The request may have reached the server despite the lost response.
    m.file = { ...m.file, confidential: true, revision: 4 };
    await click(button("Refresh visibility")); await render();
    expect(m.read).toHaveBeenCalledOnce(); expect(m.save).toHaveBeenCalledOnce();
    expect(checkbox().checked).toBe(true);
    expect(host.textContent).not.toContain("File visibility saved.");
    await click(checkbox()); await click(button("Make company-visible"));
    expect(m.save).toHaveBeenLastCalledWith({ id: ID, confidential: false, revision: 4, confirmed: true });
  });
  it("does not claim success when an accepted mutation cannot be reconciled", async () => {
    m.read.mockResolvedValueOnce({ error: new Error("Synthetic canonical read failure") });
    await render(); await click(checkbox()); await click(button("Make confidential"));
    expect(m.save).toHaveBeenCalledOnce(); expect(m.read).toHaveBeenCalledOnce();
    expect(host.textContent).not.toContain("File visibility saved.");
    expect(host.textContent).toContain("Refresh visibility before making another change");
    expect(dialog()).toBeNull();
  });
  it("does not claim a live change when mutation availability is withdrawn", async () => {
    m.save.mockResolvedValueOnce({ ...m.file, available: false });
    await render(); await click(checkbox()); await click(button("Make confidential"));
    expect(host.textContent).not.toContain("File visibility saved.");
    expect(m.read).not.toHaveBeenCalled();
    expect(host.textContent).toContain("The change could not be confirmed");
  });
  it("retains recovery after a source edit but never applies an old response to a new identity", async () => {
    const pending = deferred<typeof m.file>(); m.save.mockReturnValueOnce(pending.promise);
    await render(); await click(checkbox()); await click(button("Make confidential"));
    props.sourceKey = "new-source"; await render(); expect(dialog()).toBeNull();
    await act(async () => pending.reject(new Error("Synthetic uncertain result")));
    expect(host.textContent).toContain("Refresh visibility before making another change");
    props.currentUserId = 88; await render();
    expect(host.textContent).not.toContain("The change could not be confirmed");
    expect(m.save).toHaveBeenCalledOnce();
  });
});

describe("future-only company document preference", () => {
  it("confirms separately without changing existing files or saving name/title", async () => {
    await render(true);
    expect(host.textContent).toContain("Keep new documents confidential");
    expect(host.textContent).toContain("Applies only to new documents you create. Existing files will not change.");
    await click(checkbox());
    expect(dialog()?.textContent).toContain("Existing files will not change.");
    await click(button("Cancel")); expect(m.savePreference).not.toHaveBeenCalled();
    await click(checkbox()); await click(button("Save preference")); await render(true);
    expect(m.savePreference).toHaveBeenCalledOnce();
    expect(m.savePreference).toHaveBeenCalledWith({ confidentialByDefault: true, revision: 8, confirmed: true });
    expect(m.save).not.toHaveBeenCalled(); expect(m.invalidatePreference).toHaveBeenCalledOnce();
    expect(m.invalidateMe).toHaveBeenCalledOnce();
    for (const invalidate of invalidations()) expect(invalidate).not.toHaveBeenCalled();
    expect(checkbox().checked).toBe(true);
  });
  it("also confirms disabling the future default", async () => {
    m.preference.confidentialByDefault = true; await render(true); await click(checkbox());
    expect(dialog()?.textContent).toContain("visible to authorized company workspace members by default");
    expect(dialog()?.textContent).toContain("Existing files will not change.");
    await click(button("Save preference"));
    expect(m.savePreference).toHaveBeenCalledWith({ confidentialByDefault: false, revision: 8, confirmed: true });
  });
  it("keeps unpublished preferences unavailable", async () => {
    m.preference.available = false; await render(true);
    expect(host.textContent).toContain("Available after this update is published");
    expect(checkbox().disabled).toBe(true); await click(checkbox());
    expect(dialog()).toBeNull(); expect(m.savePreference).not.toHaveBeenCalled();
  });
});

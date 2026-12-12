// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompanyAvowHome, type CompanyAvowHomeProps } from "./CompanyAvowHome";

// Every identity, count and document below is synthetic and in memory.
// This component does not use a database, provider, network or auth session.
let host: HTMLDivElement;
let root: Root;
let props: CompanyAvowHomeProps;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  props = {
    name: "Synthetic member",
    stats: {
      totalDocuments: 15,
      drafts: 9,
      awaitingSignatures: 3,
      completed: 2,
      attention: 1,
    },
    recentFiles: [],
    loading: false,
    refreshing: false,
    error: null,
    creating: false,
    createDisabled: false,
    createError: null,
    refreshRequired: false,
    onRefresh: vi.fn(),
    onCreate: vi.fn(),
    onDocuments: vi.fn(),
    onTemplates: vi.fn(),
    onWorkflows: vi.fn(),
    onOpen: vi.fn(),
  };
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
async function render() {
  await act(async () => root.render(<CompanyAvowHome {...props} />));
}
async function click(label: string) {
  const button = Array.from(
    host.querySelectorAll<HTMLButtonElement>("button")
  ).find(node => node.textContent?.includes(label));
  expect(button).toBeDefined();
  await act(async () => button!.click());
}

describe("typed company home", () => {
  it("shows independent server statistics, no completion percentage, and no invented activity", async () => {
    await render();
    expect(
      Array.from(host.querySelectorAll(".company-home__stat strong")).map(
        node => node.textContent
      )
    ).toEqual(["15", "9", "3", "2", "1"]);
    expect(host.textContent).toContain("No company files yet");
    expect(host.textContent).not.toMatch(
      /\d+%|Notifications|Upgrade|Billing|Directory|Sample company/
    );
    expect(props.onCreate).not.toHaveBeenCalled();
    expect(props.onOpen).not.toHaveBeenCalled();
  });
  it("uses concise headings while keeping review and company visibility notices", async () => {
    await render();
    expect(host.querySelector("#company-start-title")?.textContent).toBe("Create document");
    expect(host.querySelector("#company-recent-title")?.textContent).toBe("Recent documents");
    expect(host.textContent).toContain("Review before sending.");
    expect(host.textContent).toContain("Company-visible files are shared; confidential files are visible only to their creator.");
    expect(host.textContent).not.toMatch(
      /YOUR COMPANY WORKSPACE|Prepare your next document|Start something new|Choose how to prepare your draft|native editor|Visible to all verified company users/
    );
  });
  it("routes every primary shortcut through an explicit callback", async () => {
    await render();
    await click("New document");
    await click("Write from scratch");
    await click("Use template");
    await click("Use workflow");
    await click("View awaiting signatures");
    await click("View all documents");
    expect(props.onCreate).toHaveBeenNthCalledWith(1, "upload");
    expect(props.onCreate).toHaveBeenNthCalledWith(2, "write");
    expect(props.onTemplates).toHaveBeenCalledOnce();
    expect(props.onWorkflows).toHaveBeenCalledOnce();
    expect(props.onDocuments).toHaveBeenNthCalledWith(1, "awaitingSignatures");
    expect(props.onDocuments).toHaveBeenNthCalledWith(2);
  });
  it.each([
    ["Company documents", undefined],
    ["Drafts", "drafts"],
    ["Awaiting signatures", "awaitingSignatures"],
    ["Completed documents", "completed"],
    ["Needs attention", "attention"],
  ] as const)("makes the entire %s tile a native keyboard-focusable category button", async (label, category) => {
    await render();
    const tile = host.querySelector<HTMLButtonElement>(`button[aria-label="View ${label.toLowerCase()}"]`)!;
    expect(tile).not.toBeNull();
    expect(tile.classList.contains("company-home__stat")).toBe(true);
    expect(tile.type).toBe("button");
    expect(tile.disabled).toBe(false);
    expect(tile.tabIndex).toBe(0);
    tile.focus();
    expect(document.activeElement).toBe(tile);
    // Native buttons supply Enter/Space activation in the browser. Do not
    // cancel these events or add a second key handler that double-activates.
    for (const key of ["Enter", " "]) {
      expect(tile.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))).toBe(true);
    }
    await act(async () => tile.querySelector("strong")!.click());
    expect(props.onDocuments).toHaveBeenCalledOnce();
    expect(props.onDocuments).toHaveBeenCalledWith(category);
    expect(props.onCreate).not.toHaveBeenCalled();
  });
  it.each(["loading", "error", "missing"] as const)(
    "keeps %s counts unknown rather than zero",
    async state => {
      if (state === "loading") props.loading = true;
      if (state === "error") props.error = "Synthetic query failure";
      if (state === "missing") props.stats = undefined;
      await render();
      expect(
        Array.from(host.querySelectorAll(".company-home__stat strong")).map(
          node => node.textContent
        )
      ).toEqual(["—", "—", "—", "—", "—"]);
      expect(host.textContent).not.toContain("No company files yet");
      expect(host.querySelectorAll(".company-home__file")).toHaveLength(0);
      const tiles = Array.from(host.querySelectorAll<HTMLButtonElement>("button.company-home__stat"));
      expect(tiles).toHaveLength(5);
      for (const tile of tiles) {
        expect(tile.disabled).toBe(false);
        await act(async () => tile.click());
      }
      expect(vi.mocked(props.onDocuments).mock.calls).toEqual([
        [undefined], ["drafts"], ["awaitingSignatures"], ["completed"], ["attention"],
      ]);
      if (state === "error") {
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(
          "Could not load the company overview. Please try again."
        );
        expect(host.textContent).not.toContain("Synthetic query failure");
        await click("Retry overview");
        expect(props.onRefresh).toHaveBeenCalledOnce();
      }
    }
  );
  it("does not expose database statements or parameters in the initial overview error", async () => {
    props.error = "Failed query: start transaction read only params: private-synthetic-value";
    await render();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Please try again.");
    expect(host.textContent).not.toMatch(/Failed query|start transaction|params:|private-synthetic-value/);
    expect(host.querySelectorAll(".company-home__stat strong")[0].textContent).toBe("—");
    await click("Retry overview");
    expect(props.onRefresh).toHaveBeenCalledOnce();
  });
  it("uses a compact overview notice but preserves the full creation recovery message", async () => {
    props.error = "Synthetic overview failure";
    await render();
    expect(host.querySelector('[role="alert"]')?.classList.contains("company-home__error--overview")).toBe(true);
    expect(host.querySelectorAll(".company-home__stat strong")[0].textContent).toBe("—");
    props.createError = "The creation could not be confirmed. Refresh before another change.";
    await render();
    expect(host.querySelector('[role="alert"]')?.classList.contains("company-home__error--overview")).toBe(false);
    expect(host.textContent).toContain("The creation could not be confirmed");
  });
  it("shows true zeros for a loaded empty workspace", async () => {
    props.stats = {
      totalDocuments: 0,
      drafts: 0,
      awaitingSignatures: 0,
      completed: 0,
      attention: 0,
    };
    await render();
    expect(
      Array.from(host.querySelectorAll(".company-home__stat strong")).map(
        node => node.textContent
      )
    ).toEqual(["0", "0", "0", "0", "0"]);
    expect(host.textContent).toContain("No company files yet");
    for (const tile of Array.from(host.querySelectorAll<HTMLButtonElement>("button.company-home__stat"))) {
      expect(tile.disabled).toBe(false);
      await act(async () => tile.click());
    }
    expect(vi.mocked(props.onDocuments).mock.calls).toEqual([
      [undefined], ["drafts"], ["awaitingSignatures"], ["completed"], ["attention"],
    ]);
  });
  it("renders all exact dashboard statuses and opens only the chosen file", async () => {
    const statuses = [
      "draft",
      "preview_ready",
      "awaiting_signatures",
      "completing",
      "completed",
      "declined",
      "voided",
      "expired",
    ] as const;
    props.recentFiles = statuses.map((status, index) => ({
      id: `synthetic-${index}`,
      title: `Synthetic file ${index}`,
      status,
      updatedAt: 1,
      ownerName: "Synthetic sender",
    }));
    await render();
    expect(
      Array.from(host.querySelectorAll(".company-home__status")).map(
        node => node.textContent
      )
    ).toEqual([
      "Draft",
      "Preview ready",
      "Awaiting signatures",
      "Finalizing signed PDF",
      "Completed",
      "Declined",
      "Voided",
      "Expired",
    ]);
    expect(host.querySelectorAll('a[href*="requests/"]')).toHaveLength(0);
    expect(host.textContent).not.toContain("earlier version");
    const open = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Open file: Synthetic file 3"]'
    )!;
    await act(async () => open.click());
    expect(props.onOpen).toHaveBeenCalledWith("synthetic-3");
  });
  it("disables create/open during freshness guards without disabling useful navigation", async () => {
    props.createDisabled = true;
    props.refreshing = true;
    props.recentFiles = [
      {
        id: "synthetic-id",
        title: "Synthetic pending file",
        status: "awaiting_signatures",
        updatedAt: 1,
        ownerName: "Synthetic sender",
      },
    ];
    await render();
    await click("New document");
    await click("Write from scratch");
    await click("Open");
    await click("Use template");
    expect(props.onCreate).not.toHaveBeenCalled();
    expect(props.onOpen).not.toHaveBeenCalled();
    expect(props.onTemplates).toHaveBeenCalledOnce();
  });
  it("never offers Drive without a real integration callback", async () => {
    await render();
    expect(host.textContent).not.toContain("Import from Drive");
    props.onDriveImport = vi.fn();
    await render();
    await click("Import from Drive");
    expect(props.onDriveImport).toHaveBeenCalledOnce();
    expect(props.onCreate).not.toHaveBeenCalled();
  });
});

describe("scoped responsive company layout", () => {
  const css = readFileSync(
    `${process.cwd()}/client/src/components/avowprint/CompanyAvowWorkspace.css`,
    "utf8"
  ).replace(/\s+/g, " ");
  it("provides a real left column on desktop and wrapping horizontal navigation on phones", () => {
    expect(css).toContain("grid-template-columns: 216px minmax(0, 1fr)");
    const mobile = css.slice(
      css.indexOf("@media (max-width: 760px)"),
      css.indexOf("@media (max-width: 360px)")
    );
    expect(mobile).toContain("grid-template-columns: minmax(0, 1fr)");
    expect(mobile).toContain("flex-direction: row; flex-wrap: wrap");
    expect(mobile).toContain("width: auto; min-height: 44px");
    expect(mobile).toContain("flex-wrap: wrap; padding: 16px");
    expect(css).not.toMatch(/min-width:\s*(?:900|1000|1200)px/);
  });
  it("keeps the company shell full-width and flush left without an inherited centered gutter", () => {
    expect(css).toContain(".company-workspace > .avow-app__body { width: 100%; max-width: none; margin: 0; padding: 0; }");
    expect(css).not.toContain("max-width: 1600px");
  });
  it("keeps readable touch controls, visible keyboard focus, dark and forced-color contrast", () => {
    expect(css).toContain(".company-home__stat { display: flex; flex-wrap: nowrap;");
    expect(css).toContain(".company-home__stat > div:last-child { flex: 1; min-width: 0; }");
    expect(css).toContain(".company-home__stat:hover");
    expect(css).toContain("cursor: pointer");
    expect(css).toContain(".company-home button:focus-visible");
    expect(css).toContain(".company-home button { min-height: 44px; }");
    expect(css).toContain(
      ".company-workspace__signout { min-width: 44px; min-height: 44px; }"
    );
    expect(css).toContain("outline: 2px solid #2457dc");
    expect(css).toContain(".dark .company-home__hero");
    expect(css).toContain(".high-contrast .company-home__hero");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).not.toContain(".avow-editor");
    expect(css).not.toContain(".company-avow-intro");
    expect(css).not.toContain("@media print");
  });
});

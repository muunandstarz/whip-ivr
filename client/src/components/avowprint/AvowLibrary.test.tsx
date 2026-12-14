// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvowSummary } from "@shared/avowprint";
import { AvowLibrary } from "./AvowLibrary";

const NOW = 1_800_000_000_000;
const defaults = {
  kind: "total_loss" as const,
  query: "",
  onQuery: vi.fn(),
  onCreate: vi.fn(),
  onOpen: vi.fn(),
  onRetry: vi.fn(),
  creating: false,
  loading: false,
  error: null,
};
function file(id: string, overrides: Partial<AvowSummary> = {}): AvowSummary {
  return {
    id,
    title: `Synthetic ${id}`,
    avowId: `AVOW-${id}`,
    claimNumber: "LOCAL-123",
    status: "draft",
    updatedAt: NOW,
    revision: 9,
    createdAt: NOW - 500,
    kind: "total_loss",
    ...overrides,
  };
}
const completion = {
  id: "signed-request",
  versionNumber: 1,
  completedAt: NOW - 300,
  completedUrl: "/api/avowprint/requests/signed-request/completed",
  auditUrl: "/api/avowprint/requests/signed-request/audit",
};
const latest = {
  id: "latest-request",
  versionNumber: 3,
  status: "active" as const,
  createdAt: NOW - 100,
  expiresAt: NOW + 1000,
  isCurrentVersion: true,
};
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});
async function render(
  props: Partial<React.ComponentProps<typeof AvowLibrary>> = {}
) {
  await act(async () => root.render(<AvowLibrary {...defaults} {...props} />));
}
async function click(text: string) {
  const button = Array.from(host.querySelectorAll("button")).find(
    b => b.textContent === text
  )!;
  expect(button).toBeDefined();
  await act(async () => button.click());
}
const rows = () => Array.from(host.querySelectorAll(".avow-file-row"));

describe.each(["total_loss", "standalone"] as const)("%s sent-file delete guard", kind => {
  it.each<[string, Partial<AvowSummary>]>([
    ["awaiting signatures", { status: "preview_ready", signing: { awaitingSignatures: true, latestRequest: latest } }],
    ["completed current version", { status: "preview_ready", signing: { awaitingSignatures: false, latestRequest: { ...latest, status: "completed" }, latestCompleted: completion } }],
    ["older active request and newer draft", { signing: { awaitingSignatures: true, latestRequest: { ...latest, isCurrentVersion: false } } }],
    ["older completion and newer draft", { signing: { awaitingSignatures: false, latestRequest: { ...latest, status: "completed", isCurrentVersion: false }, latestCompleted: completion } }],
    ["declined request and newer draft", { signing: { awaitingSignatures: false, latestRequest: { ...latest, status: "declined", isCurrentVersion: false } } }],
    ["voided request and newer draft", { signing: { awaitingSignatures: false, latestRequest: { ...latest, status: "voided", isCurrentVersion: false } } }],
    ["finalizing request", { status: "preview_ready", signing: { awaitingSignatures: false, latestRequest: { ...latest, status: "completing" } } }],
    ["completion metadata alone", { signing: { awaitingSignatures: false, latestCompleted: completion } }],
    ["awaiting-signatures flag alone", { signing: { awaitingSignatures: true } }],
    ["completed document status alone", { status: "completed" }],
  ])("omits Delete draft for %s even when canDeleteDraft is true", async (_label, overrides) => {
    const onDeleteDraft = vi.fn();
    await render({ kind, onDeleteDraft, files: [file("protected", { ...overrides, kind, canDeleteDraft: true })] });
    expect(rows()).toHaveLength(1);
    expect(rows()[0].querySelector('[aria-label^="Delete draft:"]')).toBeNull();
    expect(Array.from(rows()[0].querySelectorAll("button")).some(button => button.textContent === "Delete draft")).toBe(false);
    expect(rows()[0].textContent).toContain("Sent-file history is retained; this file cannot be deleted.");
    await act(async () => rows()[0].querySelector<HTMLButtonElement>('[aria-label^="Open file:"]')!.click());
    expect(defaults.onOpen).toHaveBeenCalledWith("protected");
    expect(onDeleteDraft).not.toHaveBeenCalled();
  });

  it.each(["draft", "preview_ready"] as const)("preserves deletion for a genuinely never-sent %s", async status => {
    const onDeleteDraft = vi.fn();
    await render({ kind, onDeleteDraft, files: [file("never-sent", { kind, status, canDeleteDraft: true, signing: { awaitingSignatures: false } })] });
    const trigger = rows()[0].querySelector<HTMLButtonElement>('[aria-label="Delete draft: Synthetic never-sent"]')!;
    expect(trigger).not.toBeNull();
    await act(async () => trigger.click());
    expect(onDeleteDraft).toHaveBeenCalledWith({ id: "never-sent", title: "Synthetic never-sent", revision: 9 }, trigger);
    expect(defaults.onOpen).not.toHaveBeenCalled();
  });

  it("removes a previously rendered draft button when sent metadata arrives with a stale true hint", async () => {
    const onDeleteDraft = vi.fn();
    const draft = file("updated", { kind, canDeleteDraft: true });
    await render({ kind, onDeleteDraft, files: [draft] });
    expect(rows()[0].querySelector('[aria-label^="Delete draft:"]')).not.toBeNull();
    await render({ kind, onDeleteDraft, files: [{ ...draft, signing: { awaitingSignatures: true, latestRequest: latest } }] });
    expect(rows()[0].querySelector('[aria-label^="Delete draft:"]')).toBeNull();
    expect(onDeleteDraft).not.toHaveBeenCalled();
  });
});

describe("Total Loss file library", () => {
  it("preserves the specialist TL library title without repeated setup copy", async () => {
    await render({ files: [] });
    expect(host.querySelector("h1")?.textContent).toBe(
      "Total Loss file library"
    );
    expect(host.textContent).toContain("Settlements, releases and signed packets.");
    expect(host.textContent).not.toContain("complete signing history; never-sent files open setup");
    expect(host.querySelector('a[href="/avowprint"]')).not.toBeNull();
  });
  it("keeps old signed downloads obvious beside an honest newer draft and declined latest request", async () => {
    await render({
      files: [
        file("history", {
          signing: {
            awaitingSignatures: false,
            latestRequest: {
              ...latest,
              status: "declined",
              isCurrentVersion: false,
            },
            latestCompleted: completion,
          },
        }),
      ],
    });
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain("Current draft · not sent");
    expect(rows()[0].textContent).toContain(
      "Latest request · version 3 · Declined"
    );
    expect(rows()[0].textContent).toContain("Completed · version 1");
    const download = host.querySelector<HTMLAnchorElement>(
      'a[href$="/completed"]'
    )!;
    expect(download.textContent).toBe("Download signed PDF");
    expect(download.rel).toBe("noopener noreferrer");
    expect(download.hasAttribute("download")).toBe(true);
    expect(download.hasAttribute("target")).toBe(false);
    expect(host.querySelector('a[href$="/audit"]')?.hasAttribute("download")).toBe(true);
    expect(download.getAttribute("aria-label")).toContain("version 1");
    expect(download.closest("button")).toBeNull();
    expect(host.querySelector("button a, a button")).toBeNull();
    expect(host.querySelector('a[href$="/audit"]')?.textContent).toBe(
      "Audit record"
    );
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="Open file: Synthetic history"]'
        )!
        .click()
    );
    expect(defaults.onOpen).toHaveBeenCalledWith("history");
  });
  it("filters locally and keeps an older completion findable alongside new drafts and active requests", async () => {
    const files = [
      file("draft"),
      file("awaiting", {
        status: "preview_ready",
        signing: { awaitingSignatures: true, latestRequest: latest },
      }),
      file("completed", {
        status: "preview_ready",
        signing: {
          awaitingSignatures: false,
          latestRequest: { ...latest, status: "completed" },
          latestCompleted: completion,
        },
      }),
      file("history", {
        signing: {
          awaitingSignatures: true,
          latestRequest: { ...latest, isCurrentVersion: false },
          latestCompleted: completion,
        },
      }),
    ];
    await render({ files });
    expect(rows()).toHaveLength(4);
    await click("Completed");
    expect(rows()).toHaveLength(2);
    expect(
      rows()
        .map(r => r.textContent)
        .join()
    ).toContain("Synthetic history");
    expect(host.querySelector('[aria-label="Filter files by status"] [aria-pressed="true"]')?.textContent).toBe(
      "Completed"
    );
    await click("Awaiting signatures");
    expect(rows()).toHaveLength(2);
    await click("Drafts");
    expect(rows()).toHaveLength(2);
    expect(rows()[0].textContent).toContain("Synthetic draft");
    expect(rows()[1].textContent).toContain("Synthetic history");
    await click("All");
    expect(rows()).toHaveLength(4);
    expect(defaults.onQuery).not.toHaveBeenCalled();
    expect(defaults.onOpen).not.toHaveBeenCalled();
  });
  it("shows accurate filtered and searched empty states, never a false first-file state on loading or failure", async () => {
    await render({ files: [file("legacy")] });
    await click("Completed");
    expect(host.textContent).toContain("No completed files.");
    expect(host.textContent).toContain("even when a file has a newer draft");
    expect(host.textContent).not.toContain("Your next signature starts here");
    await render({ files: [], query: "no-match" });
    expect(host.textContent).toContain("No completed files match your search.");
    await click("Awaiting signatures");
    expect(host.textContent).toContain(
      "No files awaiting signatures match your search."
    );
    await click("Drafts");
    expect(host.textContent).toContain("No draft files match your search.");
    await click("All");
    expect(host.textContent).toContain("No matching files.");
    await render({ files: [], loading: true });
    expect(host.querySelector('[role="status"]')?.textContent).toContain(
      "Loading your files"
    );
    expect(host.querySelector(".avow-empty")).toBeNull();
    await render({ files: [], error: "Unable to load synthetic files" });
    expect(host.querySelector(".avow-empty")).toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "Unable to load synthetic files"
    );
    await click("Retry");
    expect(defaults.onRetry).toHaveBeenCalledOnce();
  });
  it("handles optional legacy metadata without fabricating signing states or signed links", async () => {
    await render({
      kind: "standalone",
      files: [
        file("legacy-draft"),
        file("legacy-preview", { status: "preview_ready" }),
      ],
    });
    expect(rows()[0].textContent).toContain("Draft");
    expect(rows()[1].textContent).toContain("PDF generated");
    for (const row of rows()) {
      expect(row.textContent).not.toContain("Awaiting signatures");
      expect(row.textContent).not.toContain("Completed");
    }
    expect(host.querySelector('a[href$="/completed"]')).toBeNull();
    await click("Completed");
    expect(rows()).toHaveLength(0);
    await click("Awaiting signatures");
    expect(rows()).toHaveLength(0);
    await click("Drafts");
    expect(rows()).toHaveLength(2);
  });
  it("renders finalizing, declined, voided and expired request status without inventing completed artifacts", async () => {
    for (const [status, label] of [
      ["completing", "Finalizing signed PDF"],
      ["declined", "Declined"],
      ["voided", "Voided"],
      ["active", "Expired"],
    ] as const) {
      await render({
        files: [
          file(status, {
            status: "preview_ready",
            signing: {
              awaitingSignatures: false,
              latestRequest: { ...latest, status, expiresAt: NOW },
            },
          }),
        ],
      });
      expect(rows()[0].textContent).toContain(label);
      expect(rows()[0].textContent).toContain(
        "Current PDF · signing request created"
      );
      expect(rows()[0].textContent).not.toContain("not sent");
      expect(host.querySelector('a[href$="/completed"]')).toBeNull();
    }
  });
  it("refuses unsafe or mismatched optional artifact URLs and explains missing completed bytes", async () => {
    for (const url of [
      "https://unsafe.example/completed",
      "javascript:alert(1)",
      "/api/avowprint/requests/another/completed",
      undefined,
    ]) {
      await render({
        files: [
          file("unsafe", {
            signing: {
              awaitingSignatures: false,
              latestCompleted: {
                ...completion,
                completedUrl: url,
                auditUrl: "https://unsafe.example/audit",
              },
            },
          }),
        ],
      });
      expect(rows()[0].textContent).toContain("Completed · version 1");
      expect(rows()[0].textContent).toContain(
        "Reopen file for completed request details"
      );
      expect(rows()[0].querySelector("a")).toBeNull();
    }
  });
  it("preserves title escaping and original create/search actions", async () => {
    await render({
      creating: true,
      files: [file("escaped", { title: "<script>not code</script>" })],
    });
    expect(host.querySelector("script")).toBeNull();
    expect(host.textContent).toContain("<script>not code</script>");
    const create = Array.from(host.querySelectorAll("button")).find(
      b => b.textContent === "Creating…"
    )!;
    expect(create.disabled).toBe(true);
    await render({ files: [] });
    await click("New Total Loss file");
    expect(defaults.onCreate).toHaveBeenCalledOnce();
    const input = host.querySelector<HTMLInputElement>(
      '[aria-label="Search saved files"]'
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!.call(input, "claim search");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(defaults.onQuery).toHaveBeenCalledWith("claim search");
  });
});

describe("Team completed library scope", () => {
  it.each(["total_loss", "standalone"] as const)("makes shared access prominent and scope explicit in %s", async kind => {
    const onScope = vi.fn();
    await render({ kind, files: [], onScope });
    expect(host.textContent).toContain("Drafts stay private in My files.");
    expect(host.textContent).toContain("Team files shares read-only sent requests");
    expect(host.textContent).toContain("Team completed shares signed PDFs and audit records with native handlers and admins");
    expect(host.textContent).toContain("Company workspace files are excluded.");
    const scope = host.querySelector('[aria-label="File library scope"]')!;
    expect(scope.querySelector('[aria-pressed="true"]')?.textContent).toBe("My files");
    await click("Team completed");
    expect(onScope).toHaveBeenCalledWith("team_completed");
    expect(defaults.onOpen).not.toHaveBeenCalled();
  });
  it.each(["total_loss", "standalone"] as const)("renders all signed versions with owner and downloads but no editable opener in %s", async kind => {
    const files = [1, 2].map(version => file(`request-${version}`, { status: "completed", viewOnly: true, ownerName: "Jasmine", signing: { awaitingSignatures: false, latestCompleted: { ...completion, id: `request-${version}`, versionNumber: version, completedUrl: `/api/avowprint/requests/request-${version}/completed`, auditUrl: `/api/avowprint/requests/request-${version}/audit` } } }));
    await render({ kind, scope: "team_completed", files });
    expect(host.textContent).toContain("Team completed files");
    expect(host.querySelector('[aria-label="Filter files by status"]')).toBeNull();
    expect(rows()).toHaveLength(2);
    for (const [index, row] of Array.from(rows().entries())) {
      expect(row.textContent).toContain("Owner: Jasmine");
      expect(row.textContent).toContain("View only");
      expect(row.textContent).toContain(`Completed · version ${index + 1}`);
      expect(row.textContent).not.toContain("Current draft");
      expect(row.querySelector("button")).toBeNull();
      expect(row.querySelector('a[href$="/completed"]')).not.toBeNull();
      expect(row.querySelector('a[href$="/audit"]')).not.toBeNull();
      await act(async () => (row.firstElementChild as HTMLElement).click());
    }
    expect(defaults.onOpen).not.toHaveBeenCalled();
  });
  it("never opens a view-only row even if returned in My files", async () => {
    await render({ files: [file("readonly", { viewOnly: true, status: "completed", signing: { awaitingSignatures: false, latestCompleted: completion } })] });
    expect(rows()[0].querySelector("button")).toBeNull();
    await act(async () => (rows()[0].firstElementChild as HTMLElement).click());
    expect(defaults.onOpen).not.toHaveBeenCalled();
  });
  it("does not expose cached personal drafts in team scope and gives honest empty/search/loading/error states", async () => {
    await render({ scope: "team_completed", files: [file("personal-draft")] });
    expect(rows()).toHaveLength(0);
    expect(host.textContent).toContain("No team completed files yet");
    await render({ scope: "team_completed", files: [], query: "none" });
    expect(host.textContent).toContain("No team completed files match your search");
    expect(host.querySelector('[aria-label="Search team completed files"]')).not.toBeNull();
    await render({ scope: "team_completed", files: [], loading: true });
    expect(host.textContent).toContain("Loading team completed files");
    expect(host.querySelector(".avow-empty")).toBeNull();
    await render({ scope: "team_completed", files: [], error: "Team query unavailable" });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Team query unavailable");
    expect(host.querySelector(".avow-empty")).toBeNull();
  });
});

describe("simplified native library presentation", () => {
  it("uses the standalone slogan without the repeated introductory workflow", async () => {
    await render({ kind: "standalone", files: [file("clean")] });
    expect(host.querySelector("h1")?.textContent).toBe("AvowPrint");
    expect(host.querySelector("h2")?.textContent).toBe("Big plans. Neat paperwork.");
    expect(host.querySelector(".avow-intro__workflow")).toBeNull();
    expect(host.textContent).not.toContain("From document");
    expect(host.textContent).not.toContain("Linked to a claim, or entirely on its own");
    expect(rows()[0].textContent).not.toContain("AVOW-clean");
    expect(host.querySelector<HTMLInputElement>('[aria-label="Search saved files"]')?.placeholder).toBe("Search title, claim or AvowPrint ID");
  });

  it.each(["total_loss", "standalone"] as const)("keeps %s refresh, deletion and retained downloads labeled with 44px icon targets", async kind => {
    const onDeleteDraft = vi.fn();
    await render({ kind, onDeleteDraft, files: [file("unsent", { canDeleteDraft: true }), file("retained", { signing: { awaitingSignatures: false, latestCompleted: completion } })] });
    const actions = [
      host.querySelector<HTMLElement>('[aria-label="Refresh files"]')!,
      host.querySelector<HTMLElement>('[aria-label="Delete draft: Synthetic unsent"]')!,
      host.querySelector<HTMLElement>('a[href$="/completed"]')!,
      host.querySelector<HTMLElement>('a[href$="/audit"]')!,
    ];
    for (const action of actions) {
      expect(action.title).toBe(action.getAttribute("aria-label"));
      expect(action.classList.contains("h-11")).toBe(true);
      expect(action.classList.contains("w-11")).toBe(true);
      expect(action.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(action.querySelector(".sr-only")?.textContent).toBeTruthy();
    }
    await act(async () => actions[0].click());
    expect(defaults.onRetry).toHaveBeenCalledOnce();
    expect(defaults.onOpen).not.toHaveBeenCalled();
    expect(onDeleteDraft).not.toHaveBeenCalled();
    for (const row of rows()) expect(row.textContent).not.toMatch(/AVOW-/);
  });
});

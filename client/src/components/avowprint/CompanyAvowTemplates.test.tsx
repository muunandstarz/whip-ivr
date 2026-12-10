// @vitest-environment happy-dom
import React, { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceTemplate } from "@shared/avowWorkspaceTemplates";
import type { WorkspaceFolder } from "@shared/avowWorkspaceFolders";

// All tRPC responses are synthetic; no database, mail, signatures, PDFs or network.
const mocks = vi.hoisted(() => ({
  templates: [] as WorkspaceTemplate[],
  folders: [] as WorkspaceFolder[],
  templateError: null as Error | null,
  folderError: null as Error | null,
  fetched: true,
  fetching: false,
  loading: false,
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  use: vi.fn(),
  refreshTemplates: vi.fn(),
  refreshFolders: vi.fn(),
  onOpen: vi.fn(),
  templateQuery: vi.fn(),
  folderQuery: vi.fn(),
  mutationOptions: vi.fn(),
  network: vi.fn(),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    avowWorkspace: {
      templates: {
        useQuery: (...args: unknown[]) => {
          mocks.templateQuery(...args);
          return {
            data: mocks.templates,
            error: mocks.templateError,
            isFetchedAfterMount: mocks.fetched,
            isFetching: mocks.fetching,
            isLoading: mocks.loading,
            refetch: mocks.refreshTemplates,
          };
        },
      },
      folders: {
        useQuery: (...args: unknown[]) => {
          mocks.folderQuery(...args);
          return {
            data: mocks.folders,
            error: mocks.folderError,
            isFetchedAfterMount: mocks.fetched,
            isFetching: mocks.fetching,
            isLoading: mocks.loading,
            refetch: mocks.refreshFolders,
          };
        },
      },
      createTemplate: {
        useMutation: (options: unknown) => {
          mocks.mutationOptions("create", options);
          return { mutateAsync: mocks.create, isPending: false };
        },
      },
      updateTemplate: {
        useMutation: (options: unknown) => {
          mocks.mutationOptions("update", options);
          return { mutateAsync: mocks.update, isPending: false };
        },
      },
      removeTemplate: {
        useMutation: (options: unknown) => {
          mocks.mutationOptions("remove", options);
          return { mutateAsync: mocks.remove, isPending: false };
        },
      },
      useTemplate: {
        useMutation: (options: unknown) => {
          mocks.mutationOptions("use", options);
          return { mutateAsync: mocks.use, isPending: false };
        },
      },
    },
  },
}));
import { CompanyAvowTemplates } from "./CompanyAvowTemplates";

const TEMPLATE_ID = "11111111-1111-4111-8111-111111111111";
const FOLDER_ID = "22222222-2222-4222-8222-222222222222";
const DOCUMENT_ID = "33333333-3333-4333-8333-333333333333";
function sample(patch: Partial<WorkspaceTemplate> = {}): WorkspaceTemplate {
  return {
    id: TEMPLATE_ID,
    name: "Synthetic template",
    title: "Fictional document title",
    body: "First paragraph.\n\nSecond paragraph.",
    ownerUserId: 7,
    revision: 4,
    createdAt: 1,
    updatedAt: 2,
    canManage: true,
    ...patch,
  };
}
function folder(): WorkspaceFolder {
  return {
    id: FOLDER_ID,
    name: "Synthetic shared folder",
    ownerUserId: 9,
    revision: 1,
    createdAt: 1,
    updatedAt: 2,
    documentCount: 0,
    canManage: false,
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
let root: Root;
let container: HTMLDivElement;
let mounted: boolean;
function dialog() {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}
function button(text: string, inside = false) {
  return Array.from(
    (inside ? dialog()! : document).querySelectorAll<HTMLButtonElement>(
      "button"
    )
  ).find(item => item.textContent?.trim() === text)!;
}
function input(label: string) {
  return Array.from(document.querySelectorAll<HTMLInputElement>("input")).find(
    item => item.labels?.[0]?.textContent?.trim() === label
  )!;
}
function textarea() {
  return document.querySelector<HTMLTextAreaElement>("textarea")!;
}
async function render(strict = false) {
  const content = <CompanyAvowTemplates onOpen={mocks.onOpen} />;
  await act(async () =>
    root.render(strict ? <StrictMode>{content}</StrictMode> : content)
  );
}
async function click(text: string, inside = false) {
  await act(async () => button(text, inside).click());
}
async function change(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string
) {
  await act(async () => {
    const prototype =
      element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(
      element,
      value
    );
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function select(value: string) {
  await act(async () => {
    const item = dialog()!.querySelector<HTMLSelectElement>("select")!;
    item.value = value;
    item.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function submitTwice() {
  await act(async () => {
    const form = dialog()!.querySelector("form")!;
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );
  });
}
async function escape() {
  await act(async () =>
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    )
  );
}
async function settle() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}
async function fillNew() {
  await click("New template");
  await change(input("Template name"), "  New fictional template  ");
  await change(input("Document title"), "  New fictional title  ");
  await change(textarea(), "  Own wording.\n\nAnother paragraph.  ");
}
function expectNoMutations() {
  for (const mutation of [mocks.create, mocks.update, mocks.remove, mocks.use])
    expect(mutation).not.toHaveBeenCalled();
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", mocks.network);
  mocks.network.mockRejectedValue(new Error("Unexpected network"));
  mocks.templates = [sample()];
  mocks.folders = [folder()];
  mocks.templateError = null;
  mocks.folderError = null;
  mocks.fetched = true;
  mocks.fetching = false;
  mocks.loading = false;
  mocks.create.mockResolvedValue(sample());
  mocks.update.mockResolvedValue(sample({ revision: 5 }));
  mocks.remove.mockResolvedValue({ success: true });
  mocks.use.mockResolvedValue({ id: DOCUMENT_ID });
  mocks.refreshTemplates.mockImplementation(async () => ({
    data: mocks.templates,
    error: mocks.templateError,
  }));
  mocks.refreshFolders.mockImplementation(async () => ({
    data: mocks.folders,
    error: mocks.folderError,
  }));
  mounted = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  if (mounted) await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  expect(mocks.network).not.toHaveBeenCalled();
});

describe("company templates rendered list and input bounds", () => {
  it("lists templates on a side-effect-free StrictMode mount and explains open company access and copy independence", async () => {
    await render(true);
    expect(container.textContent).toContain(
      "Everyone in the company workspace can view, create and use templates"
    );
    expect(container.textContent).toContain(
      "Later template edits never change existing documents"
    );
    expect(container.textContent).toContain("Synthetic template");
    expect(container.textContent).not.toMatch(
      /invitation required|members only|invited users/i
    );
    expectNoMutations();
    expect(mocks.templateQuery).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ retry: false, refetchOnMount: "always" })
    );
    expect(mocks.folderQuery).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ retry: false })
    );
    for (const name of ["create", "update", "remove", "use"])
      expect(mocks.mutationOptions).toHaveBeenCalledWith(name, {
        retry: false,
      });
  });

  it("searches names, document titles and body text without another API call or mutation", async () => {
    mocks.templates.push(
      sample({
        id: DOCUMENT_ID,
        name: "Different name",
        title: "Other title",
        body: "Unique needle body",
        canManage: false,
      })
    );
    await render();
    await change(input("Search templates"), "  UNIQUE needle  ");
    expect(container.querySelectorAll("article")).toHaveLength(1);
    expect(container.textContent).toContain("Different name");
    await change(input("Search templates"), "fictional DOCUMENT");
    expect(container.querySelectorAll("article")).toHaveLength(1);
    expect(container.textContent).toContain("Synthetic template");
    await change(input("Search templates"), "No matches");
    expect(container.textContent).toContain("No matching templates");
    expect(input("Search templates").maxLength).toBe(256);
    expectNoMutations();
  });

  it("shows New template and Use template to ordinary company users but hides all management controls", async () => {
    mocks.templates = [sample({ canManage: false })];
    await render();
    expect(button("New template").disabled).toBe(false);
    expect(button("Use template").disabled).toBe(false);
    expect(button("Edit template")).toBeUndefined();
    expect(button("Remove template")).toBeUndefined();
    await click("View template");
    expect(button("Edit template", true)).toBeUndefined();
    expect(dialog()!.textContent).toContain("First paragraph.");
    expectNoMutations();
  });

  it("opens an empty create form, labels and bounds its plain-text fields, and restores trigger focus on Cancel", async () => {
    await render();
    const trigger = button("New template");
    await click("New template");
    expect(input("Template name").value).toBe("");
    expect(input("Document title").value).toBe("");
    expect(textarea().value).toBe("");
    expect(document.activeElement).toBe(input("Template name"));
    expect(input("Template name").maxLength).toBe(80);
    expect(input("Document title").maxLength).toBe(256);
    expect(textarea().maxLength).toBe(30_000);
    expect(button("Create template", true).disabled).toBe(true);
    await click("Cancel", true);
    await settle();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expectNoMutations();
  });

  it.each([
    ["Template name", ""],
    ["Template name", "   "],
    ["Template name", "x".repeat(81)],
    ["Document title", ""],
    ["Document title", "x".repeat(257)],
  ])("blocks invalid %s input", async (label, value) => {
    await render();
    await fillNew();
    await change(input(label), value);
    expect(input(label).getAttribute("aria-invalid")).toBe("true");
    expect(button("Create template", true).disabled).toBe(true);
    await submitTwice();
    expectNoMutations();
  });

  it("requires nonblank body and accepts exact maximum boundaries without hidden defaults", async () => {
    await render();
    await fillNew();
    await change(textarea(), "   \n\n");
    expect(button("Create template", true).disabled).toBe(true);
    await change(input("Template name"), "n".repeat(80));
    await change(input("Document title"), "t".repeat(256));
    await change(textarea(), "b".repeat(30_000));
    expect(button("Create template", true).disabled).toBe(false);
    await click("Create template", true);
    expect(mocks.create).toHaveBeenCalledWith({
      name: "n".repeat(80),
      title: "t".repeat(256),
      body: "b".repeat(30_000),
    });
  });

  it("renders literal markup as text in the view dialog and never mounts HTML or contenteditable", async () => {
    const body = "<script>fictional()</script>\n\n<b>Literal wording</b>";
    mocks.templates = [sample({ body })];
    await render();
    await click("View template");
    expect(
      document.querySelector('[aria-label="Template text"]')!.textContent
    ).toContain(body);
    expect(dialog()!.querySelector("script, b, [contenteditable]")).toBeNull();
    expect(document.activeElement).toBe(button("Close template", true));
    await escape();
    expect(dialog()).toBeNull();
    expectNoMutations();
  });

  it.each(["loading", "cached-before-mount", "fetching"])(
    "disables mutations during %s data",
    async mode => {
      mocks.loading = mode === "loading";
      mocks.fetched = mode !== "cached-before-mount";
      mocks.fetching = mode === "fetching";
      await render();
      expect(button("New template").disabled).toBe(true);
      expect(button("Use template").disabled).toBe(true);
      await click("New template");
      await click("Use template");
      expect(dialog()).toBeNull();
      expectNoMutations();
    }
  );
});

describe("template CRUD, revision checks and canonical refresh", () => {
  it("creates only name/title/body, preserves body whitespace, and refreshes the canonical list", async () => {
    await render();
    await fillNew();
    await click("Create template", true);
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.create).toHaveBeenCalledWith({
      name: "New fictional template",
      title: "New fictional title",
      body: "  Own wording.\n\nAnother paragraph.  ",
    });
    expect(mocks.refreshTemplates).toHaveBeenCalledOnce();
    expect(mocks.refreshFolders).toHaveBeenCalledOnce();
    expect(dialog()).toBeNull();
    expect(container.textContent).toContain(
      "Template saved. Existing documents are unchanged."
    );
    expect(mocks.onOpen).not.toHaveBeenCalled();
  });

  it("prefills editing without writes, requires a change and sends the reviewed CAS revision", async () => {
    await render();
    await click("Edit template");
    expect(input("Template name").value).toBe("Synthetic template");
    expect(textarea().value).toBe(sample().body);
    expect(button("Save template", true).disabled).toBe(true);
    expectNoMutations();
    await change(input("Document title"), "  Revised title  ");
    await click("Save template", true);
    expect(mocks.update).toHaveBeenCalledWith({
      id: TEMPLATE_ID,
      revision: 4,
      name: "Synthetic template",
      title: "Revised title",
      body: sample().body,
    });
    expect(mocks.refreshTemplates).toHaveBeenCalledOnce();
    expect(mocks.use).not.toHaveBeenCalled();
  });

  it("confirms removal of the template only, sends CAS and does not optimistically remove its record", async () => {
    const mutation = deferred<unknown>();
    const refresh = deferred<unknown>();
    mocks.remove.mockReturnValueOnce(mutation.promise);
    mocks.refreshTemplates.mockReturnValueOnce(refresh.promise);
    await render();
    await click("Remove template");
    expect(dialog()!.textContent).toContain(
      "Documents already created from it"
    );
    expect(dialog()!.textContent).toContain("signing history");
    expect(document.activeElement).toBe(button("Cancel", true));
    await click("Confirm remove template", true);
    expect(mocks.remove).toHaveBeenCalledWith({ id: TEMPLATE_ID, revision: 4 });
    expect(container.querySelector("article")).not.toBeNull();
    await act(async () => mutation.resolve({ success: true }));
    expect(container.querySelector("article")).not.toBeNull();
    expect(button("New template").disabled).toBe(true);
    await act(async () => {
      mocks.templates = [];
      refresh.resolve({ data: [], error: null });
    });
    await settle();
    expect(container.querySelector("article")).toBeNull();
    expect(container.textContent).toContain(
      "Documents created from it are unchanged"
    );
    expect(document.activeElement).toBe(
      button("Refresh templates and folders")
    );
  });

  it.each(["revision", "capability", "removed", "away-and-back"])(
    "fences a refreshed %s baseline and retains reviewed inputs",
    async mode => {
      await render();
      await click("Edit template");
      await change(input("Document title"), "Reviewed edit");
      const original = sample();
      if (mode === "removed") mocks.templates = [];
      else
        mocks.templates = [
          sample(
            mode === "capability" || mode === "away-and-back"
              ? { canManage: false }
              : { revision: 5 }
          ),
        ];
      await render();
      if (mode === "away-and-back") {
        mocks.templates = [original];
        await render();
      }
      expect(button("Save template", true).disabled).toBe(true);
      expect(input("Document title").value).toBe("Reviewed edit");
      expect(dialog()!.textContent).toContain("This template changed");
      await submitTwice();
      expectNoMutations();
    }
  );

  it("does not fence an unrelated template change, but uses the latest revision after a fresh review", async () => {
    await render();
    await click("Edit template");
    await change(input("Document title"), "Reviewed edit");
    mocks.templates.push(sample({ id: DOCUMENT_ID, revision: 12 }));
    await render();
    expect(button("Save template", true).disabled).toBe(false);
    await click("Cancel", true);
    mocks.templates[0] = sample({ revision: 8 });
    await render();
    await click("Edit template");
    await change(input("Document title"), "Fresh edit");
    await click("Save template", true);
    expect(mocks.update.mock.calls[0][0].revision).toBe(8);
  });

  it("singleflights same-tick create submissions and blocks fields, dismissal and other actions through refresh", async () => {
    const mutation = deferred<unknown>();
    const refresh = deferred<unknown>();
    mocks.create.mockReturnValueOnce(mutation.promise);
    mocks.refreshTemplates.mockReturnValueOnce(refresh.promise);
    await render();
    await fillNew();
    await submitTwice();
    expect(mocks.create).toHaveBeenCalledOnce();
    for (const field of [
      input("Template name"),
      input("Document title"),
      textarea(),
    ])
      expect(field.disabled).toBe(true);
    expect(button("Cancel", true).disabled).toBe(true);
    expect(button("Close")).toBeUndefined();
    const before = input("Template name").value;
    await change(input("Template name"), "Ignored");
    await render();
    expect(input("Template name").value).toBe(before);
    await escape();
    await click("Cancel", true);
    expect(dialog()).not.toBeNull();
    await act(async () =>
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }))
    );
    expect(dialog()).not.toBeNull();
    await act(async () => mutation.resolve(sample()));
    expect(dialog()).toBeNull();
    expect(button("New template").disabled).toBe(true);
    expect(button("Refreshing…").disabled).toBe(true);
    await act(async () =>
      refresh.resolve({ data: mocks.templates, error: null })
    );
    await settle();
    expect(button("New template").disabled).toBe(false);
    expect(mocks.create).toHaveBeenCalledOnce();
  });

  it.each(["rejected", "resolved-error", "missing-data"])(
    "never retries a saved mutation after %s refresh failure",
    async mode => {
      if (mode === "rejected")
        mocks.refreshTemplates.mockRejectedValueOnce(
          new Error("Synthetic load failure")
        );
      else
        mocks.refreshTemplates.mockResolvedValueOnce(
          mode === "resolved-error"
            ? {
                data: mocks.templates,
                error: new Error("Synthetic load failure"),
              }
            : { error: null }
        );
      await render();
      await fillNew();
      await click("Create template", true);
      expect(dialog()).toBeNull();
      expect(container.textContent).toContain("The change was saved");
      expect(button("New template").disabled).toBe(true);
      await click("New template");
      expect(mocks.create).toHaveBeenCalledOnce();
      await click("Refresh templates and folders");
      expect(button("New template").disabled).toBe(false);
      expect(mocks.create).toHaveBeenCalledOnce();
    }
  );

  it("retains failed update wording and requires canonical reconciliation instead of a blind retry", async () => {
    mocks.update.mockRejectedValueOnce(
      new Error("Synthetic revision conflict")
    );
    await render();
    await click("Edit template");
    await change(textarea(), "Retained edited wording");
    await click("Save template", true);
    expect(dialog()!.textContent).toContain("could not be confirmed");
    expect(textarea().value).toBe("Retained edited wording");
    expect(button("Save template", true).disabled).toBe(true);
    await submitTwice();
    expect(mocks.update).toHaveBeenCalledOnce();
    await click("Refresh templates and folders", true);
    expect(dialog()).toBeNull();
    expect(mocks.update).toHaveBeenCalledOnce();
  });
});

describe("template use creates one independent native draft", () => {
  it("opens a review without writing, then immediately opens the returned new document with an exact minimal payload", async () => {
    mocks.templates = [sample({ canManage: false })];
    const mutation = deferred<{ id: string }>();
    mocks.use.mockReturnValueOnce(mutation.promise);
    await render();
    await click("Use template");
    expectNoMutations();
    expect(dialog()!.textContent).toContain(
      "No recipients, signatures or request history are copied"
    );
    expect(dialog()!.querySelector<HTMLSelectElement>("select")!.value).toBe(
      ""
    );
    expect(document.activeElement).toBe(button("Cancel", true));
    await submitTwice();
    expect(mocks.use).toHaveBeenCalledOnce();
    expect(mocks.use).toHaveBeenCalledWith({ id: TEMPLATE_ID, revision: 4 });
    expect(button("Cancel", true).disabled).toBe(true);
    expect(dialog()!.querySelector<HTMLSelectElement>("select")!.disabled).toBe(
      true
    );
    await escape();
    expect(dialog()).not.toBeNull();
    await act(async () => mutation.resolve({ id: DOCUMENT_ID }));
    expect(mocks.onOpen).toHaveBeenCalledOnce();
    expect(mocks.onOpen).toHaveBeenCalledWith(DOCUMENT_ID);
    expect(mocks.refreshTemplates).not.toHaveBeenCalled();
    expect(mocks.refreshFolders).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it("passes the selected shared folder UUID only and never copies body, recipients or other template metadata in the use request", async () => {
    await render();
    await click("Use template");
    await select(FOLDER_ID);
    await click("Create document", true);
    expect(mocks.use).toHaveBeenCalledWith({
      id: TEMPLATE_ID,
      revision: 4,
      folderId: FOLDER_ID,
    });
    expect(mocks.onOpen).toHaveBeenCalledWith(DOCUMENT_ID);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("blocks use after the reviewed template changes, including when its name remains unchanged", async () => {
    await render();
    await click("Use template");
    mocks.templates = [
      sample({ body: "Changed canonical wording", revision: 5 }),
    ];
    await render();
    expect(button("Create document", true).disabled).toBe(true);
    expect(dialog()!.textContent).toContain("First paragraph.");
    await submitTwice();
    expectNoMutations();
  });

  it("blocks a removed destination folder instead of silently placing the new draft elsewhere", async () => {
    await render();
    await click("Use template");
    await select(FOLDER_ID);
    mocks.folders = [];
    await render();
    expect(button("Create document", true).disabled).toBe(true);
    expect(dialog()!.textContent).toContain(
      "selected folder is no longer available"
    );
    await submitTwice();
    expectNoMutations();
  });

  it("requires successful canonical refresh after uncertain creation and warns to check Files for an existing draft", async () => {
    mocks.use.mockRejectedValueOnce(new Error("Synthetic transport timeout"));
    await render();
    await click("Use template");
    await click("Create document", true);
    expect(dialog()!.textContent).toContain(
      "A draft may already exist; check Files"
    );
    expect(dialog()!.textContent).toContain(
      "Refresh does not retry the operation"
    );
    expect(button("Create document", true).disabled).toBe(true);
    await submitTwice();
    expect(mocks.use).toHaveBeenCalledOnce();
    expect(mocks.onOpen).not.toHaveBeenCalled();
    mocks.refreshFolders.mockResolvedValueOnce({
      data: mocks.folders,
      error: new Error("Synthetic refresh failure"),
    });
    await click("Refresh templates and folders", true);
    expect(button("Create document", true).disabled).toBe(true);
    expect(dialog()).not.toBeNull();
    await click("Refresh templates and folders", true);
    expect(dialog()).toBeNull();
    expect(mocks.use).toHaveBeenCalledOnce();
    expect(button("Use template").disabled).toBe(false);
  });

  it.each(["template", "folder"])(
    "fences a %s query error until an explicit canonical refresh, even if cached data later looks healthy",
    async kind => {
      if (kind === "template")
        mocks.templateError = new Error("Synthetic initial query error");
      else mocks.folderError = new Error("Synthetic folder error");
      await render();
      expect(button("New template").disabled).toBe(true);
      if (kind === "template") expect(button("Use template")).toBeUndefined();
      else expect(button("Use template").disabled).toBe(true);
      mocks.templateError = null;
      mocks.folderError = null;
      await render();
      expect(button("New template").disabled).toBe(true);
      await click("Refresh templates and folders");
      expect(button("New template").disabled).toBe(false);
      expectNoMutations();
    }
  );

  it.each(["success", "failure"])(
    "ignores late use %s after unmount without opening a different page or starting refresh",
    async mode => {
      const mutation = deferred<{ id: string }>();
      mocks.use.mockReturnValueOnce(mutation.promise);
      await render();
      await click("Use template");
      await click("Create document", true);
      await act(async () => root.unmount());
      mounted = false;
      await act(async () => {
        if (mode === "success") mutation.resolve({ id: DOCUMENT_ID });
        else mutation.reject(new Error("Late synthetic failure"));
      });
      expect(mocks.onOpen).not.toHaveBeenCalled();
      expect(mocks.refreshTemplates).not.toHaveBeenCalled();
    }
  );
});

describe("template recovery and dialog focus regressions", () => {
  it("keeps an uncertain remove visible and blocks all other mutations even after the dialog is cancelled", async () => {
    mocks.remove.mockRejectedValueOnce(new Error("Synthetic remove timeout"));
    await render();
    await click("Remove template");
    await click("Confirm remove template", true);
    expect(container.querySelector("article")).not.toBeNull();
    expect(dialog()!.textContent).toContain(
      "template change could not be confirmed"
    );
    expect(button("Confirm remove template", true).disabled).toBe(true);
    await submitTwice();
    expect(mocks.remove).toHaveBeenCalledOnce();
    await click("Cancel", true);
    expect(dialog()).toBeNull();
    for (const label of [
      "New template",
      "Use template",
      "Edit template",
      "Remove template",
    ])
      expect(button(label).disabled).toBe(true);
    await click("Refresh templates and folders");
    expect(button("New template").disabled).toBe(false);
    expect(container.querySelector("article")).not.toBeNull();
    expect(mocks.remove).toHaveBeenCalledOnce();
  });

  it("restores the original list trigger after switching from viewing to using a template", async () => {
    await render();
    const trigger = button("View template");
    await click("View template");
    await click("Use template", true);
    expect(dialog()!.textContent).toContain("Create document from template");
    await click("Cancel", true);
    await settle();
    expect(document.activeElement).toBe(trigger);
    expectNoMutations();
  });

  it("singleflights explicit canonical refreshes and keeps mutations blocked until both queries settle", async () => {
    const templates = deferred<unknown>();
    const folders = deferred<unknown>();
    mocks.refreshTemplates.mockReturnValueOnce(templates.promise);
    mocks.refreshFolders.mockReturnValueOnce(folders.promise);
    await render();
    await act(async () => {
      const refresh = button("Refresh templates and folders");
      refresh.click();
      refresh.click();
    });
    expect(mocks.refreshTemplates).toHaveBeenCalledOnce();
    expect(mocks.refreshFolders).toHaveBeenCalledOnce();
    expect(button("New template").disabled).toBe(true);
    await act(async () =>
      templates.resolve({ data: mocks.templates, error: null })
    );
    expect(button("New template").disabled).toBe(true);
    await act(async () =>
      folders.resolve({ data: mocks.folders, error: null })
    );
    expect(button("New template").disabled).toBe(false);
    expectNoMutations();
  });
});

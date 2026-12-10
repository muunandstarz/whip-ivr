// @vitest-environment happy-dom
import React, { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceWorkflow } from "@shared/avowWorkspaceWorkflows";
import type { WorkspaceFolder } from "@shared/avowWorkspaceFolders";

// All tRPC responses are synthetic; no database, mail, signatures, PDFs or network.
const mocks = vi.hoisted(() => ({
  workflows: [] as WorkspaceWorkflow[],
  folders: [] as WorkspaceFolder[],
  workflowError: null as Error | null,
  folderError: null as Error | null,
  fetched: true,
  fetching: false,
  loading: false,
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  use: vi.fn(),
  refreshWorkflows: vi.fn(),
  refreshFolders: vi.fn(),
  onOpen: vi.fn(),
  workflowQuery: vi.fn(),
  folderQuery: vi.fn(),
  mutationOptions: vi.fn(),
  network: vi.fn(),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    avowWorkspace: {
      workflows: {
        useQuery: (...args: unknown[]) => {
          mocks.workflowQuery(...args);
          return {
            data: mocks.workflows,
            error: mocks.workflowError,
            isFetchedAfterMount: mocks.fetched,
            isFetching: mocks.fetching,
            isLoading: mocks.loading,
            refetch: mocks.refreshWorkflows,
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
      createWorkflow: {
        useMutation: (options: unknown) => {
          mocks.mutationOptions("create", options);
          return { mutateAsync: mocks.create, isPending: false };
        },
      },
      updateWorkflow: {
        useMutation: (options: unknown) => {
          mocks.mutationOptions("update", options);
          return { mutateAsync: mocks.update, isPending: false };
        },
      },
      removeWorkflow: {
        useMutation: (options: unknown) => {
          mocks.mutationOptions("remove", options);
          return { mutateAsync: mocks.remove, isPending: false };
        },
      },
      useWorkflow: {
        useMutation: (options: unknown) => {
          mocks.mutationOptions("use", options);
          return { mutateAsync: mocks.use, isPending: false };
        },
      },
    },
  },
}));
import { CompanyAvowWorkflows } from "./CompanyAvowWorkflows";

const WORKFLOW_ID = "11111111-1111-4111-8111-111111111111";
const FOLDER_ID = "22222222-2222-4222-8222-222222222222";
const DOCUMENT_ID = "33333333-3333-4333-8333-333333333333";
function sample(patch: Partial<WorkspaceWorkflow> = {}): WorkspaceWorkflow {
  return {
    id: WORKFLOW_ID,
    name: "Synthetic workflow",
    title: "Fictional document title",
    body: "First paragraph.\n\nSecond paragraph.",
    steps: [{ id: "source-step", label: "Evidence", required: true }],
    roles: [{ id: "signer-role", label: "Customer", role: "signer", order: 1 }],
    routing: "sequential",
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
  const content = <CompanyAvowWorkflows onOpen={mocks.onOpen} />;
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
    await new Promise(resolve => setTimeout(resolve, 20));
  });
}
async function fillNew() {
  await click("New workflow");
  await change(input("Workflow name"), "  New fictional workflow  ");
  await change(input("Document title"), "  New fictional title  ");
  await change(textarea(), "  Own wording.\n\nAnother paragraph.  ");
  await change(input("Attachment step 1 label"), "  Evidence  ");
  await change(input("Role 1 label"), "  Customer  ");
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
  mocks.workflows = [sample()];
  mocks.folders = [folder()];
  mocks.workflowError = null;
  mocks.folderError = null;
  mocks.fetched = true;
  mocks.fetching = false;
  mocks.loading = false;
  mocks.create.mockResolvedValue(sample());
  mocks.update.mockResolvedValue(sample({ revision: 5 }));
  mocks.remove.mockResolvedValue({ success: true });
  mocks.use.mockResolvedValue({ id: DOCUMENT_ID });
  mocks.refreshWorkflows.mockImplementation(async () => ({
    data: mocks.workflows,
    error: mocks.workflowError,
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

describe("company workflows rendered list and input bounds", () => {
  it("lists workflows on a side-effect-free StrictMode mount and explains open company access and copy independence", async () => {
    await render(true);
    expect(container.textContent).toContain(
      "Everyone in the company workspace can view, create and use workflows"
    );
    expect(container.textContent).toContain(
      "Later workflow edits never change existing documents"
    );
    expect(container.textContent).toContain("Synthetic workflow");
    expect(container.textContent).not.toMatch(
      /invitation required|members only|invited users/i
    );
    expectNoMutations();
    expect(mocks.workflowQuery).toHaveBeenCalledWith(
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
    mocks.workflows.push(
      sample({
        id: DOCUMENT_ID,
        name: "Different name",
        title: "Other title",
        body: "Unique needle body",
        canManage: false,
      })
    );
    await render();
    await change(input("Search workflows"), "  UNIQUE needle  ");
    expect(container.querySelectorAll("article")).toHaveLength(1);
    expect(container.textContent).toContain("Different name");
    await change(input("Search workflows"), "fictional DOCUMENT");
    expect(container.querySelectorAll("article")).toHaveLength(1);
    expect(container.textContent).toContain("Synthetic workflow");
    await change(input("Search workflows"), "No matches");
    expect(container.textContent).toContain("No matching workflows");
    expect(input("Search workflows").maxLength).toBe(256);
    expectNoMutations();
  });

  it("shows New workflow and Use workflow to ordinary company users but hides all management controls", async () => {
    mocks.workflows = [sample({ canManage: false })];
    await render();
    expect(button("New workflow").disabled).toBe(false);
    expect(button("Use workflow").disabled).toBe(false);
    expect(button("Edit workflow")).toBeUndefined();
    expect(button("Remove workflow")).toBeUndefined();
    await click("View workflow");
    expect(button("Edit workflow", true)).toBeUndefined();
    expect(dialog()!.textContent).toContain("First paragraph.");
    expectNoMutations();
  });

  it("opens an empty create form, labels and bounds its plain-text fields, and restores trigger focus on Cancel", async () => {
    await render();
    const trigger = button("New workflow");
    await click("New workflow");
    expect(input("Workflow name").value).toBe("");
    expect(input("Document title").value).toBe("");
    expect(textarea().value).toBe("");
    expect(document.activeElement).toBe(input("Workflow name"));
    expect(input("Workflow name").maxLength).toBe(80);
    expect(input("Document title").maxLength).toBe(256);
    expect(textarea().maxLength).toBe(30_000);
    expect(button("Create workflow", true).disabled).toBe(true);
    await click("Cancel", true);
    await settle();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expectNoMutations();
  });

  it.each([
    ["Workflow name", ""],
    ["Workflow name", "   "],
    ["Workflow name", "x".repeat(81)],
    ["Document title", ""],
    ["Document title", "x".repeat(257)],
  ])("blocks invalid %s input", async (label, value) => {
    await render();
    await fillNew();
    await change(input(label), value);
    expect(input(label).getAttribute("aria-invalid")).toBe("true");
    expect(button("Create workflow", true).disabled).toBe(true);
    await submitTwice();
    expectNoMutations();
  });

  it("allows a blank optional cover and accepts exact maximum boundaries without hidden defaults", async () => {
    await render();
    await fillNew();
    await change(textarea(), "");
    expect(button("Create workflow", true).disabled).toBe(false);
    await change(input("Workflow name"), "n".repeat(80));
    await change(input("Document title"), "t".repeat(256));
    await change(textarea(), "b".repeat(30_000));
    expect(button("Create workflow", true).disabled).toBe(false);
    await click("Create workflow", true);
    expect(mocks.create).toHaveBeenCalledWith({
      name: "n".repeat(80),
      title: "t".repeat(256),
      body: "b".repeat(30_000),
      steps: [{ id: expect.any(String), label: "Evidence", required: true }],
      roles: [
        { id: expect.any(String), label: "Customer", role: "signer", order: 1 },
      ],
      routing: "sequential",
    });
  });

  it("renders literal markup as text in the view dialog and never mounts HTML or contenteditable", async () => {
    const body = "<script>fictional()</script>\n\n<b>Literal wording</b>";
    mocks.workflows = [sample({ body })];
    await render();
    await click("View workflow");
    expect(
      document.querySelector('[aria-label="Workflow details"]')!.textContent
    ).toContain(body);
    expect(dialog()!.querySelector("script, b, [contenteditable]")).toBeNull();
    expect(document.activeElement).toBe(button("Close workflow", true));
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
      expect(button("New workflow").disabled).toBe(true);
      expect(button("Use workflow").disabled).toBe(true);
      await click("New workflow");
      await click("Use workflow");
      expect(dialog()).toBeNull();
      expectNoMutations();
    }
  );
});

describe("workflow CRUD, revision checks and canonical refresh", () => {
  it("creates only name/title/body, preserves body whitespace, and refreshes the canonical list", async () => {
    await render();
    await fillNew();
    await click("Create workflow", true);
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.create).toHaveBeenCalledWith({
      name: "New fictional workflow",
      title: "New fictional title",
      body: "  Own wording.\n\nAnother paragraph.  ",
      steps: [{ id: expect.any(String), label: "Evidence", required: true }],
      roles: [
        { id: expect.any(String), label: "Customer", role: "signer", order: 1 },
      ],
      routing: "sequential",
    });
    expect(mocks.refreshWorkflows).toHaveBeenCalledOnce();
    expect(mocks.refreshFolders).toHaveBeenCalledOnce();
    expect(dialog()).toBeNull();
    expect(container.textContent).toContain(
      "Workflow saved. Existing documents are unchanged."
    );
    expect(mocks.onOpen).not.toHaveBeenCalled();
  });

  it("prefills editing without writes, requires a change and sends the reviewed CAS revision", async () => {
    await render();
    await click("Edit workflow");
    expect(input("Workflow name").value).toBe("Synthetic workflow");
    expect(textarea().value).toBe(sample().body);
    expect(button("Save workflow", true).disabled).toBe(true);
    expectNoMutations();
    await change(input("Document title"), "  Revised title  ");
    await click("Save workflow", true);
    expect(mocks.update).toHaveBeenCalledWith({
      id: WORKFLOW_ID,
      revision: 4,
      name: "Synthetic workflow",
      title: "Revised title",
      body: sample().body,
      steps: sample().steps,
      roles: sample().roles,
      routing: "sequential",
    });
    expect(mocks.refreshWorkflows).toHaveBeenCalledOnce();
    expect(mocks.use).not.toHaveBeenCalled();
  });

  it("confirms removal of the workflow only, sends CAS and does not optimistically remove its record", async () => {
    const mutation = deferred<unknown>();
    const refresh = deferred<unknown>();
    mocks.remove.mockReturnValueOnce(mutation.promise);
    mocks.refreshWorkflows.mockReturnValueOnce(refresh.promise);
    await render();
    await click("Remove workflow");
    expect(dialog()!.textContent).toContain(
      "Documents already created from it"
    );
    expect(dialog()!.textContent).toContain("signing history");
    expect(document.activeElement).toBe(button("Cancel", true));
    await click("Confirm remove workflow", true);
    expect(mocks.remove).toHaveBeenCalledWith({ id: WORKFLOW_ID, revision: 4 });
    expect(container.querySelector("article")).not.toBeNull();
    await act(async () => mutation.resolve({ success: true }));
    expect(container.querySelector("article")).not.toBeNull();
    expect(button("New workflow").disabled).toBe(true);
    await act(async () => {
      mocks.workflows = [];
      refresh.resolve({ data: [], error: null });
    });
    await settle();
    expect(container.querySelector("article")).toBeNull();
    expect(container.textContent).toContain(
      "Documents created from it are unchanged"
    );
    expect(document.activeElement).toBe(
      button("Refresh workflows and folders")
    );
  });

  it.each(["revision", "capability", "removed", "away-and-back"])(
    "fences a refreshed %s baseline and retains reviewed inputs",
    async mode => {
      await render();
      await click("Edit workflow");
      await change(input("Document title"), "Reviewed edit");
      const original = sample();
      if (mode === "removed") mocks.workflows = [];
      else
        mocks.workflows = [
          sample(
            mode === "capability" || mode === "away-and-back"
              ? { canManage: false }
              : { revision: 5 }
          ),
        ];
      await render();
      if (mode === "away-and-back") {
        mocks.workflows = [original];
        await render();
      }
      expect(button("Save workflow", true).disabled).toBe(true);
      expect(input("Document title").value).toBe("Reviewed edit");
      expect(dialog()!.textContent).toContain("This workflow changed");
      await submitTwice();
      expectNoMutations();
    }
  );

  it("does not fence an unrelated workflow change, but uses the latest revision after a fresh review", async () => {
    await render();
    await click("Edit workflow");
    await change(input("Document title"), "Reviewed edit");
    mocks.workflows.push(sample({ id: DOCUMENT_ID, revision: 12 }));
    await render();
    expect(button("Save workflow", true).disabled).toBe(false);
    await click("Cancel", true);
    mocks.workflows[0] = sample({ revision: 8 });
    await render();
    await click("Edit workflow");
    await change(input("Document title"), "Fresh edit");
    await click("Save workflow", true);
    expect(mocks.update.mock.calls[0][0].revision).toBe(8);
  });

  it("singleflights same-tick create submissions and blocks fields, dismissal and other actions through refresh", async () => {
    const mutation = deferred<unknown>();
    const refresh = deferred<unknown>();
    mocks.create.mockReturnValueOnce(mutation.promise);
    mocks.refreshWorkflows.mockReturnValueOnce(refresh.promise);
    await render();
    await fillNew();
    await submitTwice();
    expect(mocks.create).toHaveBeenCalledOnce();
    for (const field of [
      input("Workflow name"),
      input("Document title"),
      textarea(),
    ])
      expect(field.disabled).toBe(true);
    expect(button("Cancel", true).disabled).toBe(true);
    expect(button("Close")).toBeUndefined();
    const before = input("Workflow name").value;
    await change(input("Workflow name"), "Ignored");
    await render();
    expect(input("Workflow name").value).toBe(before);
    await escape();
    await click("Cancel", true);
    expect(dialog()).not.toBeNull();
    await act(async () =>
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }))
    );
    expect(dialog()).not.toBeNull();
    await act(async () => mutation.resolve(sample()));
    expect(dialog()).toBeNull();
    expect(button("New workflow").disabled).toBe(true);
    expect(button("Refreshing…").disabled).toBe(true);
    await act(async () =>
      refresh.resolve({ data: mocks.workflows, error: null })
    );
    await settle();
    expect(button("New workflow").disabled).toBe(false);
    expect(mocks.create).toHaveBeenCalledOnce();
  });

  it.each(["rejected", "resolved-error", "missing-data"])(
    "never retries a saved mutation after %s refresh failure",
    async mode => {
      if (mode === "rejected")
        mocks.refreshWorkflows.mockRejectedValueOnce(
          new Error("Synthetic load failure")
        );
      else
        mocks.refreshWorkflows.mockResolvedValueOnce(
          mode === "resolved-error"
            ? {
                data: mocks.workflows,
                error: new Error("Synthetic load failure"),
              }
            : { error: null }
        );
      await render();
      await fillNew();
      await click("Create workflow", true);
      expect(dialog()).toBeNull();
      expect(container.textContent).toContain("The change was saved");
      expect(button("New workflow").disabled).toBe(true);
      await click("New workflow");
      expect(mocks.create).toHaveBeenCalledOnce();
      await click("Refresh workflows and folders");
      expect(button("New workflow").disabled).toBe(false);
      expect(mocks.create).toHaveBeenCalledOnce();
    }
  );

  it("retains failed update wording and requires canonical reconciliation instead of a blind retry", async () => {
    mocks.update.mockRejectedValueOnce(
      new Error("Synthetic revision conflict")
    );
    await render();
    await click("Edit workflow");
    await change(textarea(), "Retained edited wording");
    await click("Save workflow", true);
    expect(dialog()!.textContent).toContain("could not be confirmed");
    expect(textarea().value).toBe("Retained edited wording");
    expect(button("Save workflow", true).disabled).toBe(true);
    await submitTwice();
    expect(mocks.update).toHaveBeenCalledOnce();
    await click("Refresh workflows and folders", true);
    expect(dialog()).toBeNull();
    expect(mocks.update).toHaveBeenCalledOnce();
  });
});

describe("workflow use creates one independent native draft", () => {
  it("opens a review without writing, then immediately opens the returned new document with an exact minimal payload", async () => {
    mocks.workflows = [sample({ canManage: false })];
    const mutation = deferred<{ id: string }>();
    mocks.use.mockReturnValueOnce(mutation.promise);
    await render();
    await click("Use workflow");
    expectNoMutations();
    expect(dialog()!.textContent).toContain(
      "no recipients, signatures or request history are copied"
    );
    expect(dialog()!.querySelector<HTMLSelectElement>("select")!.value).toBe(
      ""
    );
    expect(document.activeElement).toBe(button("Cancel", true));
    await submitTwice();
    expect(mocks.use).toHaveBeenCalledOnce();
    expect(mocks.use).toHaveBeenCalledWith({ id: WORKFLOW_ID, revision: 4 });
    expect(button("Cancel", true).disabled).toBe(true);
    expect(dialog()!.querySelector<HTMLSelectElement>("select")!.disabled).toBe(
      true
    );
    await escape();
    expect(dialog()).not.toBeNull();
    await act(async () => mutation.resolve({ id: DOCUMENT_ID }));
    expect(mocks.onOpen).toHaveBeenCalledOnce();
    expect(mocks.onOpen).toHaveBeenCalledWith(DOCUMENT_ID);
    expect(mocks.refreshWorkflows).not.toHaveBeenCalled();
    expect(mocks.refreshFolders).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it("passes the selected shared folder UUID only and never copies body, recipients or other workflow metadata in the use request", async () => {
    await render();
    await click("Use workflow");
    await select(FOLDER_ID);
    await click("Create document", true);
    expect(mocks.use).toHaveBeenCalledWith({
      id: WORKFLOW_ID,
      revision: 4,
      folderId: FOLDER_ID,
    });
    expect(mocks.onOpen).toHaveBeenCalledWith(DOCUMENT_ID);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("blocks use after the reviewed workflow changes, including when its name remains unchanged", async () => {
    await render();
    await click("Use workflow");
    mocks.workflows = [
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
    await click("Use workflow");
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
    await click("Use workflow");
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
    await click("Refresh workflows and folders", true);
    expect(button("Create document", true).disabled).toBe(true);
    expect(dialog()).not.toBeNull();
    await click("Refresh workflows and folders", true);
    expect(dialog()).toBeNull();
    expect(mocks.use).toHaveBeenCalledOnce();
    expect(button("Use workflow").disabled).toBe(false);
  });

  it.each(["workflow", "folder"])(
    "fences a %s query error until an explicit canonical refresh, even if cached data later looks healthy",
    async kind => {
      if (kind === "workflow")
        mocks.workflowError = new Error("Synthetic initial query error");
      else mocks.folderError = new Error("Synthetic folder error");
      await render();
      expect(button("New workflow").disabled).toBe(true);
      if (kind === "workflow") expect(button("Use workflow")).toBeUndefined();
      else expect(button("Use workflow").disabled).toBe(true);
      mocks.workflowError = null;
      mocks.folderError = null;
      await render();
      expect(button("New workflow").disabled).toBe(true);
      await click("Refresh workflows and folders");
      expect(button("New workflow").disabled).toBe(false);
      expectNoMutations();
    }
  );

  it.each(["success", "failure"])(
    "ignores late use %s after unmount without opening a different page or starting refresh",
    async mode => {
      const mutation = deferred<{ id: string }>();
      mocks.use.mockReturnValueOnce(mutation.promise);
      await render();
      await click("Use workflow");
      await click("Create document", true);
      await act(async () => root.unmount());
      mounted = false;
      await act(async () => {
        if (mode === "success") mutation.resolve({ id: DOCUMENT_ID });
        else mutation.reject(new Error("Late synthetic failure"));
      });
      expect(mocks.onOpen).not.toHaveBeenCalled();
      expect(mocks.refreshWorkflows).not.toHaveBeenCalled();
    }
  );
});

describe("workflow recovery and dialog focus regressions", () => {
  it("keeps an uncertain remove visible and blocks all other mutations even after the dialog is cancelled", async () => {
    mocks.remove.mockRejectedValueOnce(new Error("Synthetic remove timeout"));
    await render();
    await click("Remove workflow");
    await click("Confirm remove workflow", true);
    expect(container.querySelector("article")).not.toBeNull();
    expect(dialog()!.textContent).toContain(
      "workflow change could not be confirmed"
    );
    expect(button("Confirm remove workflow", true).disabled).toBe(true);
    await submitTwice();
    expect(mocks.remove).toHaveBeenCalledOnce();
    await click("Cancel", true);
    expect(dialog()).toBeNull();
    for (const label of [
      "New workflow",
      "Use workflow",
      "Edit workflow",
      "Remove workflow",
    ])
      expect(button(label).disabled).toBe(true);
    await click("Refresh workflows and folders");
    expect(button("New workflow").disabled).toBe(false);
    expect(container.querySelector("article")).not.toBeNull();
    expect(mocks.remove).toHaveBeenCalledOnce();
  });

  it("restores the original list trigger after switching from viewing to using a workflow", async () => {
    await render();
    const trigger = button("View workflow");
    await click("View workflow");
    await click("Use workflow", true);
    expect(dialog()!.textContent).toContain("Create document from workflow");
    await click("Cancel", true);
    await settle();
    expect(document.activeElement).toBe(trigger);
    expectNoMutations();
  });

  it("singleflights explicit canonical refreshes and keeps mutations blocked until both queries settle", async () => {
    const workflows = deferred<unknown>();
    const folders = deferred<unknown>();
    mocks.refreshWorkflows.mockReturnValueOnce(workflows.promise);
    mocks.refreshFolders.mockReturnValueOnce(folders.promise);
    await render();
    await act(async () => {
      const refresh = button("Refresh workflows and folders");
      refresh.click();
      refresh.click();
    });
    expect(mocks.refreshWorkflows).toHaveBeenCalledOnce();
    expect(mocks.refreshFolders).toHaveBeenCalledOnce();
    expect(button("New workflow").disabled).toBe(true);
    await act(async () =>
      workflows.resolve({ data: mocks.workflows, error: null })
    );
    expect(button("New workflow").disabled).toBe(true);
    await act(async () =>
      folders.resolve({ data: mocks.folders, error: null })
    );
    expect(button("New workflow").disabled).toBe(false);
    expectNoMutations();
  });
});

describe("workflow attachment steps and role definitions", () => {
  function labelledButton(label: string) {
    return Array.from(
      dialog()!.querySelectorAll<HTMLButtonElement>("button")
    ).find(item => item.getAttribute("aria-label") === label)!;
  }
  async function chooseLabel(label: string, value: string) {
    await act(async () => {
      const item = Array.from(
        dialog()!.querySelectorAll<HTMLSelectElement>("select")
      ).find(select => select.labels?.[0]?.textContent?.startsWith(label))!;
      item.value = value;
      item.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  it("creates an attachment-only workflow with blank cover, stable step IDs and no contacts or history", async () => {
    await render();
    await fillNew();
    await change(textarea(), "");
    await click("Create workflow", true);
    const content = mocks.create.mock.calls[0][0];
    expect(content.body).toBe("");
    expect(content.steps).toEqual([
      { id: expect.any(String), label: "Evidence", required: true },
    ]);
    expect(content.roles).toEqual([
      { id: expect.any(String), label: "Customer", role: "signer", order: 1 },
    ]);
    expect(Object.keys(content).sort()).toEqual(
      ["name", "title", "body", "steps", "roles", "routing"].sort()
    );
    expect(container.textContent).toContain(
      "Prepare → Place fields → Review → Send → Track"
    );
  });
  it("edits step labels, required toggles and order while preserving stable IDs, and removes only the chosen step", async () => {
    mocks.workflows = [
      sample({
        steps: [
          { id: "evidence", label: "Evidence", required: true },
          { id: "support", label: "Support", required: false },
        ],
      }),
    ];
    await render();
    await click("Edit workflow");
    await act(async () => labelledButton("Move attachment step 2 up").click());
    expect(input("Attachment step 1 label").value).toBe("Support");
    await change(input("Attachment step 1 label"), "  Supporting PDFs  ");
    await act(async () =>
      dialog()!
        .querySelector<HTMLInputElement>(
          '[aria-label="Attachment step 1 required"]'
        )!
        .click()
    );
    await click("Save workflow", true);
    expect(mocks.update.mock.calls[0][0].steps).toEqual([
      { id: "support", label: "Supporting PDFs", required: true },
      { id: "evidence", label: "Evidence", required: true },
    ]);
    expect(mocks.workflows[0].steps[1]).toEqual({
      id: "support",
      label: "Support",
      required: false,
    });
    await click("Edit workflow");
    await act(async () => labelledButton("Remove attachment step 1").click());
    expect(input("Attachment step 1 label").value).toBe("Support");
    expect(labelledButton("Remove attachment step 1").disabled).toBe(true);
    await click("Save workflow", true);
    expect(mocks.update.mock.calls.at(-1)![0].steps).toEqual([
      { id: "support", label: "Support", required: false },
    ]);
  });
  it("adds and removes blank optional attachment rows without ever losing the one-step minimum", async () => {
    await render();
    await fillNew();
    await click("Add attachment step", true);
    expect(input("Attachment step 2 label").value).toBe("");
    expect(button("Create workflow", true).disabled).toBe(true);
    expect(
      dialog()!.querySelector<HTMLInputElement>(
        '[aria-label="Attachment step 2 required"]'
      )!.checked
    ).toBe(false);
    await act(async () => labelledButton("Remove attachment step 2").click());
    expect(button("Create workflow", true).disabled).toBe(false);
    expect(labelledButton("Move attachment step 1 up").disabled).toBe(true);
    expect(labelledButton("Move attachment step 1 down").disabled).toBe(true);
  });
  it.each(["", "   ", "x".repeat(81)])(
    "blocks invalid step label %j",
    async value => {
      await render();
      await fillNew();
      await change(input("Attachment step 1 label"), value);
      expect(
        input("Attachment step 1 label").getAttribute("aria-invalid")
      ).toBe("true");
      expect(button("Create workflow", true).disabled).toBe(true);
      await submitTwice();
      expectNoMutations();
    }
  );
  it("bounds adding steps at twenty and roles at thirty", async () => {
    mocks.workflows = [
      sample({
        steps: Array.from({ length: 20 }, (_, index) => ({
          id: `step-${index}`,
          label: `Step ${index}`,
          required: true,
        })),
        roles: Array.from({ length: 30 }, (_, index) => ({
          id: `role-${index}`,
          label: `Role ${index}`,
          role: "signer" as const,
          order: 1,
        })),
      }),
    ];
    await render();
    await click("Edit workflow");
    expect(button("Add attachment step", true).disabled).toBe(true);
    expect(button("Add recipient role", true).disabled).toBe(true);
    expectNoMutations();
  });
  it("requires a signer, edits role type and stage with mixed routing, and never supplies contact defaults", async () => {
    await render();
    await fillNew();
    await chooseLabel("Role 1 type", "cc");
    expect(dialog()!.textContent).toContain("Add at least one signer role");
    expect(button("Create workflow", true).disabled).toBe(true);
    await click("Add recipient role", true);
    await change(input("Role 2 label"), "Approver");
    await change(input("Role 2 stage"), "2");
    await chooseLabel("Routing", "mixed");
    expect(button("Create workflow", true).disabled).toBe(false);
    await click("Create workflow", true);
    expect(mocks.create.mock.calls[0][0].roles).toEqual([
      { id: expect.any(String), label: "Customer", role: "cc", order: 1 },
      { id: expect.any(String), label: "Approver", role: "signer", order: 2 },
    ]);
    expect(mocks.create.mock.calls[0][0].routing).toBe("mixed");
    expect(JSON.stringify(mocks.create.mock.calls[0][0])).not.toMatch(
      /email|authentication|contact|history/
    );
  });
  it.each(["", "0", "101", "1.5"])(
    "blocks invalid role stage %j",
    async value => {
      await render();
      await fillNew();
      await change(input("Role 1 stage"), value);
      expect(input("Role 1 stage").getAttribute("aria-invalid")).toBe("true");
      expect(button("Create workflow", true).disabled).toBe(true);
      await submitTwice();
      expectNoMutations();
    }
  );
  it("reorders role rows without changing stable IDs or their explicit stages and supports parallel routing", async () => {
    mocks.workflows = [
      sample({
        roles: [
          { id: "first", label: "First signer", role: "signer", order: 1 },
          { id: "copy", label: "Copy recipient", role: "cc", order: 2 },
        ],
      }),
    ];
    await render();
    await click("Edit workflow");
    await act(async () => labelledButton("Move role 2 up").click());
    await chooseLabel("Routing", "parallel");
    await click("Save workflow", true);
    expect(mocks.update.mock.calls[0][0].roles).toEqual([
      { id: "copy", label: "Copy recipient", role: "cc", order: 2 },
      { id: "first", label: "First signer", role: "signer", order: 1 },
    ]);
    expect(mocks.update.mock.calls[0][0].routing).toBe("parallel");
  });
  it("searches named steps and roles locally and shows their details in review", async () => {
    await render();
    await change(input("Search workflows"), "EVIDENCE");
    expect(container.querySelectorAll("article")).toHaveLength(1);
    await change(input("Search workflows"), "customer");
    expect(container.querySelectorAll("article")).toHaveLength(1);
    await click("View workflow");
    expect(dialog()!.textContent).toContain("Evidence — Required");
    expect(dialog()!.textContent).toContain("Customer — Signer · Stage 1");
    expectNoMutations();
  });
  it("rejects duplicate stable IDs and overlong optional cover without truncation", async () => {
    mocks.workflows = [
      sample({
        steps: [
          { id: "same", label: "One", required: true },
          { id: "same", label: "Two", required: false },
        ],
      }),
    ];
    await render();
    await click("Edit workflow");
    await change(input("Document title"), "Changed title");
    expect(button("Save workflow", true).disabled).toBe(true);
    await submitTwice();
    expectNoMutations();
    await click("Cancel", true);
    await fillNew();
    await change(textarea(), "x".repeat(30_001));
    expect(textarea().value).toHaveLength(30_001);
    expect(textarea().getAttribute("aria-invalid")).toBe("true");
    expect(button("Create workflow", true).disabled).toBe(true);
    await submitTwice();
    expectNoMutations();
  });
});

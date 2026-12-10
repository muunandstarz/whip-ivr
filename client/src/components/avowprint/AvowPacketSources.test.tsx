// @vitest-environment happy-dom
import React, { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvowAsset } from "@shared/avowprint";
import type { WorkflowSnapshot } from "@shared/avowWorkspaceWorkflows";
import {
  AvowPacketSources,
  type AvowPacketSourcesProps,
} from "./AvowPacketSources";

// Files and assets are synthetic. No PDF processing, database or network.
const MB = 1024 * 1024;
const workflow = (): WorkflowSnapshot => ({
  id: "11111111-1111-4111-8111-111111111111",
  revision: 3,
  name: "Synthetic onboarding",
  steps: [
    { id: "evidence", label: "Evidence", required: true, assetIds: [] },
    {
      id: "support",
      label: "Supporting material",
      required: false,
      assetIds: [],
    },
  ],
});
function asset(id: string, patch: Partial<AvowAsset> = {}): AvowAsset {
  return {
    id,
    slot: "document",
    filename: `${id}.pdf`,
    mimeType: "application/pdf",
    size: MB,
    pages: 2,
    sha256: "a".repeat(64),
    url: `/synthetic/${id}`,
    createdAt: 1,
    ...patch,
  };
}
function file(name = "synthetic.pdf", size = 1, type = "application/pdf") {
  const result = new File(["synthetic"], name, { type });
  Object.defineProperty(result, "size", { value: size });
  return result;
}
function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
let root: Root;
let container: HTMLDivElement;
let props: AvowPacketSourcesProps;
let mounted: boolean;
const network = vi.fn();
const onChange = vi.fn();
const onUpload = vi.fn();
async function render(
  patch: Partial<AvowPacketSourcesProps> = {},
  strict = false
) {
  props = { ...props, ...patch };
  const content = <AvowPacketSources {...props} />;
  await act(async () =>
    root.render(strict ? <StrictMode>{content}</StrictMode> : content)
  );
}
function button(label: string) {
  return Array.from(
    container.querySelectorAll<HTMLButtonElement>("button")
  ).find(
    item =>
      item.getAttribute("aria-label") === label ||
      item.textContent?.trim() === label
  )!;
}
async function click(label: string) {
  await act(async () => button(label).click());
}
function input() {
  return container.querySelector<HTMLInputElement>('input[type="file"]')!;
}
function packet() {
  return container.querySelector<HTMLElement>('[aria-label="Packet order"]')!;
}
async function choose(files: File[]) {
  await act(async () => {
    Object.defineProperty(input(), "files", {
      configurable: true,
      value: files,
    });
    input().dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function drop(files: File[]) {
  await act(async () => {
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { files } });
    input().parentElement!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
}
async function assign(index: number, stepId: string) {
  await act(async () => {
    const select =
      packet().querySelectorAll<HTMLSelectElement>("select")[index];
    select.value = stepId;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
function freeze(snapshot: WorkflowSnapshot) {
  snapshot.steps.forEach(step => {
    Object.freeze(step.assetIds);
    Object.freeze(step);
  });
  Object.freeze(snapshot.steps);
  Object.freeze(snapshot);
  return snapshot;
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", network);
  network.mockRejectedValue(new Error("Unexpected network"));
  onUpload.mockResolvedValue(undefined);
  props = {
    assets: [asset("first"), asset("second")],
    selectedIds: ["first"],
    disabled: false,
    onChange,
    onUpload,
  };
  mounted = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  if (mounted) await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  expect(network).not.toHaveBeenCalled();
});

describe("ordered native PDF packet", () => {
  it("mounts in StrictMode without effects, shows packet order and page count, and labels the multiple PDF chooser", async () => {
    await render({}, true);
    expect(onChange).not.toHaveBeenCalled();
    expect(onUpload).not.toHaveBeenCalled();
    expect(input().labels?.[0].textContent).toBe("Choose PDF");
    expect(input().multiple).toBe(true);
    expect(input().accept).toBe(".pdf,application/pdf");
    expect(packet().textContent).toContain("Packet order · 1 PDF · 2 pages");
    expect(packet().textContent).toContain("1. first.pdf");
    expect(container.textContent).toContain("optional cover comes first");
    expect(container.textContent).toContain(
      "never deletes retained originals or signing history"
    );
    expect(
      container.querySelector("iframe, canvas, a, [contenteditable]")
    ).toBeNull();
  });
  it("keeps the selected array as the sole order regardless of asset order, and reorders without mutations", async () => {
    const ids = Object.freeze(["second", "first"]) as unknown as string[];
    await render({ selectedIds: ids });
    expect(packet().querySelectorAll("li")[0].textContent).toContain(
      "1. second.pdf"
    );
    expect(packet().textContent).toContain("2 PDFs · 4 pages");
    expect(button("Move second.pdf up").disabled).toBe(true);
    expect(button("Move first.pdf down").disabled).toBe(true);
    await click("Move first.pdf up");
    expect(onChange).toHaveBeenLastCalledWith(["first", "second"], undefined);
    expect(ids).toEqual(["second", "first"]);
    await click("Move second.pdf down");
    expect(onChange).toHaveBeenLastCalledWith(["first", "second"], undefined);
    expect(onUpload).not.toHaveBeenCalled();
  });
  it("removes a selection only and offers unselected retained document PDFs, excluding other slots and types", async () => {
    await render({
      assets: [
        asset("first"),
        asset("second"),
        asset("old", { slot: "license" }),
        asset("image", { mimeType: "image/png" }),
      ],
    });
    const retained = container.querySelector('[aria-label="Retained PDFs"]')!;
    expect(retained.textContent).toContain("second.pdf");
    expect(retained.textContent).not.toMatch(/first\.pdf|old\.pdf|image\.pdf/);
    await click("Add second.pdf to packet");
    expect(onChange).toHaveBeenCalledWith(["first", "second"], undefined);
    await click("Remove first.pdf from packet");
    expect(onChange).toHaveBeenLastCalledWith([], undefined);
    expect(props.assets).toHaveLength(4);
    expect(onUpload).not.toHaveBeenCalled();
  });
  it("shows missing selected IDs rather than silently dropping them, with an explicit removal", async () => {
    await render({ selectedIds: ["missing", "first"] });
    expect(packet().textContent).toContain(
      "2 PDFs · 2 pages + unverified pages"
    );
    expect(packet().textContent).toContain("ID has not been silently dropped");
    expect(onChange).not.toHaveBeenCalled();
    await click("Remove Unavailable PDF (missing) from packet");
    expect(onChange).toHaveBeenCalledWith(["first"], undefined);
  });
  it("always shows empty packet order and zero pages", async () => {
    await render({ assets: [], selectedIds: [] });
    expect(packet().textContent).toContain("Packet order · 0 PDFs · 0 pages");
    expect(packet().textContent).toContain("No PDFs selected");
    expect(container.textContent).toContain("No other retained PDFs");
  });
});

describe("immutable named attachment steps", () => {
  it("uses the shared validator to guide required steps, allows Unassigned, and moves an ID between steps immutably", async () => {
    const original = freeze(workflow());
    await render({ workflow: original });
    expect(container.textContent).toContain(
      "Evidence: Add at least one attachment"
    );
    expect(packet().querySelector("select")!.value).toBe("");
    await assign(0, "evidence");
    let [ids, next] = onChange.mock.calls.at(-1)!;
    expect(ids).toEqual(["first"]);
    expect(next).toEqual({
      ...original,
      steps: [{ ...original.steps[0], assetIds: ["first"] }, original.steps[1]],
    });
    expect(next).not.toBe(original);
    expect(next.steps[1]).not.toBe(original.steps[1]);
    expect(original.steps[0].assetIds).toEqual([]);
    await render({ workflow: freeze(next) });
    expect(container.textContent).toContain(
      "Required attachment steps have selected PDFs"
    );
    await assign(0, "support");
    next = onChange.mock.calls.at(-1)![1];
    expect(next.steps[0].assetIds).toEqual([]);
    expect(next.steps[1].assetIds).toEqual(["first"]);
    await render({ workflow: freeze(next) });
    await assign(0, "");
    next = onChange.mock.calls.at(-1)![1];
    expect(
      next.steps.every(
        (step: { assetIds: string[] }) => step.assetIds.length === 0
      )
    ).toBe(true);
  });
  it("removal also removes the ID from every step and leaves the snapshot source identity and revision unchanged", async () => {
    const original = workflow();
    original.steps[0].assetIds = ["first", "second"];
    await render({
      selectedIds: ["first", "second"],
      workflow: freeze(original),
    });
    await click("Remove first.pdf from packet");
    const [ids, next] = onChange.mock.calls.at(-1)!;
    expect(ids).toEqual(["second"]);
    expect(next.id).toBe(original.id);
    expect(next.revision).toBe(3);
    expect(next.name).toBe(original.name);
    expect(next.steps[0].assetIds).toEqual(["second"]);
    expect(original.steps[0].assetIds).toEqual(["first", "second"]);
  });
  it("reordering keeps existing assignments and adding a retained PDF does not guess a step", async () => {
    const original = workflow();
    original.steps[0].assetIds = ["first"];
    await render({
      selectedIds: ["first", "second"],
      assets: [...props.assets, asset("third")],
      workflow: freeze(original),
    });
    await click("Move first.pdf down");
    expect(onChange.mock.calls.at(-1)![1]).toEqual(original);
    await click("Add third.pdf to packet");
    expect(onChange.mock.calls.at(-1)).toEqual([
      ["first", "second", "third"],
      original,
    ]);
    expect(original.steps[0].assetIds).toEqual(["first"]);
  });
  it("guides stale and cross-step assignments instead of hiding the validator result", async () => {
    const original = workflow();
    original.steps[0].assetIds = ["missing", "first"];
    original.steps[1].assetIds = ["first"];
    await render({ workflow: original });
    expect(container.textContent).toContain(
      "assigned attachment is no longer selected"
    );
    expect(container.textContent).toContain("Assign it to only one step");
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("explicit multiple append upload", () => {
  it("passes every chosen file once, retains selected IDs, and never auto-selects or generates", async () => {
    await render();
    const files = [file("first-new.pdf"), file("second-new.pdf")];
    await choose(files);
    expect(onUpload).toHaveBeenCalledOnce();
    expect(onUpload).toHaveBeenCalledWith(files);
    expect(onChange).not.toHaveBeenCalled();
    expect(input().value).toBe("");
    expect(packet().textContent).toContain("first.pdf");
    expect(container.textContent).toContain(
      "Existing selections were not replaced"
    );
  });
  it("supports a multiple-file drop and blank browser MIME with a PDF filename", async () => {
    await render();
    const files = [file("blank-type.PDF", 1, ""), file("other.pdf")];
    await drop(files);
    expect(onUpload).toHaveBeenCalledWith(files);
  });
  it("singleflights same-tick upload attempts, disables selection while pending and catches uncertain failure without retry", async () => {
    const task = deferred();
    onUpload.mockReturnValue(task.promise);
    await render();
    await act(async () => {
      Object.defineProperty(input(), "files", {
        configurable: true,
        value: [file()],
      });
      input().dispatchEvent(new Event("change", { bubbles: true }));
      input().dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onUpload).toHaveBeenCalledOnce();
    expect(input().disabled).toBe(true);
    expect(button("Remove first.pdf from packet").disabled).toBe(true);
    await click("Add second.pdf to packet");
    await drop([file()]);
    expect(onChange).not.toHaveBeenCalled();
    expect(onUpload).toHaveBeenCalledOnce();
    await act(async () => task.reject(new Error("Synthetic upload timeout")));
    expect(container.textContent).toContain(
      "PDF upload could not be confirmed"
    );
    expect(container.textContent).toContain(
      "Check the retained PDFs and refresh the document"
    );
    expect(container.textContent).toContain(
      "No upload is retried automatically"
    );
    expect(onUpload).toHaveBeenCalledOnce();
    expect(input().disabled).toBe(false);
  });
  it("catches a synchronous upload error", async () => {
    onUpload.mockImplementation(() => {
      throw new Error("Synthetic failure");
    });
    await render();
    await choose([file()]);
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      "Synthetic failure"
    );
    expect(onChange).not.toHaveBeenCalled();
  });
  it.each(["success", "failure"])(
    "ignores late upload %s after unmount",
    async mode => {
      const task = deferred();
      onUpload.mockReturnValue(task.promise);
      await render();
      await choose([file()]);
      await act(async () => root.unmount());
      mounted = false;
      await act(async () =>
        mode === "success"
          ? task.resolve()
          : task.reject(new Error("Late failure"))
      );
      expect(onChange).not.toHaveBeenCalled();
      expect(onUpload).toHaveBeenCalledOnce();
    }
  );
});

describe("client bounds backed by server truth", () => {
  it.each([
    ["type", [file("image.png", 1, "image/png")], "not a PDF"],
    ["empty", [file("empty.pdf", 0)], "1 byte and 50 MB"],
    ["oversized", [file("large.pdf", 50 * MB + 1)], "1 byte and 50 MB"],
    [
      "count",
      Array.from({ length: 20 }, (_, i) => file(`${i}.pdf`)),
      "20 PDFs",
    ],
    [
      "upload bytes",
      [file("a.pdf", 50 * MB), file("b.pdf", 50 * MB), file("c.pdf", 1)],
      "upload exceeds 100 MB",
    ],
  ])(
    "rejects an invalid %s upload as one batch without side effects",
    async (_mode, files, message) => {
      await render();
      await choose(files as File[]);
      expect(container.querySelector('[role="alert"]')!.textContent).toContain(
        message
      );
      expect(onUpload).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    }
  );
  it("accepts exact byte and count boundaries and explains page count verification", async () => {
    await render({ selectedIds: [], assets: [] });
    const files = [
      file("large.pdf", 50 * MB - 18),
      file("other.pdf", 50 * MB),
      ...Array.from({ length: 18 }, (_, index) => file(`${index}.pdf`, 1)),
    ];
    // Exact count with positive file bytes and exact 100 MB total.
    await choose(files);
    expect(onUpload).toHaveBeenCalledWith(files);
    expect(container.textContent).toContain(
      "server verifies file contents, page counts"
    );
  });
  it.each([
    [{ size: 50 * MB + 1 }, "50 MB"],
    [{ pages: 249 }, "250 total pages"],
    [{ pages: 0 }, "no verified page count"],
  ])(
    "rejects adding an out-of-bounds retained PDF %j",
    async (patch, message) => {
      await render({ assets: [asset("first"), asset("second", patch)] });
      await click("Add second.pdf to packet");
      expect(container.querySelector('[role="alert"]')!.textContent).toContain(
        message
      );
      expect(onChange).not.toHaveBeenCalled();
    }
  );
  it("rejects retained adds beyond selected byte and count bounds", async () => {
    await render({
      selectedIds: ["first", "large", "third"],
      assets: [
        asset("first", { size: 50 * MB }),
        asset("large", { size: 50 * MB }),
        asset("third", { size: 50 * MB }),
        asset("second"),
      ],
    });
    await click("Add second.pdf to packet");
    expect(container.textContent).toContain("would exceed 150 MB combined");
    await render({
      selectedIds: Array.from({ length: 20 }, (_, index) => `${index}`),
      assets: [asset("second")],
    });
    await click("Add second.pdf to packet");
    expect(container.textContent).toContain("already has 20 PDFs");
    expect(onChange).not.toHaveBeenCalled();
  });
  it("allows a retained add at exactly 250 pages and 150 MB combined", async () => {
    await render({
      selectedIds: ["first", "third"],
      assets: [
        asset("first", { pages: 100, size: 50 * MB }),
        asset("third", { pages: 50, size: 50 * MB }),
        asset("second", { pages: 100, size: 50 * MB }),
      ],
    });
    await click("Add second.pdf to packet");
    expect(onChange).toHaveBeenCalledWith(
      ["first", "third", "second"],
      undefined
    );
  });
  it("shows pre-existing violations instead of truncating selection and blocks uploads at 250 pages", async () => {
    await render({
      selectedIds: ["first", "second", "third"],
      assets: [
        asset("first", { size: 50 * MB + 1, pages: 100 }),
        asset("second", { size: 50 * MB, pages: 100 }),
        asset("third", { pages: 100, size: 50 * MB }),
      ],
    });
    expect(packet().textContent).toContain("3 PDFs · 300 pages");
    expect(container.textContent).toContain("exceed 150 MB combined");
    expect(container.textContent).toContain("exceeds 50 MB");
    expect(container.textContent).toContain("exceed 250 total pages");
    expect(onChange).not.toHaveBeenCalled();
    await render({
      selectedIds: ["first"],
      assets: [asset("first", { pages: 250 })],
    });
    await choose([file()]);
    expect(container.textContent).toContain("reached 250 pages");
    expect(onUpload).not.toHaveBeenCalled();
  });
  it("shows an existing count overflow and duplicate without auto-normalizing", async () => {
    await render({ selectedIds: Array.from({ length: 21 }, () => "first") });
    expect(container.textContent).toContain("Select no more than 20 PDFs");
    expect(container.textContent).toContain("selected more than once");
    expect(packet().querySelectorAll("li")).toHaveLength(21);
    expect(onChange).not.toHaveBeenCalled();
  });
  it("blocks all chooser, drop, reorder, removal, retained-add and assignment changes when disabled", async () => {
    await render({
      disabled: true,
      selectedIds: ["first", "second"],
      assets: [...props.assets, asset("third")],
      workflow: workflow(),
    });
    expect(input().disabled).toBe(true);
    expect(packet().querySelector("select")!.disabled).toBe(true);
    await choose([file()]);
    await drop([file()]);
    await click("Move first.pdf down");
    await click("Remove first.pdf from packet");
    await click("Add third.pdf to packet");
    await assign(0, "evidence");
    expect(onChange).not.toHaveBeenCalled();
    expect(onUpload).not.toHaveBeenCalled();
  });
});

describe("separate packet and multipart byte limits", () => {
  it("accepts a 100 MB incoming request appended to a 50 MB existing selection, exactly 150 MB in the packet", async () => {
    await render({ assets: [asset("first", { size: 50 * MB })] });
    const files = [file("a.pdf", 50 * MB), file("b.pdf", 50 * MB)];
    await choose(files);
    expect(onUpload).toHaveBeenCalledWith(files);
    expect(onChange).not.toHaveBeenCalled();
    expect(container.textContent).toContain("150 MB combined in the packet");
  });
  it("rejects an otherwise valid upload that would exceed the 150 MB packet limit", async () => {
    await render({
      selectedIds: ["first", "second", "third"],
      assets: [
        asset("first", { size: 50 * MB }),
        asset("second", { size: 50 * MB }),
        asset("third", { size: 50 * MB }),
      ],
    });
    await choose([file("new.pdf", 1)]);
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      "selected PDFs exceed 150 MB combined"
    );
    expect(onUpload).not.toHaveBeenCalled();
  });
});

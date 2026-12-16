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
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, "");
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
  vi.unstubAllEnvs();
  expect(network).not.toHaveBeenCalled();
});

describe("ordered native PDF packet", () => {
  it("mounts in StrictMode without effects, shows packet order and page count, and labels the multiple PDF chooser", async () => {
    await render({}, true);
    expect(onChange).not.toHaveBeenCalled();
    expect(onUpload).not.toHaveBeenCalled();
    expect(input().labels?.[0].textContent).toBe("Drag and drop or browse");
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

describe("compact company source presentation", () => {
  it("keeps actions and footer in one source card, collapses details only, and leaves validation errors visible", async () => {
    await render({ compact: true, allowImages: true, allowDocx: true, sourceActions: <button>Write from scratch</button>, children: <button>Continue to step 2</button> });
    const card = container.querySelector('[aria-label="Document packet sources"]')!;
    expect(card.querySelector("h2")!.textContent).toBe("Add document");
    expect(card.contains(button("Write from scratch"))).toBe(true);
    expect(card.contains(button("Continue to step 2"))).toBe(true);
    const details = card.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")!.textContent).toBe("Info");
    expect(details.textContent).toContain("server verifies file contents");
    expect(details.textContent).toContain("Original images stay retained");
    expect(details.contains(input())).toBe(false);
    await drop([file("bad.exe", 1, "application/octet-stream")]);
    const error = card.querySelector('[role="alert"]')!;
    expect(error.textContent).toContain("nothing was uploaded");
    expect(details.contains(error)).toBe(false);
    expect(onUpload).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled();
    await render({ compact: false });
    expect(card.querySelector("details")).toBeNull();
    expect(card.textContent).toContain("Document attachments");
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

describe("company-only supported image sources", () => {
  it("explicitly advertises only PDF, PNG and JPEG and keeps defaults PDF-only", async () => {
    await render({ allowImages: true });
    expect(input().accept).toBe(".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg");
    expect(input().labels?.[0].textContent).toBe("Drag and drop or browse");
    expect(container.textContent).toContain("PDF, PNG and JPEG only");
    expect(container.textContent).toContain("Each static image becomes one PDF page when you generate");
    expect(container.textContent).toContain("Original images stay retained");
    expect(container.textContent).not.toMatch(/DOCX|Drive|WebP|GIF|SVG/);
    await render({ allowImages: false });
    expect(input().accept).toBe(".pdf,application/pdf");
    expect(container.textContent).not.toContain("Each static image");
  });
  it("uploads a mixed browser batch or drop exactly once without changing order or generating", async () => {
    await render({ allowImages: true });
    const files = [file("photo.JPG", 1, "image/jpeg"), file("scan.png", 1, "image/png"), file("static.pdf")];
    await choose(files); expect(onUpload).toHaveBeenCalledWith(files); expect(onChange).not.toHaveBeenCalled();
    onUpload.mockClear();
    await drop([file("blank.JPEG", 1, ""), file("blank.PNG", 1, "")]);
    expect(onUpload).toHaveBeenCalledOnce(); expect(onChange).not.toHaveBeenCalled();
  });
  it.each([
    ["webp", file("image.webp", 1, "image/webp")],
    ["gif", file("image.gif", 1, "image/gif")],
    ["svg", file("image.svg", 1, "image/svg+xml")],
    ["docx", file("source.docx", 1, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")],
    ["mislabeled", file("image.png", 1, "image/webp")],
    ["pdf-mime disguised", file("image.webp", 1, "application/pdf")],
    ["unknown", file("image", 1, "image/png")],
  ])("rejects a complete mixed %s batch before upload", async (_format, invalid) => {
    await render({ allowImages: true });
    await drop([file("good.png", 1, "image/png"), invalid]);
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("not a supported PDF, PNG or JPEG file");
    expect(container.textContent).toContain("nothing was uploaded"); expect(onUpload).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled();
  });
  it("selects and reorders retained PNG/JPEG images by ID and preserves frozen workflow assignments", async () => {
    const original = workflow(); original.steps[0].assetIds = ["scan"];
    const ids = Object.freeze(["scan", "first"]) as unknown as string[];
    await render({ allowImages: true, selectedIds: ids, workflow: freeze(original), assets: [asset("first"), asset("scan", { filename: "scan.png", mimeType: "image/png", pages: 1 }), asset("photo", { filename: "photo.jpg", mimeType: "image/jpeg", pages: 1 }), asset("other-slot", { slot: "license", mimeType: "image/png" }), asset("webp", { mimeType: "image/webp" })] });
    expect(packet().textContent).toContain("2 files · 3 pages"); expect(packet().querySelector("li")!.textContent).toContain("1. scan.png");
    expect(packet().textContent).toContain("Image original");
    const retained = container.querySelector('[aria-label="Retained files"]')!;
    expect(retained.textContent).toContain("photo.jpg"); expect(retained.textContent).not.toMatch(/other-slot|webp/);
    await click("Move scan.png down"); expect(onChange).toHaveBeenLastCalledWith(["first", "scan"], original); expect(ids).toEqual(["scan", "first"]);
    await click("Add photo.jpg to packet"); expect(onChange).toHaveBeenLastCalledWith(["scan", "first", "photo"], original);
    await click("Remove scan.png from packet"); expect(onChange.mock.calls.at(-1)![1].steps[0].assetIds).toEqual([]); expect(original.steps[0].assetIds).toEqual(["scan"]);
    expect(onUpload).not.toHaveBeenCalled(); expect(props.assets).toHaveLength(5);
  });
  it("keeps image originals hidden and rejects image uploads without company allowance", async () => {
    await render({ assets: [asset("first"), asset("scan", { mimeType: "image/png", filename: "scan.png", pages: 1 })] });
    expect(container.querySelector('[aria-label="Retained PDFs"]')!.textContent).not.toContain("scan.png");
    await choose([file("scan.png", 1, "image/png")]); expect(onUpload).not.toHaveBeenCalled(); expect(container.textContent).toContain("not a PDF");
  });
  it("applies byte and count limits to image batches with format-neutral guidance", async () => {
    await render({ allowImages: true });
    await choose([file("large.png", 50 * MB + 1, "image/png")]); expect(container.textContent).toContain("1 byte and 50 MB");
    await choose(Array.from({ length: 20 }, (_, i) => file(`${i}.jpg`, 1, "image/jpeg"))); expect(container.textContent).toContain("20 files");
    expect(onUpload).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled();
  });
  it("blocks company image drop and assignment changes when read-only", async () => {
    await render({ allowImages: true, disabled: true, workflow: workflow(), assets: [asset("first"), asset("photo", { filename: "photo.jpg", mimeType: "image/jpeg", pages: 1 })] });
    await drop([file("photo.jpg", 1, "image/jpeg")]); await click("Add photo.jpg to packet"); await assign(0, "evidence");
    expect(onUpload).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled(); expect(input().disabled).toBe(true);
  });
});

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
describe("explicit company DOCX sources", () => {
  it("shows the implemented formats and DOCX conversion guidance only when allowed", async () => {
    await render({ allowImages: true, allowDocx: true });
    expect(input().accept).toContain(`.docx,${DOCX_MIME}`);
    expect(input().accept).toContain(".doc,application/msword");
    expect(container.textContent).toContain("PDF, DOC, DOCX, PNG and JPEG only");
    expect(container.textContent).toContain("Word DOC and DOCX files must be at most 20 MB");
    expect(container.textContent).toContain("Review the converted layout before sending");
    expect(container.textContent).not.toContain("Import from Drive");
    expect(onChange).not.toHaveBeenCalled(); expect(onUpload).not.toHaveBeenCalled();
  });
  it("appends a mixed PDF, DOCX and image batch exactly once without generating or replacing selections", async () => {
    await render({ allowImages: true, allowDocx: true });
    const files = [file("agreement.DOCX", 20 * MB, DOCX_MIME), file("legacy.doc", 1, "application/msword"), file("image.png", 1, "image/png"), file("original.pdf")];
    await drop(files);
    expect(onUpload).toHaveBeenCalledOnce(); expect(onUpload).toHaveBeenCalledWith(files);
    expect(onChange).not.toHaveBeenCalled(); expect(props.selectedIds).toEqual(["first"]);
  });
  it.each([["docx", DOCX_MIME], ["doc", "application/msword"]])("rejects an oversized %s before uploading any file", async (extension, mime) => {
    await render({ allowImages: true, allowDocx: true });
    await choose([file("good.pdf"), file(`large.${extension}`, 20 * MB + 1, mime)]);
    expect(container.textContent).toContain("20 MB Word limit");
    expect(onUpload).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled();
  });
  it.each([file("macro.docm", 1, DOCX_MIME), file("wrong.docx", 1, "application/zip"), file("wrong.doc", 1, "application/zip"), file("archive.zip", 1, DOCX_MIME)])("rejects unsupported Word or disguised formats: %s", async invalid => {
    await render({ allowImages: true, allowDocx: true });
    await choose([file("good.pdf"), invalid]);
    expect(container.textContent).toContain("nothing was uploaded");
    expect(onUpload).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled();
  });
  it("treats DOCX and image permissions separately and retains the original PDF-only default", async () => {
    await render({ allowDocx: true, allowImages: false });
    await choose([file("written.docx", 1, "")]); expect(onUpload).toHaveBeenCalledOnce();
    onUpload.mockClear(); await choose([file("scan.png", 1, "image/png")]); expect(onUpload).not.toHaveBeenCalled();
    await render({ allowDocx: false, allowImages: false });
    expect(input().accept).toBe(".pdf,application/pdf");
    await choose([file("written.docx", 1, DOCX_MIME)]); expect(onUpload).not.toHaveBeenCalled();
  });
  it.each([false, true])("admits a DOCX with generic browser MIME through the same chooser and drop validation (company images=%s)", async allowImages => {
    await render({ allowDocx: true, allowImages });
    const original = file("RELEASE.DOCX", 20 * MB, "application/octet-stream");
    await choose([original]);
    expect(onUpload).toHaveBeenCalledOnce(); expect(onUpload).toHaveBeenCalledWith([original]);
    expect(props.selectedIds).toEqual(["first"]); expect(onChange).not.toHaveBeenCalled();
    expect(original.type).toBe("application/octet-stream"); expect(original.name).toBe("RELEASE.DOCX");
    onUpload.mockClear(); await drop([original]); expect(onUpload).toHaveBeenCalledOnce();
    onUpload.mockClear(); await choose([file("large.docx", 20 * MB + 1, "application/octet-stream")]);
    expect(container.textContent).toContain("20 MB Word limit"); expect(onUpload).not.toHaveBeenCalled();
    await choose([file("archive.zip", 1, "application/octet-stream")]); expect(onUpload).not.toHaveBeenCalled();
    await render({ allowDocx: false, allowImages: false }); await choose([original]);
    expect(onUpload).not.toHaveBeenCalled(); expect(input().accept).toBe(".pdf,application/pdf");
  });
  it.each([["docx", DOCX_MIME], ["doc", "application/msword"]])("reorders a verified retained %s original by stable ID without changing its bytes or workflow", async (extension, mimeType) => {
    await render({ allowDocx: true, selectedIds: ["first", "word"], assets: [asset("first"), asset("word", { filename: `agreement.${extension}`, mimeType, pages: 3 })] });
    expect(packet().textContent).toContain("Word original");
    expect(packet().textContent).toContain("2 files · 5 pages");
    await click(`Move agreement.${extension} up`);
    expect(onChange).toHaveBeenCalledWith(["word", "first"], undefined);
    expect(props.selectedIds).toEqual(["first", "word"]); expect(onUpload).not.toHaveBeenCalled();
  });
  it.each(["application/msword", "", "application/octet-stream"])("accepts uppercase DOC with browser MIME %s only when Word sources are enabled", async mime => {
    await render({ allowDocx: true, allowImages: false });
    const original = file("RELEASE.DOC", 20 * MB, mime); await choose([original]);
    expect(onUpload).toHaveBeenCalledOnce(); expect(onUpload).toHaveBeenCalledWith([original]); expect(onChange).not.toHaveBeenCalled();
    onUpload.mockClear(); await render({ allowDocx: false, allowImages: false });
    await choose([original]); expect(onUpload).not.toHaveBeenCalled(); expect(input().accept).not.toContain(".doc");
  });
});


describe("compact mobile document preparation", () => {
  it("uses a short icon Upload action that opens the same native multi-file picker without uploading automatically", async () => {
    await render({ compact: true, allowImages: true, allowDocx: true });
    const upload = button("Choose files to upload");
    expect(upload.textContent?.trim()).toBe("Upload");
    expect(upload.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(upload.className).toContain("min-h-11");
    expect(input().multiple).toBe(true);
    expect(input().accept).toContain(".docx"); expect(input().accept).toContain("image/jpeg");
    const picker = vi.spyOn(input(), "click");
    await act(async () => upload.click());
    expect(picker).toHaveBeenCalledOnce();
    expect(onUpload).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled();
    const original = file("selected-original.pdf"); await choose([original]);
    expect(onUpload).toHaveBeenCalledOnce(); expect(onUpload).toHaveBeenCalledWith([original]);
    expect(onChange).not.toHaveBeenCalled();
  });
  it("groups Upload and alternatives in one source-choice row and keeps Continue after actual packet order", async () => {
    await render({ compact: true, allowDocx: true, assets: [asset("first")], sourceActions: <div data-source-alternatives><button>Write</button><button>Drive</button></div>, footer: <section aria-label="Preparation footer"><button>Continue</button></section> });
    const card = container.querySelector(".company-preparation__sources")!;
    const dropzone = container.querySelector(".company-preparation__dropzone")!;
    const alternatives = container.querySelector("[data-source-alternatives]")!;
    const footer = container.querySelector('[aria-label="Preparation footer"]')!;
    expect(dropzone.contains(alternatives)).toBe(true);
    const choices=dropzone.querySelector(".company-preparation__choices")!;
    expect(choices.contains(button("Choose files to upload"))).toBe(true);
    expect(choices.contains(alternatives)).toBe(true);
    expect(card.contains(alternatives)).toBe(true);
    expect(packet().compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.textContent).not.toContain("Combine sources in the order below.");
    expect(container.querySelector('[aria-label="Retained files"]')).toBeNull();
    expect(packet().textContent).toContain("first.pdf");
    expect(onUpload).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled();
  });
  it("blocks the visible Upload control and native picker while the document is busy", async () => {
    await render({ compact: true, disabled: true });
    expect(button("Choose files to upload").disabled).toBe(true);
    expect(input().disabled).toBe(true);
    const picker = vi.spyOn(input(), "click");
    await click("Choose files to upload"); expect(picker).not.toHaveBeenCalled();
    expect(onUpload).not.toHaveBeenCalled();
  });
});

describe("simplified compact company sources", () => {
  it("shows one short heading, an icon-led device action and drop hint, without empty packet or retained sections", async () => {
    await render({ compact: true, allowImages: true, allowDocx: true, assets: [], selectedIds: [] }, true);
    expect(Array.from(container.querySelectorAll("h2")).map(heading => heading.textContent)).toEqual(["Add document"]);
    expect(container.querySelector('[aria-label="Packet order"]')).toBeNull();
    expect(container.querySelector('[aria-label="Retained files"]')).toBeNull();
    expect(input().labels?.[0].textContent).toBe("Drop files here");
    const upload = button("Choose files to upload");
    expect(upload.textContent).toBe("Upload");
    expect(upload.title).toContain("from your device");
    expect(upload.getAttribute("aria-describedby")).toContain(input().getAttribute("aria-describedby"));
    const visible = container.cloneNode(true) as HTMLElement;
    visible.querySelector("details")!.remove();
    expect(visible.textContent).not.toMatch(/Packet order|0 files|0 pages|No .*selected|No other retained|Upload, write or import|PDF, DOC/);
    expect(onChange).not.toHaveBeenCalled(); expect(onUpload).not.toHaveBeenCalled();
  });

  it("keeps every exact format and limit in closed, labelled Info help instead of repeating it above the picker", async () => {
    await render({ compact: true, allowImages: true, allowDocx: true, assets: [], selectedIds: [] });
    const details = container.querySelector("details")!;
    const summary = details.querySelector("summary")!;
    expect(details.open).toBe(false);
    expect(summary.textContent).toBe("Info");
    expect(summary.getAttribute("aria-label")).toBe("File formats and limits");
    expect(summary.getAttribute("title")).toContain("original retention");
    expect(summary.className).toContain("min-h-11");
    expect(summary.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    for (const guidance of ["PDF, DOC, DOCX, PNG and JPEG only", "20 selected files", "50 MB per file", "150 MB", "250 total pages including the cover", "100 MB", "16 megapixels", "Word DOC and DOCX files must be at most 20 MB", "Original images stay retained", "original retained", "Review the converted layout before sending", "server verifies file contents, page counts"]) {
      expect(details.textContent).toContain(guidance);
    }
    expect(details.contains(input())).toBe(false);
    expect(details.contains(button("Choose files to upload"))).toBe(false);
    expect(container.querySelector(".company-preparation__dropzone > p")).toBeNull();
  });

  it("shows only actual source counts and stable order, with named 44px icon controls and immutable workflow changes", async () => {
    const original = workflow(); original.steps[0].assetIds = ["second"];
    const ids = Object.freeze(["second", "first"]) as unknown as string[];
    await render({ compact: true, allowImages: true, selectedIds: ids, assets: [...props.assets, asset("third")], workflow: freeze(original) });
    expect(packet().querySelector("h3")!.textContent).toBe("2 files · 4 pages");
    expect(packet().textContent).not.toContain("Packet order ·");
    expect(packet().textContent).not.toContain("Attachment page count only");
    expect(Array.from(packet().querySelectorAll("li > div:first-child > p:first-child")).map(row => row.textContent)).toEqual(["1. second.pdf", "2. first.pdf"]);
    for (const label of ["Move second.pdf up", "Move second.pdf down", "Remove second.pdf from packet", "Add third.pdf to packet"]) {
      const control = button(label);
      expect(control.textContent).toBe("");
      expect(control.title).toBe(label);
      expect(control.className).toContain("min-h-11");
      expect(control.className).toContain("min-w-11");
      expect(control.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    }
    expect(button("Move second.pdf up").disabled).toBe(true);
    expect(button("Move first.pdf down").disabled).toBe(true);
    await click("Move second.pdf down");
    expect(onChange).toHaveBeenLastCalledWith(["first", "second"], original);
    await click("Remove second.pdf from packet");
    const [remaining, next] = onChange.mock.calls.at(-1)!;
    expect(remaining).toEqual(["first"]);
    expect(next.steps[0].assetIds).toEqual([]);
    expect(original.steps[0].assetIds).toEqual(["second"]);
    expect(ids).toEqual(["second", "first"]);
    await render({ selectedIds: remaining, workflow: next });
    expect(packet().querySelector("h3")!.textContent).toBe("1 file · 2 pages");
    expect(container.querySelector('[aria-label="Retained files"]')!.textContent).toContain("second.pdf");
    await click("Add second.pdf to packet");
    expect(onChange).toHaveBeenLastCalledWith(["first", "second"], next);
    expect(onUpload).not.toHaveBeenCalled();
  });

  it("does not hide unavailable selections, unverified pages, or retained-add failures behind Info", async () => {
    await render({ compact: true, selectedIds: ["missing", "first"], assets: [asset("first", { pages: 0 }), asset("second", { pages: 0 })] });
    expect(packet().querySelector("h3")!.textContent).toBe("2 files · 0 pages + unverified pages");
    expect(packet().textContent).toContain("Unverified pages");
    expect(packet().textContent).toContain("ID has not been silently dropped");
    await click("Add second.pdf to packet");
    const failure = container.querySelector('[role="alert"]')!;
    expect(failure.textContent).toContain("no verified page count");
    expect(container.querySelector("details")!.contains(failure)).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
    await click("Remove Unavailable PDF (missing) from packet");
    expect(onChange).toHaveBeenLastCalledWith(["first"], undefined);
  });

  it("keeps existing count, byte, page and duplicate selection violations visible and never truncates the packet", async () => {
    const selectedIds = Array.from({ length: 21 }, () => "first");
    await render({ compact: true, selectedIds, assets: [asset("first", { size: 50 * MB + 1, pages: 20 })] });
    expect(packet().querySelectorAll("li")).toHaveLength(21);
    const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
    expect(alerts).toHaveLength(5);
    for (const guidance of ["Select no more than 20 PDFs", "exceed 150 MB combined", "exceeds 50 MB", "exceed 250 total pages", "selected more than once"]) {
      expect(alerts.some(alert => alert.textContent?.includes(guidance))).toBe(true);
    }
    expect(alerts.every(alert => !container.querySelector("details")!.contains(alert))).toBe(true);
    expect(onChange).not.toHaveBeenCalled(); expect(onUpload).not.toHaveBeenCalled();
  });

  it("keeps required attachment guidance visible even without selections, and preserves explicit assignment", async () => {
    await render({ compact: true, selectedIds: [], workflow: freeze(workflow()) });
    expect(container.querySelector('[aria-label="Packet order"]')).toBeNull();
    expect(container.querySelector('[aria-label="Workflow attachment guidance"]')!.textContent).toContain("Evidence: Add at least one attachment");
    await click("Add first.pdf to packet");
    const [ids, original] = onChange.mock.calls.at(-1)!;
    expect(original.steps[0].assetIds).toEqual([]);
    await render({ selectedIds: ids, workflow: freeze(original) });
    expect(packet().querySelector("select")!.value).toBe("");
    await assign(0, "evidence");
    const next = onChange.mock.calls.at(-1)![1];
    expect(next.steps[0].assetIds).toEqual(["first"]);
    expect(original.steps[0].assetIds).toEqual([]);
    await render({ workflow: next });
    expect(container.textContent).toContain("Required attachment steps have selected PDFs");
    expect(onUpload).not.toHaveBeenCalled();
  });

  it("keeps compact upload single-flight, disables every icon while pending, resets the picker, and retains uncertain errors", async () => {
    const task = deferred(); onUpload.mockReturnValue(task.promise);
    await render({ compact: true, selectedIds: ["first", "second"], assets: [...props.assets, asset("third")], workflow: workflow() });
    const files = [file("new.pdf")];
    await act(async () => {
      Object.defineProperty(input(), "files", { configurable: true, value: files });
      input().dispatchEvent(new Event("change", { bubbles: true }));
      input().dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onUpload).toHaveBeenCalledOnce(); expect(onUpload).toHaveBeenCalledWith(files);
    expect(input().value).toBe(""); expect(input().disabled).toBe(true);
    expect(packet().querySelector("select")!.disabled).toBe(true);
    for (const label of ["Choose files to upload", "Move first.pdf down", "Remove first.pdf from packet", "Add third.pdf to packet"]) {
      expect(button(label).disabled).toBe(true);
      await click(label);
    }
    expect(container.querySelector('[role="status"]')!.textContent).toBe("Uploading…");
    await drop(files); await assign(0, "evidence");
    expect(onChange).not.toHaveBeenCalled(); expect(onUpload).toHaveBeenCalledOnce();
    await act(async () => task.reject(new Error("Synthetic uncertain upload")));
    const failure = container.querySelector('[role="alert"]')!;
    expect(failure.textContent).toContain("upload could not be confirmed");
    expect(failure.textContent).toContain("Synthetic uncertain upload");
    expect(failure.textContent).toContain("refresh the document before uploading again");
    expect(failure.textContent).toContain("No upload is retried automatically");
    expect(container.querySelector("details")!.contains(failure)).toBe(false);
    expect(input().disabled).toBe(false); expect(button("Choose files to upload").disabled).toBe(false);
    expect(onUpload).toHaveBeenCalledOnce(); expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ["format", [file("bad.exe", 1, "application/octet-stream")], "nothing was uploaded"],
    ["file bytes", [file("large.pdf", 50 * MB + 1)], "1 byte and 50 MB"],
    ["Word bytes", [file("large.docx", 20 * MB + 1, DOCX_MIME)], "20 MB Word limit"],
    ["count", Array.from({ length: 20 }, (_, i) => file(`${i}.pdf`)), "20 files"],
    ["request bytes", [file("a.pdf", 50 * MB), file("b.pdf", 50 * MB), file("c.pdf")], "upload exceeds 100 MB"],
  ])("keeps compact %s upload errors visible with no partial upload", async (_mode, files, message) => {
    await render({ compact: true, allowImages: true, allowDocx: true });
    await drop(files as File[]);
    const failure = container.querySelector('[role="alert"]')!;
    expect(failure.textContent).toContain(message);
    expect(container.querySelector("details")!.contains(failure)).toBe(false);
    expect(onUpload).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled();
  });

  it("accepts exact compact upload boundaries without selecting, replacing or generating sources", async () => {
    await render({ compact: true, assets: [], selectedIds: [], allowDocx: true });
    const files = [file("large.pdf", 50 * MB - 18), file("other.pdf", 50 * MB), ...Array.from({ length: 18 }, (_, i) => file(`${i}.pdf`))];
    await choose(files);
    expect(onUpload).toHaveBeenCalledOnce(); expect(onUpload).toHaveBeenCalledWith(files);
    expect(input().value).toBe("");
    expect(container.querySelector('[role="status"]')!.textContent).toBe("Upload finished.");
    expect(container.querySelector('[aria-label="Packet order"]')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("preserves noncompact standalone and Total Loss-style text controls, visible guidance and honest empty states", async () => {
    await render({ compact: false, selectedIds: ["first", "second"], assets: [...props.assets, asset("third")] });
    expect(container.querySelector("h2")!.textContent).toBe("PDF attachments");
    expect(packet().querySelector("h3")!.textContent).toBe("Packet order · 2 PDFs · 4 pages");
    for (const [label, text] of [["Move first.pdf up", "Up"], ["Move first.pdf down", "Down"], ["Remove first.pdf from packet", "Remove from packet"], ["Add third.pdf to packet", "Add to packet"]]) {
      expect(button(label).textContent).toBe(text);
      expect(button(label).querySelector("svg")).toBeNull();
    }
    expect(container.querySelector("details")).toBeNull();
    expect(container.textContent).toContain("never deletes retained originals or signing history");
    await render({ assets: [], selectedIds: [] });
    expect(packet().textContent).toContain("Packet order · 0 PDFs · 0 pages");
    expect(packet().textContent).toContain("No PDFs selected");
    expect(container.querySelector('[aria-label="Retained PDFs"]')!.textContent).toContain("No other retained PDFs");
  });
});

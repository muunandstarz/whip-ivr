// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PdfHeaderRect } from "@shared/pdfHeaderSwap";
import type { DocgenPdfPreviewProps } from "./DocgenPdfPreview";
const mocks = vi.hoisted(() => ({
  props: null as DocgenPdfPreviewProps | null,
  change: vi.fn(),
  confirm: vi.fn(),
  failed: vi.fn(),
}));
vi.mock("./DocgenPdfPreview", () => ({
  default: (props: DocgenPdfPreviewProps) => {
    mocks.props = props;
    const [visible, setVisible] = useState<number[]>([]);
    return (
      <div data-native-preview>
        {[1, 2].map(page => (
          <button
            key={page}
            onClick={() =>
              setVisible(previous => [
                ...previous.filter(value => value !== page),
                page,
              ])
            }
          >
            Render actual page {page}
          </button>
        ))}
        <button
          onClick={() => {
            setVisible([]);
            props.onPreviewError?.();
          }}
        >
          Fail actual preview
        </button>
        {visible.map(page => (
          <div key={page}>
            {props.renderPageOverlay?.({
              pageNumber: page,
              pageCount: 2,
              width: 400,
              height: 800,
            })}
          </div>
        ))}
      </div>
    );
  },
}));
import PdfHeaderSelection, {
  type PdfHeaderSelectionProps,
} from "./PdfHeaderSelection";
(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement, root: Root;
function Harness({
  sha = "a".repeat(64),
  pages: initialPages = {},
  ...overrides
}: Partial<PdfHeaderSelectionProps> & { sha?: string }) {
  const [pages, setPages] =
    useState<Record<number, PdfHeaderRect | null>>(initialPages);
  const [confirmed, setConfirmed] = useState(false);
  return (
    <PdfHeaderSelection
      src="blob:original"
      filename="Manual.pdf"
      sourceSha256={sha}
      pageCount={2}
      pages={pages}
      confirmed={confirmed}
      onChange={(page, rect) => {
        mocks.change(page, rect);
        setPages(previous => ({ ...previous, [page]: rect }));
        setConfirmed(false);
      }}
      onConfirm={hash => {
        mocks.confirm(hash);
        setConfirmed(true);
      }}
      onPreviewError={() => {
        mocks.failed();
        setConfirmed(false);
      }}
      {...overrides}
    />
  );
}
const query = <T extends HTMLElement = HTMLElement>(selector: string) =>
  container.querySelector<T>(selector)!;
const button = (label: string) =>
  Array.from(container.querySelectorAll("button")).find(
    node => node.textContent === label
  )!;
async function click(node: HTMLElement) {
  await act(async () => node.click());
}
async function render(props: Partial<PdfHeaderSelectionProps> = {}) {
  await act(async () => root.render(<Harness {...props} />));
}
async function page(number: number) {
  await act(async () => {
    const select = query<HTMLSelectElement>("select");
    select.value = String(number);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function edit(label: string, value: string) {
  await act(async () => {
    const input = query<HTMLInputElement>(`[aria-label="${label}"]`);
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function pointer(
  node: HTMLElement,
  type: string,
  x: number,
  y: number,
  pointerType = "mouse",
  pointerId = 1
) {
  await act(async () => {
    node.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        clientX: x,
        clientY: y,
        pointerType,
        pointerId,
        button: 0,
      })
    );
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
describe("PdfHeaderSelection actual geometry and explicit proof", () => {
  it("cannot use numeric/no-header controls or confirm until actual geometry is rendered", async () => {
    await render();
    expect(button("No header on page 1").disabled).toBe(true);
    expect(button("Set rectangle on page 1").disabled).toBe(true);
    expect(query<HTMLInputElement>('input[type="checkbox"]').disabled).toBe(
      true
    );
    expect(mocks.props!.allowDownload).toBe(false);
    expect(container.querySelector("[data-header-selection-page]")).toBeNull();
    await click(button("Render actual page 1"));
    expect(button("Set rectangle on page 1").disabled).toBe(false);
    expect(query<HTMLInputElement>('input[type="checkbox"]').disabled).toBe(
      true
    );
  });
  it.each(["mouse", "touch"])(
    "maps %s pointer rectangles to normalized native page dimensions and clamps the top 35%%",
    async pointerType => {
      await render();
      await click(button("Render actual page 1"));
      const overlay = query('[data-header-selection-page="1"]');
      Object.defineProperty(overlay, "getBoundingClientRect", {
        value: () => ({ left: 20, top: 30, width: 400, height: 280 }),
      });
      await pointer(overlay, "pointerdown", 60, 70, pointerType);
      await pointer(overlay, "pointermove", 260, 150, pointerType);
      await pointer(overlay, "pointerup", 260, 150, pointerType);
      expect(mocks.change).toHaveBeenLastCalledWith(1, {
        x: 0.1,
        y: 0.05,
        width: 0.5,
        height: 0.09999999999999999,
      });
      await pointer(overlay, "pointerdown", 420, 600, pointerType);
      await pointer(overlay, "pointerup", -50, 30, pointerType);
      expect(mocks.change).toHaveBeenLastCalledWith(1, {
        x: 0,
        y: 0,
        width: 1,
        height: 0.35,
      });
    }
  );
  it("ignores cancelled / mismatched-pointer and zero-sized drags", async () => {
    await render();
    await click(button("Render actual page 1"));
    const overlay = query('[data-header-selection-page="1"]');
    await pointer(overlay, "pointerdown", 10, 10);
    await pointer(overlay, "pointercancel", 30, 30);
    await pointer(overlay, "pointerup", 30, 30);
    expect(mocks.change).not.toHaveBeenCalled();
    await pointer(overlay, "pointerdown", 10, 10);
    await pointer(overlay, "pointerup", 30, 30, "mouse", 2);
    expect(mocks.change).not.toHaveBeenCalled();
    await pointer(overlay, "pointerdown", 10, 10);
    await pointer(overlay, "pointerup", 10, 10);
    expect(mocks.change).not.toHaveBeenCalled();
  });
  it("offers keyboard-native numeric controls, rejects out-of-bounds input, and binds explicit no-header pages to SHA confirmation", async () => {
    await render();
    await click(button("Render actual page 1"));
    await click(button("Set rectangle on page 1"));
    await edit("Header width on page 1 for Manual.pdf", "0.8");
    await edit("Header x on page 1 for Manual.pdf", "0.1");
    expect(mocks.change).toHaveBeenLastCalledWith(1, {
      x: 0.1,
      y: 0,
      width: 0.8,
      height: 0.15,
    });
    const count = mocks.change.mock.calls.length;
    await edit("Header height on page 1 for Manual.pdf", "0.36");
    expect(mocks.change).toHaveBeenCalledTimes(count);
    expect(container.textContent).toContain("upper 35%");
    await page(2);
    await click(button("Render actual page 2"));
    await click(button("No header on page 2"));
    expect(mocks.change).toHaveBeenLastCalledWith(2, null);
    expect(query<HTMLInputElement>('input[type="checkbox"]').disabled).toBe(
      false
    );
    await click(query('input[type="checkbox"]'));
    expect(mocks.confirm).toHaveBeenCalledWith("a".repeat(64));
    expect(query<HTMLInputElement>('input[type="checkbox"]').checked).toBe(
      true
    );
    await click(query('input[type="checkbox"]'));
    expect(query<HTMLInputElement>('input[type="checkbox"]').checked).toBe(
      false
    );
    expect(mocks.change).toHaveBeenLastCalledWith(1, {
      x: 0.1,
      y: 0,
      width: 0.8,
      height: 0.15,
    });
  });
  it("retires preview proof on error and only recovers after every current native page freshly renders", async () => {
    await render({ pages: { 1: null, 2: null } });
    await click(button("Render actual page 1"));
    await click(button("Render actual page 2"));
    await click(query('input[type="checkbox"]'));
    await click(button("Fail actual preview"));
    expect(mocks.failed).toHaveBeenCalledOnce();
    expect(query<HTMLInputElement>('input[type="checkbox"]').checked).toBe(
      false
    );
    expect(query<HTMLInputElement>('input[type="checkbox"]').disabled).toBe(
      true
    );
    await click(button("Render actual page 1"));
    expect(query<HTMLInputElement>('input[type="checkbox"]').disabled).toBe(
      true
    );
    await click(button("Render actual page 2"));
    expect(query<HTMLInputElement>('input[type="checkbox"]').disabled).toBe(
      false
    );
    await click(query('input[type="checkbox"]'));
    expect(mocks.confirm).toHaveBeenCalledTimes(2);
  });
  it("makes nonselected page overlays noninteractive while retaining actual view of every page", async () => {
    await render();
    await click(button("Render actual page 1"));
    await click(button("Render actual page 2"));
    expect(query('[data-header-selection-page="1"]').style.pointerEvents).toBe(
      "auto"
    );
    expect(query('[data-header-selection-page="2"]').style.pointerEvents).toBe(
      "none"
    );
    await page(2);
    expect(query('[data-header-selection-page="1"]').style.pointerEvents).toBe(
      "none"
    );
    expect(query('[data-header-selection-page="2"]').style.pointerEvents).toBe(
      "auto"
    );
  });
});

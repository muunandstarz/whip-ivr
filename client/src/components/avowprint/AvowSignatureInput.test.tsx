// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AvowSignatureInput } from "./AvowSignatureInput";
import { parseAvowDrawnSignature } from "@shared/avowprintSignature";
import { AVOW_TYPED_SIGNATURE_CLASS_NAME } from "./avowTypedSignature";
let host: HTMLDivElement, root: Root;
const changes = vi.fn();
const ink = {
  clearRect: vi.fn(),
  beginPath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  stroke: vi.fn(),
};
function Harness() {
  const [value, setValue] = useState("");
  return (
    <>
      <AvowSignatureInput
        id="synthetic-signature"
        value={value}
        onChange={v => {
          setValue(v);
          changes(v);
        }}
      />
      <output>{value}</output>
    </>
  );
}
async function click(text: string) {
  const node = Array.from(host.querySelectorAll("button")).find(
    n => n.textContent === text
  )!;
  await act(async () => node.click());
}
async function gesture(
  type: string,
  x: number,
  y: number,
  pointerType = "mouse",
  pointerId = 1
) {
  const pad = host.querySelector("canvas")!;
  await act(async () =>
    pad.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        clientX: x,
        clientY: y,
        pointerId,
        pointerType,
        button: 0,
      })
    )
  );
}
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  changes.mockReset();
  Object.values(ink)
    .filter(vi.isMockFunction)
    .forEach(mock => mock.mockClear());
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    ink as unknown as CanvasRenderingContext2D
  );
  vi.spyOn(
    HTMLCanvasElement.prototype,
    "getBoundingClientRect"
  ).mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 600,
    bottom: 180,
    width: 600,
    height: 180,
    toJSON() {},
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Harness />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("native bounded signature canvas", () => {
  it("keeps drawn and typed mark controls inside the same paper theme boundary", async () => {
    const boundary = host.querySelector("[data-avow-signature-input]");
    expect(boundary).not.toBeNull();
    expect(boundary!.contains(host.querySelector("canvas"))).toBe(true);
    await click("Type signature");
    expect(host.querySelector("[data-avow-signature-input]")).toBe(boundary);
    expect(boundary!.contains(host.querySelector("input"))).toBe(true);
    expect(changes).toHaveBeenCalledWith("");
  });

  it.each(["mouse", "touch", "pen"])(
    "draws meaningful %s strokes and emits only valid normalized vectors",
    async pointerType => {
      await click("Draw signature");
      expect(host.querySelector("canvas")?.style.touchAction).toBe("none");
      await gesture("pointerdown", 30, 100, pointerType);
      for (const [x, y] of [
        [100, 30],
        [200, 120],
        [300, 40],
        [500, 110],
      ])
        await gesture("pointermove", x, y, pointerType);
      await gesture("pointerup", 530, 100, pointerType);
      const encoded = host.querySelector("output")!.textContent!;
      const decoded = parseAvowDrawnSignature(encoded);
      expect(decoded.points).toBe(6);
      expect(decoded.paths[0][0]).toEqual([0.05, 0.556]);
      expect(ink.lineTo).toHaveBeenCalled();
      expect(ink.stroke).toHaveBeenCalled();
      expect(encoded).not.toMatch(/data:|svg|https:/);
      await click("Clear signature");
      expect(host.querySelector("output")!.textContent).toBe("");
      expect(host.textContent).toContain("Drawing cleared");
    }
  );
  it("rejects taps and tiny ink, ignores secondary pointers and discards cancelled gestures", async () => {
    await click("Draw signature");
    await gesture("pointerdown", 10, 10);
    await gesture("pointerup", 10, 10);
    expect(host.querySelector("output")!.textContent).toBe("");
    await gesture("pointerdown", 20, 30);
    await gesture("pointermove", 100, 110, "touch", 2);
    await gesture("pointermove", 200, 30);
    await gesture("pointercancel", 200, 30);
    expect(host.querySelector("output")!.textContent).toBe("");
    expect(host.textContent).toContain("Add more strokes");
  });
  it("keeps typed keyboard fallback reachable and clears method changes", async () => {
    expect(host.querySelector("canvas")).not.toBeNull();
    await click("Type signature");
    const input = host.querySelector("input")!;
    expect(input.classList.contains(AVOW_TYPED_SIGNATURE_CLASS_NAME)).toBe(
      true
    );
    expect(input.className).not.toMatch(/font-serif|italic/);
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!.call(input, "Synthetic Typed Name");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelector("output")!.textContent).toBe(
      "Synthetic Typed Name"
    );
    await click("Draw signature");
    expect(host.querySelector("input")).toBeNull();
    expect(host.textContent).toContain(
      "For keyboard entry, choose Type signature"
    );
    await click("Type signature");
    expect(host.querySelector("input")!.value).toBe("");
    expect(host.querySelector("canvas")).toBeNull();
  });
  it("styles existing adopted text without encoding or changing its value and retains accessibility", async () => {
    const value = "  José O’Connor-Smith  ";
    await act(async () =>
      root.render(
        <AvowSignatureInput
          id="typed-real-font"
          value={value}
          onChange={changes}
          required
          invalid
          describedBy="typed-help"
          disabled
        />
      )
    );
    const input = host.querySelector("input")!;
    expect(input.value).toBe(value);
    expect(input.classList.contains(AVOW_TYPED_SIGNATURE_CLASS_NAME)).toBe(
      true
    );
    expect(input.getAttribute("aria-required")).toBe("true");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe("typed-help");
    expect(input.disabled).toBe(true);
    expect(input.maxLength).toBe(256);
    expect(changes).not.toHaveBeenCalled();
    expect(host.querySelector("canvas, img")).toBeNull();
  });
  it("clamps outside pointer coordinates and serializes within the shared cap", async () => {
    await click("Draw signature");
    await gesture("pointerdown", -100, -100);
    for (const [x, y] of [
      [100, 30],
      [200, 120],
      [300, 40],
    ])
      await gesture("pointermove", x, y);
    await gesture("pointerup", 900, 300);
    const result = parseAvowDrawnSignature(
      host.querySelector("output")!.textContent!
    );
    expect(result.paths[0][0]).toEqual([0, 0]);
    expect(result.paths[0].at(-1)).toEqual([1, 1]);
  });
  it("retires capture and prevents transient gestures committing after Clear, mode change, disabling or unmount", async () => {
    const captured = new Set<number>();
    const prototype = HTMLCanvasElement.prototype;
    Object.defineProperty(prototype, "setPointerCapture", {
      configurable: true,
      value: (id: number) => captured.add(id),
    });
    Object.defineProperty(prototype, "hasPointerCapture", {
      configurable: true,
      value: (id: number) => captured.has(id),
    });
    const released = vi.fn((id: number) => captured.delete(id));
    Object.defineProperty(prototype, "releasePointerCapture", {
      configurable: true,
      value: released,
    });
    const begin = async () => {
      await gesture("pointerdown", 30, 100);
      for (const [x, y] of [
        [100, 30],
        [200, 120],
        [300, 40],
      ])
        await gesture("pointermove", x, y);
    };
    await begin();
    await click("Clear signature");
    expect(released).toHaveBeenCalledWith(1);
    await gesture("pointerup", 500, 100);
    expect(host.querySelector("output")!.textContent).toBe("");
    await begin();
    await click("Type signature");
    expect(captured.size).toBe(0);
    await click("Draw signature");
    await begin();
    await act(async () =>
      root.render(
        <AvowSignatureInput
          id="synthetic-signature"
          value=""
          onChange={changes}
          disabled
        />
      )
    );
    expect(captured.size).toBe(0);
    const before = changes.mock.calls.length;
    await gesture("pointerup", 500, 100);
    expect(changes).toHaveBeenCalledTimes(before);
    await act(async () =>
      root.render(
        <AvowSignatureInput
          id="synthetic-signature"
          value=""
          onChange={changes}
        />
      )
    );
    await begin();
    await act(async () => root.unmount());
    expect(captured.size).toBe(0);
    root = createRoot(host);
    delete (prototype as unknown as Record<string, unknown>).setPointerCapture;
    delete (prototype as unknown as Record<string, unknown>).hasPointerCapture;
    delete (prototype as unknown as Record<string, unknown>)
      .releasePointerCapture;
  });
});

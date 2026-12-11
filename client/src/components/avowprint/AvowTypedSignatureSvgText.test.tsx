// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AvowTypedSignatureSvgText } from "./AvowTypedSignatureSvgText";

let host: HTMLDivElement, root: Root;
let fontsDescriptor: PropertyDescriptor | undefined;
let ready: () => void;
const load = vi.fn();
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fontsDescriptor = Object.getOwnPropertyDescriptor(document, "fonts");
  load.mockReset().mockReturnValue(
    new Promise<void>(resolve => {
      ready = resolve;
    })
  );
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { load },
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  if (fontsDescriptor)
    Object.defineProperty(document, "fonts", fontsDescriptor);
  else delete (document as unknown as Record<string, unknown>).fonts;
  vi.unstubAllGlobals();
});
async function mount(value = "Synthetic gyp JQ", width = 160, height = 19) {
  await act(async () =>
    root.render(
      <svg viewBox={`0 0 ${width} ${height}`}>
        <AvowTypedSignatureSvgText
          value={value}
          width={width}
          height={height}
        />
      </svg>
    )
  );
}
describe("natural local-script SVG fit", () => {
  it("loads only the local face, then centers a measured glyph box without horizontal glyph scaling", async () => {
    await mount();
    const text = host.querySelector("text")!;
    const initial = Number(text.getAttribute("font-size"));
    const x = Number(text.getAttribute("x"));
    const y = Number(text.getAttribute("y"));
    Object.defineProperty(text, "getBBox", {
      value: () => ({
        x: x - initial * 3,
        y: y - initial * 0.8,
        width: initial * 7,
        height: initial * 1.3,
      }),
    });
    expect(load).toHaveBeenCalledWith('24px "Avow Allura"');
    expect(load.mock.calls[0]).toHaveLength(1);
    await act(async () => {
      ready();
      await Promise.resolve();
    });
    const size = Number(text.getAttribute("font-size"));
    expect(size).toBeGreaterThan(initial);
    expect(size * 7).toBeLessThanOrEqual(154.001);
    expect(size * 1.3).toBeLessThanOrEqual(15.001);
    const left = Number(text.getAttribute("x")) - 3 * size;
    const top = Number(text.getAttribute("y")) - 0.8 * size;
    expect(left + (7 * size) / 2).toBeCloseTo(80);
    expect(top + (1.3 * size) / 2).toBeCloseTo(9.5);
    expect(text.hasAttribute("textLength")).toBe(false);
    expect(text.hasAttribute("lengthAdjust")).toBe(false);
    expect(text.hasAttribute("transform")).toBe(false);
    expect(text.textContent).toBe("Synthetic gyp JQ");
    expect(host.querySelector("canvas, img")).toBeNull();
  });
  it("keeps a bounded natural-proportion fallback when SVG measurement is unavailable and resets for a new value", async () => {
    await mount("W".repeat(256), 150, 15.5);
    const text = host.querySelector("text")!;
    await act(async () => {
      ready();
      await Promise.resolve();
    });
    const size = Number(text.getAttribute("font-size"));
    expect(size).toBeGreaterThan(0);
    expect(size * (256 * 2.2 + 2)).toBeLessThanOrEqual(144.001);
    expect(size * 1.75).toBeLessThanOrEqual(11.501);
    await mount("AL", 150, 15.5);
    expect(Number(text.getAttribute("font-size"))).toBeGreaterThan(size);
    expect(text.textContent).toBe("AL");
    expect(text.getAttribute("font-family")).toBe('"Avow Allura", cursive');
  });
});

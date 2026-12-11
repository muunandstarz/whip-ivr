// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvowField } from "@shared/avowprint";
import { encodeAvowDrawnSignature } from "@shared/avowprintSignature";
import { AvowSigningOverlay } from "./AvowSigningOverlay";
import {
  AVOW_TYPED_SIGNATURE_CLASS_NAME,
  AVOW_TYPED_SIGNATURE_FONT_FAMILY,
} from "./avowTypedSignature";
const field = (
  id: string,
  type: AvowField["type"],
  page = 2,
  recipientId = "synthetic-signer"
): AvowField => ({
  id,
  type,
  page,
  recipientId,
  x: 12,
  y: 64,
  width: 31,
  height: 8,
  required: true,
  label: `Synthetic ${id}`,
});
const page = { pageNumber: 2, pageCount: 3, width: 600, height: 800 };
let host: HTMLDivElement, root: Root;
async function mount(
  props: Partial<React.ComponentProps<typeof AvowSigningOverlay>> = {}
) {
  await act(async () =>
    root.render(
      <AvowSigningOverlay
        page={page}
        fields={[field("signature", "signature")]}
        recipientId="synthetic-signer"
        values={{}}
        name="Synthetic Signer"
        date="Date at final signing"
        interactive
        {...props}
      />
    )
  );
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
describe("page-local public signing overlays", () => {
  it("anchors only this recipient's rendered-page fields at unchanged normalized percentages", async () => {
    const onSelectField = vi.fn();
    await mount({
      fields: [
        field("signature", "signature"),
        field("other-page", "text", 1),
        field("foreign-secret", "text", 2, "someone-else"),
      ],
      onSelectField,
    });
    const target = host.querySelector<HTMLButtonElement>("button")!;
    expect(host.querySelectorAll("button")).toHaveLength(1);
    expect(target.type).toBe("button");
    expect(target.style.left).toBe("12%");
    expect(target.style.top).toBe("64%");
    expect(target.style.width).toBe("31%");
    expect(target.style.height).toBe("8%");
    expect(target.getAttribute("aria-label")).toContain("page 2 · required");
    expect(target.getAttribute("aria-haspopup")).toBe("dialog");
    await act(async () => target.click());
    expect(onSelectField).toHaveBeenCalledWith(field("signature", "signature"));
    expect(host.textContent).not.toContain("foreign-secret");
  });
  it("shows the actual typed value in a bounded text viewport, including zoom dimensions", async () => {
    const actual = "Synthetic Very Long Typed Name";
    await mount({
      values: { signature: actual },
      page: { ...page, width: 1200, height: 1600 },
    });
    const svg = host.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 372 128");
    expect(svg.textContent).toBe(actual);
    const text = host.querySelector("text")!;
    expect(text.getAttribute("font-family")).toBe(
      AVOW_TYPED_SIGNATURE_FONT_FAMILY
    );
    expect(text.classList.contains(AVOW_TYPED_SIGNATURE_CLASS_NAME)).toBe(true);
    expect(text.getAttribute("font-style")).toBe("normal");
    expect(
      Number(host.querySelector("text")!.getAttribute("textLength"))
    ).toBeLessThanOrEqual(366);
    expect(host.innerHTML).not.toContain("certificate");
  });
  it("uses only canonical bounded vectors and never displays reserved codec prefixes", async () => {
    const drawing = encodeAvowDrawnSignature([
      [
        [0.05, 0.7],
        [0.2, 0.1],
        [0.4, 0.8],
        [0.85, 0.3],
      ],
    ]);
    await mount({ values: { signature: drawing } });
    const points = host
      .querySelector("polyline")!
      .getAttribute("points")!
      .split(" ")
      .map(point => point.split(",").map(Number));
    const expected = [
      [30, 126],
      [120, 18],
      [240, 144],
      [510, 54],
    ];
    points.forEach((point, index) =>
      point.forEach((coordinate, axis) =>
        expect(coordinate).toBeCloseTo(expected[index][axis], 8)
      )
    );
    expect(
      host.querySelector(
        'svg[aria-label="Your drawn signature on the document"]'
      )
    ).not.toBeNull();
    expect(host.innerHTML).not.toContain("avow-draw:");
    expect(host.querySelector("canvas, img")).toBeNull();
    await mount({ values: { signature: "avow-draw:v2:<script>bad</script>" } });
    expect(host.querySelector("svg, script, img")).toBeNull();
    expect(host.textContent).not.toContain("avow-draw:");
  });
  it("renders text, initials, checkbox, invitation name and an honest server date", async () => {
    await mount({
      fields: [
        field("text", "text"),
        field("initials", "initials"),
        field("checkbox", "checkbox"),
        field("name", "name"),
        field("date", "date"),
      ],
      values: {
        text: "Synthetic answer",
        initials: "SS",
        checkbox: true,
        name: "ATTACK",
        date: "1900-01-01",
      },
    });
    expect(host.textContent).toContain("Synthetic answer");
    expect(host.textContent).toContain("SS");
    expect(host.textContent).toContain("✓");
    expect(host.textContent).toContain("Synthetic Signer");
    expect(host.textContent).toContain("Date at final signing");
    expect(host.textContent).not.toMatch(/ATTACK|1900-01-01/);
    const initials = host.querySelector(
      '[data-avow-field-target="initials"] text'
    )!;
    expect(initials.getAttribute("font-family")).toBe(
      AVOW_TYPED_SIGNATURE_FONT_FAMILY
    );
    expect(initials.textContent).toBe("SS");
    for (const id of ["name", "date"])
      expect(
        host
          .querySelector(`[data-avow-field-preview="${id}"] text`)!
          .getAttribute("font-family")
      ).toBe("Arial, sans-serif");
    expect(
      host
        .querySelector('[data-avow-field-target="text"] text')!
        .getAttribute("font-family")
    ).toBe("Arial, sans-serif");
  });
  it("never turns encoded drawn initials into signature ink", async () => {
    const drawing = encodeAvowDrawnSignature([
      [
        [0.05, 0.7],
        [0.2, 0.1],
        [0.4, 0.8],
        [0.85, 0.3],
      ],
    ]);
    await mount({
      fields: [field("initials", "initials")],
      values: { initials: drawing },
    });
    expect(host.querySelector("svg, text, polyline, canvas, img")).toBeNull();
    expect(host.textContent).not.toContain("avow-draw:");
  });
  it("never makes automatic name or date fields clickable, focusable or dialog triggers", async () => {
    const onSelectField = vi.fn();
    await mount({
      fields: [field("name", "name"), field("date", "date")],
      selectedFieldId: "name",
      onSelectField,
    });
    expect(
      host.querySelector("button, input, [tabindex], [aria-haspopup]")
    ).toBeNull();
    expect(host.querySelector("[data-avow-field-target]")).toBeNull();
    for (const id of ["name", "date"]) {
      const preview = host.querySelector<HTMLElement>(
        `[data-avow-field-preview="${id}"]`
      )!;
      expect(preview.tagName).toBe("DIV");
      expect(preview.getAttribute("role")).toBe("img");
      expect(preview.getAttribute("aria-label")).toContain("server supplied");
      expect(preview.classList.contains("pointer-events-none")).toBe(true);
      expect(preview.classList.contains("ring-2")).toBe(false);
      await act(async () => preview.click());
    }
    expect(onSelectField).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Synthetic Signer");
    expect(host.textContent).toContain("Date at final signing");
  });
  it("keeps signatures, initials, text and checkboxes clickable beside automatic previews", async () => {
    const onSelectField = vi.fn();
    const types = ["signature", "initials", "text", "checkbox"] as const;
    await mount({
      fields: [
        ...types.map(type => field(type, type)),
        field("name", "name"),
        field("date", "date"),
      ],
      onSelectField,
    });
    expect(host.querySelectorAll("button")).toHaveLength(4);
    expect(host.querySelectorAll("[data-avow-field-preview]")).toHaveLength(2);
    for (const type of types) {
      const target = host.querySelector<HTMLButtonElement>(
        `[data-avow-field-target="${type}"]`
      )!;
      expect(target.getAttribute("aria-haspopup")).toBe("dialog");
      await act(async () => target.click());
      expect(onSelectField).toHaveBeenLastCalledWith(field(type, type));
    }
  });
  it("keeps local entries read-only after signing without inventing a drawing on a new session", async () => {
    await mount({
      interactive: false,
      values: { signature: "Synthetic Retained Signature" },
      fields: [
        field("signature", "signature"),
        field("not-retained", "signature"),
        field("name", "name"),
      ],
    });
    expect(host.querySelector("button")).toBeNull();
    expect(
      host.querySelector('[data-avow-field-preview="signature"]')?.textContent
    ).toBe("Synthetic Retained Signature");
    expect(
      host.querySelector('[data-avow-field-preview="not-retained"]')
    ).toBeNull();
    expect(
      host.querySelector('[data-avow-field-preview="name"]')?.textContent
    ).toBe("Synthetic Signer");
  });
});

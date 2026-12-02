// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ClaimsDeskScope,
  ClaimsDeskSnapshot,
} from "@shared/claimsDeskMetrics";
vi.mock("../../../server/db", () => ({
  getDb: vi.fn(() => {
    throw new Error("No DB in canonical UI tests");
  }),
}));
import { deriveClaimsDeskSnapshot } from "../../../server/claimsDeskMetrics";
import CanonicalPerformancePeriod from "./CanonicalPerformancePeriod";
const scope: ClaimsDeskScope = {
  kind: "all",
  handlerId: null,
  handlerName: null,
  sourceHandlerIds: [],
};
let root: Root, container: HTMLDivElement;
let snapshot: ClaimsDeskSnapshot;
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  snapshot = deriveClaimsDeskSnapshot(
    { handlers: [], calls: [], intakes: [], callbacks: [] },
    { period: "q1", year: 2027 },
    new Date("2026-12-08T18:00:00Z"),
    scope
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
describe("Canonical calendar UI evidence boundaries", () => {
  it("explains an absent optional performance contract without guessing a timing or substitute window", async () => {
    snapshot.performance = undefined;
    await act(async () =>
      root.render(
        React.createElement(CanonicalPerformancePeriod, {
          snapshot,
          showSelected: true,
          onChoose: vi.fn(),
          onPeriod: vi.fn(),
        })
      )
    );
    expect(container.textContent).toContain("unavailable from this snapshot");
    expect(container.textContent).toContain("No substitute window or timing");
    expect(container.querySelector("table")).toBeNull();
  });
  it("renders future unavailable cells, explicit headers and a keyboard-focusable scroll region", async () => {
    await act(async () =>
      root.render(
        React.createElement(CanonicalPerformancePeriod, {
          snapshot,
          showSelected: true,
          onChoose: vi.fn(),
          onPeriod: vi.fn(),
        })
      )
    );
    expect(container.textContent).toContain("Future period · not yet observed");
    expect(
      container.querySelector('[aria-label="Selected calendar period counts"]')
        ?.textContent
    ).toContain("Unavailable");
    expect(
      container
        .querySelector('[aria-label="YTD month evidence table"]')
        ?.getAttribute("tabindex")
    ).toBe("0");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(12);
    expect(container.querySelectorAll('thead th[scope="col"]')).toHaveLength(6);
    expect(container.querySelectorAll('tbody th[scope="row"]')).toHaveLength(
      12
    );
    expect(container.textContent).not.toContain("0% · 0 /");
    expect(container.textContent).toContain(
      "Historical availability: unavailable"
    );
  });
});

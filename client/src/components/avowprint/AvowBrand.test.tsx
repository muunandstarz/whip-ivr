// @vitest-environment happy-dom
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AvowBrand, AVOWPRINT_LOGO } from "./AvowBrand";
import { AvowLibrary } from "./AvowLibrary";

function markup(node: React.ReactNode) {
  const element = document.createElement("div");
  element.innerHTML = renderToStaticMarkup(node);
  return element;
}
const defaults = {
  kind: "standalone" as const,
  query: "",
  onQuery: vi.fn(),
  onCreate: vi.fn(),
  onOpen: vi.fn(),
  onRetry: vi.fn(),
  creating: false,
  loading: false,
  error: null,
};

describe("Official AvowPrint presentation", () => {
  it("uses the owner's fixed same-origin top wordmark with accurate ratio and no referrer", () => {
    const img = markup(<AvowBrand />).querySelector("img")!;
    expect(img.getAttribute("src")).toBe(AVOWPRINT_LOGO);
    expect(AVOWPRINT_LOGO).toMatch(
      /^\/manus-storage\/public\/avowprint-official-wordmark_/
    );
    expect(img.alt).toBe("AvowPrint");
    expect(img.width).toBe(1129);
    expect(img.height).toBe(192);
    expect(img.getAttribute("referrerPolicy")).toBe("no-referrer");
    expect(img.getAttribute("draggable")).toBe("false");
  });
  it("keeps Whip attribution and supports dark inversion without redrawing the mark", () => {
    const el = markup(<AvowBrand className="test-brand" />);
    expect(el.textContent).toContain("Whip");
    expect(el.querySelector(".test-brand")).not.toBeNull();
    expect(el.querySelector("img")!.classList.contains("dark:invert")).toBe(
      true
    );
  });
  it("never inverts the accountless public logo under parent dark themes", () => {
    expect(
      markup(<AvowBrand publicMode />)
        .querySelector("img")!
        .classList.contains("dark:invert")
    ).toBe(false);
  });
  it("keeps creation pending disabled and preserves the original action label", () => {
    const el = markup(<AvowLibrary {...defaults} creating files={[]} />);
    const button = Array.from(el.querySelectorAll("button")).find(
      b => b.textContent === "Creating…"
    )!;
    expect(button.disabled).toBe(true);
    expect(
      el.querySelector('a[href="/doc-generator?tab=tl-settlement"]')
    ).not.toBeNull();
  });
  it("does not show stale rows or a false empty state before current-mount data arrives", () => {
    const el = markup(<AvowLibrary {...defaults} loading />);
    expect(el.querySelector('[role="status"]')?.textContent).toContain(
      "Loading your files"
    );
    expect(el.textContent).not.toContain("Your next signature starts here");
    expect(el.querySelectorAll(".avow-file-row")).toHaveLength(0);
  });
  it("distinguishes a real empty library from an empty search", () => {
    expect(
      markup(<AvowLibrary {...defaults} files={[]} />).textContent
    ).toContain("Your next signature starts here");
    expect(
      markup(<AvowLibrary {...defaults} files={[]} query="unmatched" />)
        .textContent
    ).toContain("No matching files");
  });
  it("shows actual file metadata and status without invented signed counts", () => {
    const file = {
      id: "fictional", title: "Reviewed agreement", claimNumber: null,
      avowId: "AP-FICTIONAL", status: "preview_ready" as const, updatedAt: 1796691600000,
      signing: { awaitingSignatures: false, latestCompleted: { id: "retained-request", versionNumber: 1,
        completedUrl: "/api/avowprint/requests/retained-request/completed", auditUrl: "/api/avowprint/requests/retained-request/audit" } },
    };
    const before = structuredClone(file);
    const el = markup(
      <AvowLibrary
        {...defaults}
        files={[file]}
      />
    );
    expect(el.querySelectorAll(".avow-file-row")).toHaveLength(1);
    expect(el.textContent).toContain("Reviewed agreement");
    expect(el.textContent).toContain("Independent document");
    expect(el.textContent).not.toContain("AP-FICTIONAL");
    expect(el.querySelector('button[aria-label="Open file: Reviewed agreement"]')).not.toBeNull();
    const audit = el.querySelector('a[aria-label="Download audit record, version 1, Reviewed agreement"]')!;
    expect(audit.getAttribute("href")).toBe(file.signing.latestCompleted.auditUrl);
    expect(audit.hasAttribute("download")).toBe(true);
    expect(audit.getAttribute("rel")).toBe("noopener noreferrer");
    expect(el.querySelector('a[aria-label="Download signed PDF, version 1, Reviewed agreement"]')?.getAttribute("href")).toBe(file.signing.latestCompleted.completedUrl);
    expect(file).toEqual(before); expect(file.avowId).toBe("AP-FICTIONAL");
    expect(el.textContent).toContain("PDF generated");
    expect(el.textContent).not.toContain("100% secure");
    expect(el.textContent).not.toContain("Adobe certified");
  });
  it("escapes untrusted file titles and keeps retry errors visible", () => {
    const el = markup(
      <AvowLibrary
        {...defaults}
        error="Unable to load"
        files={[
          {
            id: "fictional",
            title: "<script>alert(1)</script>",
            claimNumber: "TEST",
            avowId: "AP-TEST",
            status: "draft",
            updatedAt: 1796691600000,
          },
        ]}
      />
    );
    expect(el.querySelector("script")).toBeNull();
    expect(el.textContent).toContain("<script>alert(1)</script>");
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      "Unable to loadRetry"
    );
  });
  it("preserves the embedded TL heading and original standalone destination", () => {
    const el = markup(
      <AvowLibrary {...defaults} kind="total_loss" files={[]} />
    );
    expect(el.querySelector("h1")?.textContent).toBe(
      "Total Loss file library"
    );
    expect(el.querySelector('a[href="/avowprint"]')).not.toBeNull();
    expect(el.querySelector('[aria-label="How AvowPrint works"]')).toBeNull();
  });
});

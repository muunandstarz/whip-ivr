// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import original from "./DeniedClaimEscalation.source.fixture.json";
import {
  ATTORNEYS,
  CHECKLIST_REQUIRED,
  CHECKLIST_OBTAIN,
  CHECKLIST_OPTIONAL,
  DECISION_ROWS,
  DOI_LINKS,
  EMPTY_CONTEXT,
  SITUATIONS,
  TEMPLATE_REFERENCES,
  buildAttorneyContact,
  buildSituationChecklist,
  buildReviewNotes,
  checklistReadiness,
  copyLocalText,
  filterAttorneys,
  matchesSearch,
} from "./deniedEscalationWorkflow";

vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) =>
    React.createElement("main", { "data-test-shell": "whip" }, children),
}));
const api = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    kb: {
      analyzeEscalation: {
        useMutation: () => ({ mutateAsync: api.mutateAsync }),
      },
    },
  },
}));
import DeniedClaimEscalation from "./DeniedClaimEscalation";

let container: HTMLDivElement;
let root: Root;
let writeText: ReturnType<typeof vi.fn>;
const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  container.querySelector<T>(`#${id}`)!;
const button = (name: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    item =>
      item.textContent?.trim() === name ||
      item.getAttribute("aria-label") === name
  )!;
const cards = () =>
  Array.from(container.querySelectorAll<HTMLElement>("[data-attorney]"));
async function click(element: HTMLElement) {
  await act(async () => element.click());
}
async function input(id: string, value: string) {
  await act(async () => {
    const element = byId<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >(id);
    const prototype =
      element.tagName === "SELECT"
        ? HTMLSelectElement.prototype
        : element.tagName === "TEXTAREA"
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(
      element,
      value
    );
    element.dispatchEvent(
      new Event(element.tagName === "SELECT" ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
async function escape(id: string) {
  await act(async () =>
    byId(id).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    )
  );
}
function normalizedText() {
  return container.textContent!.replace(/\s+/g, " ").trim();
}

beforeEach(async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  api.mutateAsync.mockReset();
  writeText = vi.fn().mockResolvedValue(undefined);
  vi.spyOn(navigator, "clipboard", "get").mockReturnValue({
    writeText,
  } as unknown as Clipboard);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(React.createElement(DeniedClaimEscalation))
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.documentElement.className = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Denied escalation faithful bounded local workflow", () => {
  it("uses exactly one existing shell and real ResourcePageFrame, with reference and document escape routes", () => {
    expect(container.querySelectorAll('[data-test-shell="whip"]')).toHaveLength(
      1
    );
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(
      container.querySelector('a[href="/reference-hub"]')?.textContent
    ).toContain("Reference Hub");
    expect(
      container.querySelector('a[href="/doc-generator?tab=blank-letterhead"]')
        ?.textContent
    ).toBe("Open Document Generator");
    expect(cards()).toHaveLength(3);
    expect(byId("escalation-readiness").textContent).toContain(
      "0 of 7 required items confirmed locally"
    );
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(
      13
    );
    expect(normalizedText()).toContain("not saved");
  });

  it("preserves every authoritative source phrase and all 12 exact contacts/URLs", async () => {
    await click(button("Expand all situations"));
    expect(CHECKLIST_REQUIRED).toEqual(original.checklists.CHECKLIST_REQUIRED);
    expect(CHECKLIST_OBTAIN).toEqual(original.checklists.CHECKLIST_OBTAIN);
    expect(CHECKLIST_OPTIONAL).toEqual(original.checklists.CHECKLIST_OPTIONAL);
    expect(DECISION_ROWS).toEqual(original.decisionRows);
    for (const phrase of original.text)
      expect(normalizedText(), phrase).toContain(phrase);
    const hrefs = Array.from(container.querySelectorAll("a")).map(item =>
      item.getAttribute("href")
    );
    for (const href of original.links) expect(hrefs, href).toContain(href);
    expect(cards().map(card => card.querySelector("h3")?.textContent)).toEqual([
      "Jack D. Lapidus",
      "Sandy Topkin",
      "Kimberly D. Stevens",
    ]);
    for (const [index, attorney] of ATTORNEYS.entries()) {
      const card = cards()[index];
      expect(
        Array.from(card.querySelectorAll("dd")).map(item => item.textContent)
      ).toEqual([
        attorney.phone,
        attorney.email,
        attorney.office,
        attorney.bar,
      ]);
      expect(card.querySelector("p.italic")?.textContent).toBe(
        attorney.description
      );
    }
    expect(container.querySelectorAll('a[href^="mailto:"]')).toHaveLength(1);
    expect(container.querySelectorAll('a[href^="tel:"]')).toHaveLength(2);
  });

  it("preserves all seven decision matrix rows in both desktop and readable mobile views", () => {
    const section = byId("escalation-matrix").parentElement!;
    const rows = Array.from(section.querySelectorAll("tbody tr")).map(row =>
      Array.from(row.querySelectorAll("td")).map(cell => cell.textContent)
    );
    expect(rows).toEqual(DECISION_ROWS);
    expect(
      Array.from(section.querySelectorAll("article h3")).map(
        item => item.textContent
      )
    ).toEqual(DECISION_ROWS.map(row => row[4]));
    expect(section.querySelector("table")?.className).toContain("text-sm");
    expect(section.querySelectorAll('th[scope="col"]')).toHaveLength(5);
  });

  it("searches all guidance and contacts, reports true empty state and retains working context/checklist", async () => {
    await input("escalation-claim", "SYNTHETIC-CLAIM-0001");
    await click(
      container.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    );
    await input("escalation-search", "  POLICE REPORT  ");
    const shortcuts = container.querySelector(
      'nav[aria-label="Escalation section shortcuts"]'
    )!;
    expect(shortcuts.textContent).toContain("Pre-Escalation Checklist");
    expect(shortcuts.textContent).toContain("Litigation & Suit Referral");
    await input("escalation-search", "lapidus");
    expect(shortcuts.textContent).toBe("Retained Attorneys");
    await click(shortcuts.querySelector("button")!);
    expect(document.activeElement).toBe(byId("escalation-attorneys"));
    await input("escalation-search", "no-such-guidance-xyz");
    expect(byId("escalation-results").textContent).toBe(
      "No matching guidance sections"
    );
    expect(shortcuts.querySelectorAll("button")).toHaveLength(0);
    expect(cards()).toHaveLength(3);
    expect(byId<HTMLInputElement>("escalation-claim").value).toBe(
      "SYNTHETIC-CLAIM-0001"
    );
    expect(byId("escalation-readiness").textContent).toContain("1 of 7");
    await click(button("Show all guidance"));
    expect(byId<HTMLInputElement>("escalation-search").value).toBe("");
    expect(document.activeElement).toBe(byId("escalation-search"));
    await input("escalation-search", "deadline");
    await escape("escalation-search");
    expect(byId<HTMLInputElement>("escalation-search").value).toBe("");
  });

  it("selects situations without repeating context input, opens readable guidance and retains disclosure keyboard contracts", async () => {
    await input("escalation-situation", "no-response");
    const trigger = byId<HTMLButtonElement>(
      "escalation-situation-no-response-trigger"
    );
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(byId("escalation-situation-no-response-content").hidden).toBe(false);
    expect(
      byId("escalation-situation-no-response-content").textContent
    ).toContain("Day 7 → 21 → 30 → 45");
    await click(button("Read selected situation guidance"));
    expect(document.activeElement).toBe(trigger);
    await click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(byId("escalation-situation-no-response-content").hidden).toBe(true);
    await click(button("Expand all situations"));
    for (const situation of SITUATIONS)
      expect(
        byId(`escalation-situation-${situation.id}-trigger`).getAttribute(
          "aria-expanded"
        )
      ).toBe("true");
    await click(button("Collapse all situations"));
    for (const situation of SITUATIONS)
      expect(byId(`escalation-situation-${situation.id}-content`).hidden).toBe(
        true
      );
    expect(byId<HTMLSelectElement>("escalation-situation").value).toBe(
      "no-response"
    );
  });

  it("counts only the original seven required items and never treats checked evidence as an approval", async () => {
    const checkboxes = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    );
    for (const checkbox of checkboxes.slice(7)) await click(checkbox);
    expect(byId("escalation-readiness").textContent).toContain("0 of 7");
    for (const checkbox of checkboxes.slice(0, 7)) await click(checkbox);
    expect(byId("escalation-readiness").textContent).toContain("7 of 7");
    expect(byId("escalation-readiness").textContent).toContain(
      "not authorization to escalate"
    );
    expect(normalizedText()).toContain(
      "Police report (required if one was filed)"
    );
    await click(checkboxes[5]);
    expect(byId("escalation-readiness").textContent).toContain(
      "1 required items missing — hold for documentation"
    );
  });

  it("filters DOI and original counsel together by market without inventing missing market coverage", async () => {
    await input("escalation-market", "FL");
    expect(cards().map(card => card.dataset.attorney)).toEqual(["topkin"]);
    expect(
      container.querySelectorAll('a[aria-label*="DOI complaint site"]')
    ).toHaveLength(1);
    expect(
      container
        .querySelector('a[aria-label*="DOI complaint site"]')
        ?.getAttribute("href")
    ).toBe(DOI_LINKS.find(item => item.code === "FL")!.url);
    await input("escalation-market", "IL");
    expect(cards()).toHaveLength(0);
    expect(normalizedText()).toContain(
      "This does not mean no counsel is available."
    );
    await click(button("Show all retained attorneys"));
    expect(cards()).toHaveLength(3);
    expect(byId<HTMLSelectElement>("escalation-market").value).toBe("");
    await input("escalation-market", "DC");
    expect(cards().map(card => card.dataset.attorney)).toEqual(["lapidus"]);
    expect(
      container.querySelectorAll('a[aria-label*="DOI complaint site"]')
    ).toHaveLength(0);
    expect(normalizedText()).toContain("No substitute link is inferred.");
    await click(button("Show all listed markets"));
    await input("escalation-attorney-search", "coverage");
    expect(cards()).toHaveLength(1);
    await input("escalation-attorney-search", "not-a-firm");
    expect(cards()).toHaveLength(0);
    await escape("escalation-attorney-search");
    expect(cards()).toHaveLength(3);
  });

  it("copies explicit local notes once, includes exact template conditions and never asserts delivery or invents missing context", async () => {
    await input("escalation-claim", "SYNTHETIC-CLAIM-0001");
    await input("escalation-carrier", "Synthetic Carrier — not a real insurer");
    await input("escalation-market", "MD");
    await input("escalation-situation", "denial");
    await input(
      "escalation-context",
      "Synthetic test notes only; evidence not verified."
    );
    await input("escalation-template", "3");
    const expected = buildReviewNotes(
      {
        claimReference: "SYNTHETIC-CLAIM-0001",
        carrier: "Synthetic Carrier — not a real insurer",
        market: "MD",
        situation: "denial",
        notes: "Synthetic test notes only; evidence not verified.",
      },
      new Set(),
      "3"
    );
    expect(byId<HTMLTextAreaElement>("escalation-review-preview").value).toBe(
      expected
    );
    await click(button("Copy review notes"));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(expected);
    expect(byId("escalation-copy-feedback").textContent).toBe(
      "Copied to clipboard only. Nothing was sent or saved to a claim."
    );
    expect(expected).toContain("Notice of Litigation (Template 3)");
    expect(expected).toContain("DOI filed — still no resolution");
    await input("escalation-context", "Updated synthetic notes");
    expect(byId("escalation-copy-feedback").textContent).toBe("");
  });

  it("provides true asynchronous clipboard busy/error/retry states and exact manual fallback without a false success", async () => {
    let reject!: (reason: unknown) => void;
    writeText.mockImplementationOnce(
      () =>
        new Promise((_resolve, failure) => {
          reject = failure;
        })
    );
    await click(button("Copy review notes"));
    expect(button("Copy review notes").disabled).toBe(true);
    expect(byId("escalation-copy-feedback").textContent).toBe(
      "Copying to clipboard…"
    );
    expect(writeText).toHaveBeenCalledTimes(1);
    await act(async () =>
      reject(new Error("Synthetic clipboard permission denied"))
    );
    expect(byId("escalation-copy-feedback").textContent).toBe(
      "Copy failed. Retry copy or select and copy the text manually."
    );
    const failedText = byId<HTMLTextAreaElement>(
      "escalation-copy-fallback"
    ).value;
    expect(failedText).toBe(
      byId<HTMLTextAreaElement>("escalation-review-preview").value
    );
    expect(button("Copy review notes").disabled).toBe(false);
    await click(button("Retry copy"));
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText.mock.calls[1][0]).toBe(failedText);
    expect(byId("escalation-copy-feedback").textContent).toContain(
      "Copied to clipboard only"
    );
    expect(container.querySelector("#escalation-copy-fallback")).toBeNull();
  });

  it("copies exact attorney details rather than placing a call/email and makes unavailable clipboard actionable", async () => {
    vi.spyOn(navigator, "clipboard", "get").mockReturnValue(
      undefined as unknown as Clipboard
    );
    await click(button("Copy contact details for Kimberly D. Stevens"));
    expect(writeText).not.toHaveBeenCalled();
    expect(byId("escalation-copy-feedback").textContent).toBe(
      "Clipboard is unavailable. Select and copy the text manually."
    );
    expect(byId<HTMLTextAreaElement>("escalation-copy-fallback").value).toBe(
      buildAttorneyContact(ATTORNEYS[2])
    );
    expect(document.activeElement).toBe(byId("escalation-review"));
    vi.spyOn(navigator, "clipboard", "get").mockReturnValue({
      writeText,
    } as unknown as Clipboard);
    await click(button("Copy contact details for Jack D. Lapidus"));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(buildAttorneyContact(ATTORNEYS[0]));
    expect(normalizedText()).toContain(
      "This page does not place calls or send email"
    );
    for (const link of container.querySelectorAll<HTMLAnchorElement>(
      'a[target="_blank"]'
    )) {
      expect(link.rel).toBe("noopener noreferrer");
      expect(link.getAttribute("aria-label")).toContain("opens in a new tab");
    }
    expect(
      container
        .querySelector('a[href="tel:2029782052"]')
        ?.getAttribute("aria-label")
    ).toContain("Open phone app");
    expect(
      container
        .querySelector('a[href="mailto:jlapidus@tthlaw.com"]')
        ?.getAttribute("aria-label")
    ).toContain("Open email draft");
  });

  it("asks before reset, cancels without data loss and clears only local work with safe focus", async () => {
    await input("escalation-claim", "SYNTHETIC-RESET");
    await input("escalation-situation", "denial");
    await input("escalation-template", "4");
    await input("escalation-search", "deadline");
    await input("escalation-attorney-search", "lapidus");
    await click(
      container.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    );
    await click(button("Reset local work"));
    expect(container.textContent).toContain("Reset this local review?");
    await click(button("Keep local work"));
    expect(byId<HTMLInputElement>("escalation-claim").value).toBe(
      "SYNTHETIC-RESET"
    );
    await click(button("Reset local work"));
    await click(button("Confirm reset"));
    for (const id of [
      "escalation-claim",
      "escalation-carrier",
      "escalation-context",
      "escalation-search",
      "escalation-attorney-search",
      "escalation-template",
      "escalation-situation",
      "escalation-market",
    ])
      expect(byId<HTMLInputElement>(id).value).toBe("");
    expect(cards()).toHaveLength(3);
    expect(byId("escalation-readiness").textContent).toContain("0 of 7");
    expect(document.activeElement).toBe(byId("escalation-claim"));
    expect(button("Reset local work").disabled).toBe(true);
    for (const situation of SITUATIONS)
      expect(byId(`escalation-situation-${situation.id}-content`).hidden).toBe(
        true
      );
  });

  it("does not show a late copy success after context changes or reset", async () => {
    let resolve!: () => void;
    writeText.mockImplementationOnce(
      () =>
        new Promise<void>(done => {
          resolve = done;
        })
    );
    await input("escalation-claim", "SYNTHETIC-LATE");
    await click(button("Copy review notes"));
    await click(button("Reset local work"));
    await click(button("Confirm reset"));
    await act(async () => resolve());
    expect(byId("escalation-copy-feedback").textContent).toBe("");
    expect(byId<HTMLInputElement>("escalation-claim").value).toBe("");
  });

  it.each([320, 390])(
    "uses stacked mobile controls and readable matrix cards at %ipx without an overflow-sized table",
    width => {
      vi.stubGlobal("innerWidth", width);
      expect(
        byId("escalation-matrix").parentElement!.querySelector("article")
          ?.parentElement?.className
      ).toContain("md:hidden");
      expect(
        byId("escalation-matrix").parentElement!.querySelector("table")
          ?.parentElement?.className
      ).toContain("hidden md:block");
      expect(
        byId("escalation-doi").parentElement!.querySelector(".grid")?.className
      ).toContain("grid-cols-1");
      for (const field of container.querySelectorAll<HTMLInputElement>(
        "input:not([type=checkbox]), select, textarea"
      )) {
        expect(field.className).toContain("min-w-0");
        expect(field.className).toContain("min-h-11");
      }
      expect(cards()[0].className).toContain("min-w-0");
    }
  );

  it.each(["light", "dark", "high-contrast"])(
    "uses semantic theme tokens, native checkboxes, labeled context and visible keyboard focus in %s",
    theme => {
      document.documentElement.className = theme === "light" ? "" : theme;
      for (const card of cards()) {
        expect(card.className).toContain("bg-card");
        expect(card.className).toContain("text-card-foreground");
      }
      for (const control of container.querySelectorAll<HTMLElement>(
        "button, input, textarea, select, summary, a"
      )) {
        expect(control.className).toContain("focus-visible:ring-ring");
        expect(control.className).not.toMatch(
          /#[0-9a-f]{3,8}|text-(amber|green|emerald)-|bg-(amber|green|emerald)-/
        );
        if (control.tagName === "BUTTON") {
          expect(control.getAttribute("type")).toBe("button");
          expect(control.className).toContain("min-h-11");
        }
        if (
          ["INPUT", "TEXTAREA", "SELECT"].includes(control.tagName) &&
          control.getAttribute("type") !== "checkbox"
        )
          expect(
            container.querySelector(`label[for="${control.id}"]`)
          ).not.toBeNull();
      }
      for (const checkbox of container.querySelectorAll<HTMLInputElement>(
        'input[type="checkbox"]'
      )) {
        expect(checkbox.closest("label")).not.toBeNull();
        expect(checkbox.checked).toBe(false);
      }
    }
  );
});

describe("Denied escalation interactive if/then source matrix", () => {
  async function confirmRequired() {
    for (const item of Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    ).slice(0, 7))
      await click(item);
  }
  async function selectBase() {
    await input("escalation-matrix-claimValue", "over");
    await input("escalation-matrix-documentation", "present");
    await input("escalation-matrix-policeReport", "not-filed");
    await input("escalation-matrix-liability", "defensible");
    await input("escalation-matrix-response", "denied");
  }
  it("starts unknown, holds missing evidence, then maps confirmed source conditions to exact next action without approving", async () => {
    const result = byId("escalation-matrix-result");
    expect(result.textContent).toContain(
      "Unknown / no approved path identified"
    );
    await selectBase();
    expect(result.textContent).toContain("Hold — Get Missing Docs");
    expect(result.textContent).toContain(
      "Written denial from the third-party carrier"
    );
    await click(button("Open required information / source contact"));
    expect(document.activeElement).toBe(byId("escalation-checklist"));
    await confirmRequired();
    expect(result.textContent).toContain(
      "Email — Liability Stance (Template 1)"
    );
    expect(result.textContent).toContain(
      "No supervisor approval confirmed locally"
    );
    await input("escalation-matrix-approval", "approved");
    expect(result.textContent).toContain("verify recorded approval");
    await input("escalation-matrix-policeReport", "filed");
    expect(result.textContent).toContain("Hold — Get Missing Docs");
    await click(
      Array.from(
        container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
      )[7]
    );
    expect(result.textContent).toContain(
      "Email — Liability Stance (Template 1)"
    );
  });
  it("routes exact matching source stages to DOI/litigation/counsel, with no attorney invention for Illinois", async () => {
    await selectBase();
    await confirmRequired();
    await input("escalation-matrix-response", "continued");
    expect(byId("escalation-matrix-result").textContent).toContain(
      "File DOI Complaint (selective) + Email Template 2"
    );
    await click(button("Open required information / source contact"));
    expect(document.activeElement).toBe(byId("escalation-doi"));
    await input("escalation-matrix-response", "doi-unresolved");
    expect(byId("escalation-matrix-result").textContent).toContain(
      "Notice of Litigation (Template 3)"
    );
    await click(button("Open required information / source contact"));
    expect(document.activeElement).toBe(byId("escalation-litigation"));
    await input("escalation-matrix-response", "notice-expired");
    await input("escalation-market", "IL");
    expect(byId("escalation-matrix-result").textContent).toContain(
      "Retain Counsel (Template 4)"
    );
    expect(byId("escalation-matrix-result").textContent).toContain(
      "No retained counsel listed for this market. No contact is inferred."
    );
    await input("escalation-market", "GA");
    expect(byId("escalation-matrix-result").textContent).toContain(
      "Kimberly D. Stevens"
    );
    await click(button("Open required information / source contact"));
    expect(document.activeElement).toBe(byId("escalation-attorneys"));
    await click(button("Copy matrix review checklist"));
    expect(writeText.mock.calls[0][0]).toContain(
      "Source next action: Retain Counsel (Template 4)"
    );
    expect(writeText.mock.calls[0][0]).toContain(
      "Nothing has been sent, filed, saved to a claim, or scheduled."
    );
  });
  it("leaves unmatched/unknown liability and low-offer rows unapproved rather than inventing advice", async () => {
    await selectBase();
    await confirmRequired();
    await input("escalation-matrix-liability", "not-defensible");
    expect(byId("escalation-matrix-result").textContent).toContain(
      "Unknown / no approved path identified"
    );
    await input("escalation-matrix-liability", "defensible");
    await input("escalation-matrix-response", "low-offer");
    expect(byId("escalation-matrix-result").textContent).toContain(
      "decision matrix has no low-offer row"
    );
    expect(byId("escalation-matrix-result").textContent).toContain(
      "not generate case-specific AI advice"
    );
  });
  it("copies selected situation steps, checklist and review criteria exactly without opening a contact app", async () => {
    await input("escalation-situation", "low-offer");
    await click(button("Copy Carrier Makes Low Offer review checklist"));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(
      buildSituationChecklist("low-offer", new Set())
    );
    expect(document.activeElement).toBe(byId("escalation-review"));
    expect(writeText.mock.calls[0][0]).toContain(
      "Review criteria: total recovery amount; strength of evidence;"
    );
  });
  it("matrix controls have labels, 44px targets, source result contract and reset all conditions", async () => {
    for (const field of container.querySelectorAll<HTMLSelectElement>(
      'select[id^="escalation-matrix-"]'
    )) {
      expect(field.getAttribute("aria-controls")).toBe(
        "escalation-matrix-result"
      );
      expect(field.className).toContain("min-h-11");
      expect(field.className).toContain("focus-visible:ring-ring");
      expect(
        container.querySelector(`label[for="${field.id}"]`)
      ).not.toBeNull();
      field.focus();
      expect(document.activeElement).toBe(field);
    }
    await input("escalation-matrix-claimValue", "under");
    expect(button("Reset local work").disabled).toBe(false);
    await click(button("Reset local work"));
    await click(button("Confirm reset"));
    for (const field of container.querySelectorAll<HTMLSelectElement>(
      'select[id^="escalation-matrix-"]'
    ))
      expect(field.value).toBe("");
    expect(byId("escalation-matrix-result").textContent).toContain(
      "Unknown / no approved path identified"
    );
  });
});

describe("Denied escalation pure helpers", () => {
  it("uses whitespace-tolerant AND search and exact original state coverage", () => {
    expect(
      matchesSearch("Police report and evidence", "  REPORT police ")
    ).toBe(true);
    expect(matchesSearch("Police report", "report deadline")).toBe(false);
    expect(
      filterAttorneys(" DC negligence ", "VA").map(item => item.id)
    ).toEqual(["lapidus"]);
    expect(filterAttorneys("", "IL")).toEqual([]);
    expect(filterAttorneys("coverage", "FL").map(item => item.id)).toEqual([
      "topkin",
    ]);
  });
  it("never counts arbitrary or optional checklist strings as required evidence", () => {
    expect(
      checklistReadiness(
        new Set([...CHECKLIST_OBTAIN, ...CHECKLIST_OPTIONAL, "invented"])
      )
    ).toEqual({ complete: 0, total: 7, missing: CHECKLIST_REQUIRED });
    expect(checklistReadiness(new Set(CHECKLIST_REQUIRED))).toEqual({
      complete: 7,
      total: 7,
      missing: [],
    });
  });
  it("leaves unknown context/template absent instead of inventing claim facts or approved bodies", () => {
    const notes = buildReviewNotes(EMPTY_CONTEXT, new Set(), "unknown");
    expect(notes).toContain("Claim reference: [Not provided]");
    expect(notes).toContain("Market: [Not selected]");
    expect(notes).toContain("Template reference: [Not selected]");
    expect(notes).toContain(
      "Nothing has been sent, filed, saved to a claim, or scheduled."
    );
    for (const reference of TEMPLATE_REFERENCES)
      expect(
        buildReviewNotes(EMPTY_CONTEXT, new Set(), reference.id)
      ).toContain(`Template reference: ${reference.label}`);
  });
  it("handles clipboard failure and retry with mocks only", async () => {
    expect(await copyLocalText("synthetic")).toEqual({
      ok: false,
      message: "Clipboard is unavailable. Select and copy the text manually.",
    });
    const clipboard = {
      writeText: vi
        .fn()
        .mockRejectedValueOnce(new Error("Synthetic blocked action"))
        .mockResolvedValue(undefined),
    };
    expect((await copyLocalText("synthetic", clipboard)).ok).toBe(false);
    expect((await copyLocalText("synthetic", clipboard)).ok).toBe(true);
    expect(clipboard.writeText).toHaveBeenCalledTimes(2);
  });
});

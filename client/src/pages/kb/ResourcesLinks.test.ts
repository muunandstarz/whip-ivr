// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Isolate the authenticated shell so these tests never call an API or database.
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "whip-layout" }, children),
}));
vi.mock("wouter", () => ({
  Link: ({ href, children, ...props }: React.ComponentProps<"a">) =>
    React.createElement("a", { href, ...props }, children),
}));

import ResourcesLinks from "./ResourcesLinks";

const EXISTING_LINKS = [
  ["Snapsheet — Claims CRM", "https://app.snapsheet.com"],
  ["Argyle — TNC Trip Status Lookup", "https://argyle.com"],
  ["ChargeOver — Invoicing + Billing", "https://www.chargeover.com"],
  ["Smartsheet — Customer Database", "https://www.smartsheet.com"],
  ["Fountain — Driver Applications", "https://fountain.com"],
  [
    "Metro Reporting Bureau — Police Reports / VIN",
    "https://metroreportingbureau.com",
  ],
  [
    "Claims Mail Log — Google Sheet",
    "https://docs.google.com/spreadsheets/d/1ltmuAF5fhwoWs1Qhs8D2WloWqAwoqnghvUpnUYT-9fA",
  ],
  ["Whip FNOL Form", "https://www.drivewhip.com/rideshare/accident/"],
  ["BuyCrash", "https://www.buycrash.com"],
  ["Checkr", "https://portal.checkr.com"],
  ["Mailform", "https://mailform.io"],
  ["HireRight", "https://www.hireright.com"],
] as const;
const CHANNELS = [
  "#claims",
  "#claims-hub",
  "#liability-auth-requests",
  "#payments-dev",
  "#claims-mail",
];
const INTERNAL_DOCS = [
  "Coverage Reference Guide",
  "Whip Letterhead / Coverage Disclosures",
  "Claims Tracker — Liability Tab",
  "Condition Reports (1–6 days old)",
  "Condition Reports (7+ days old)",
];

let root: Root;
let host: HTMLDivElement;
let apiRequest: ReturnType<typeof vi.fn>;

function resourceRows() {
  return Array.from(host.querySelectorAll<HTMLLIElement>("li"));
}
function resourceLabels() {
  return resourceRows().map(row => row.querySelector("p")?.textContent);
}
function button(label: string) {
  const found = Array.from(
    host.querySelectorAll<HTMLButtonElement>("button")
  ).find(
    element =>
      (element.getAttribute("aria-label") || element.textContent) === label
  );
  if (!found) throw new Error(`Button not found: ${label}`);
  return found;
}
async function search(value: string) {
  const input = host.querySelector<HTMLInputElement>("#resource-search")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function select(
  id: "resource-category" | "resource-access",
  value: string
) {
  const element = host.querySelector<HTMLSelectElement>(`#${id}`)!;
  await act(async () => {
    element.value = value;
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function click(label: string) {
  await act(async () => button(label).click());
}

beforeEach(async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  apiRequest = vi.fn(() => {
    throw new Error("Unexpected live API request");
  });
  vi.stubGlobal("fetch", apiRequest);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(React.createElement(ResourcesLinks)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  expect(apiRequest).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("Resources + Links discovery", () => {
  it("uses the shared frame inside one shell and preserves all 22 resources", () => {
    expect(host.querySelectorAll('[data-testid="whip-layout"]')).toHaveLength(
      1
    );
    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(host.querySelector("h1")?.textContent).toBe("Resources + Links");
    expect(host.querySelector('a[href="/reference-hub"]')?.textContent).toBe(
      "Reference Hub"
    );
    expect(resourceRows()).toHaveLength(22);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(
      "Showing 22 of 22 resources"
    );
    expect(resourceLabels()).toEqual(
      expect.arrayContaining([
        ...EXISTING_LINKS.map(([label]) => label),
        ...CHANNELS,
        ...INTERNAL_DOCS,
      ])
    );
    expect(host.textContent).toContain("D'emily (FP Team Lead)");
    expect(host.textContent).toContain("Jasmine (Head of Claims)");
  });

  it("preserves every existing destination and announces safe new-tab behavior", () => {
    const links = Array.from(
      host.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')
    );
    expect(links).toHaveLength(EXISTING_LINKS.length);
    for (const [label, url] of EXISTING_LINKS) {
      const link = links.find(
        element => element.querySelector("p")?.textContent === label
      );
      expect(link?.getAttribute("href")).toBe(url);
      expect(link?.rel.split(/\s+/)).toEqual(
        expect.arrayContaining(["noopener", "noreferrer"])
      );
      expect(link?.textContent).toContain("External · Opens in a new tab");
      expect(link?.textContent).toContain(new URL(url).hostname);
      expect(link?.className).toContain("focus-visible:ring-2");
    }
    expect(host.querySelector("a a")).toBeNull();
  });

  it("keeps Slack and missing internal links as non-clickable references with clear access guidance", () => {
    for (const label of [...CHANNELS, ...INTERNAL_DOCS]) {
      const row = resourceRows().find(
        element => element.querySelector("p")?.textContent === label
      )!;
      expect(row.querySelector("a, button")).toBeNull();
      expect(row.textContent).toContain(
        CHANNELS.includes(label)
          ? "Slack reference · Find in your workspace"
          : "Internal document · Request access from team lead"
      );
    }
    expect(host.querySelector('a[href="#"]')).toBeNull();
    expect(host.textContent).not.toContain("Mailroom");
    expect(host.textContent).not.toContain("Mail Bot");
  });

  it("searches names case-insensitively and normalizes whitespace", async () => {
    await search("   sNaPsHeEt   ");
    expect(resourceLabels()).toEqual(["Snapsheet — Claims CRM"]);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(
      "Showing 1 of 22 resources"
    );
    expect(
      host.querySelectorAll('section[aria-labelledby^="resources-"]')
    ).toHaveLength(1);
  });

  it("searches descriptions, website addresses, and category names", async () => {
    await search("Police Report");
    expect(resourceLabels()).toEqual([
      "Metro Reporting Bureau — Police Reports / VIN",
      "BuyCrash",
    ]);
    await search("portal.checkr.com");
    expect(resourceLabels()).toEqual(["Checkr"]);
    await search("Documents Sheets");
    expect(resourceRows()).toHaveLength(6);
    await search("   ");
    expect(resourceRows()).toHaveLength(22);
  });

  it("combines category and access filters without counting non-matching resources", async () => {
    await select("resource-category", "docs");
    expect(resourceRows()).toHaveLength(6);
    await select("resource-access", "external");
    expect(resourceLabels()).toEqual(["Claims Mail Log — Google Sheet"]);
    await select("resource-access", "internal");
    expect(resourceLabels()).toEqual(INTERNAL_DOCS);
    await search("condition");
    expect(resourceLabels()).toEqual(INTERNAL_DOCS.slice(3));
    expect(host.querySelector('[role="status"]')?.textContent).toBe(
      "Showing 2 of 22 resources"
    );
  });

  it("lets users discover only real external links or exact Slack channel references", async () => {
    await select("resource-access", "external");
    expect(resourceRows()).toHaveLength(12);
    expect(
      resourceRows().every(row => row.querySelector('a[target="_blank"]'))
    ).toBe(true);
    await select("resource-access", "slack");
    expect(resourceLabels()).toEqual(CHANNELS);
    await search("payments");
    expect(resourceLabels()).toEqual(["#payments-dev"]);
  });

  it("clears just the query, retaining filters and returning focus to search", async () => {
    await select("resource-category", "docs");
    await select("resource-access", "internal");
    await search("condition");
    await click("Clear search");
    expect(
      host.querySelector<HTMLInputElement>("#resource-search")?.value
    ).toBe("");
    expect(
      host.querySelector<HTMLSelectElement>("#resource-category")?.value
    ).toBe("docs");
    expect(
      host.querySelector<HTMLSelectElement>("#resource-access")?.value
    ).toBe("internal");
    expect(resourceLabels()).toEqual(INTERNAL_DOCS);
    expect(document.activeElement).toBe(host.querySelector("#resource-search"));
    expect(host.querySelector('[aria-label="Clear search"]')).toBeNull();
  });

  it("explains empty results and resets all filters to the full directory", async () => {
    await select("resource-category", "slack");
    await select("resource-access", "external");
    await search("no such resource");
    expect(resourceRows()).toHaveLength(0);
    expect(host.querySelector("#resources-empty-title")?.textContent).toBe(
      "No resources found"
    );
    expect(host.querySelector('[role="status"]')?.textContent).toBe(
      "Showing 0 of 22 resources"
    );
    await click("Show all resources");
    expect(resourceRows()).toHaveLength(22);
    expect(
      host.querySelector<HTMLInputElement>("#resource-search")?.value
    ).toBe("");
    expect(
      host.querySelector<HTMLSelectElement>("#resource-category")?.value
    ).toBe("all");
    expect(
      host.querySelector<HTMLSelectElement>("#resource-access")?.value
    ).toBe("all");
    expect(document.activeElement).toBe(host.querySelector("#resource-search"));
    expect(host.querySelector("#resources-empty-title")).toBeNull();
  });

  it("offers a separate reset action while results remain", async () => {
    await search("claims");
    expect(resourceRows().length).toBeLessThan(22);
    await click("Reset filters");
    expect(resourceRows()).toHaveLength(22);
    expect(
      Array.from(host.querySelectorAll("button")).some(
        element => element.textContent === "Reset filters"
      )
    ).toBe(false);
  });

  it("provides labeled native controls, live result counts, and wrapping mobile-friendly content", () => {
    for (const id of [
      "resource-search",
      "resource-category",
      "resource-access",
    ]) {
      expect(host.querySelector(`label[for="${id}"]`)).not.toBeNull();
      expect(host.querySelector(`#${id}`)?.className).toMatch(/h-11/);
      expect(host.querySelector(`#${id}`)?.className).toContain(
        "focus-visible:"
      );
    }
    expect(
      host.querySelector('[role="status"]')?.getAttribute("aria-live")
    ).toBe("polite");
    expect(
      host.querySelector("#resource-search")?.getAttribute("aria-describedby")
    ).toContain("resource-search-help");
    const longChannel = resourceRows().find(
      row => row.querySelector("p")?.textContent === "#liability-auth-requests"
    )!;
    expect(longChannel.querySelector("p")?.className).toContain("break-words");
    expect(
      host.querySelector('[aria-labelledby="resources-slack"]')?.className
    ).toContain("min-w-0");
    expect(
      host.querySelector('[aria-labelledby="resources-slack"]')?.className
    ).toContain("bg-card");
  });
});

import { describe, expect, it } from "vitest";
import { emptyRentalDraft, handoffMissing } from "@shared/rentalHandoff";
import {
  rentalBrowserFixtures,
  rentalBrowserTargets,
} from "./RentalHandoff.browserFixtures";
import {
  groupHandoffIssues,
  rentalWorkspaceStyles,
  schedulingIssues,
} from "./RentalHandoff.ui";

const vehicle = {
  ymm: "2025 Honda Accord",
  vin: "1HGCM82633A004352",
  plate: "",
  lastOdometer: 0,
};
describe("Rental Handoff presentation helpers", () => {
  it("keeps vehicle assignment actionable in pickup without rewriting validator messages", () => {
    const original = handoffMissing(
      emptyRentalDraft(),
      [],
      Date.parse("2026-12-01T15:00:00Z")
    );
    const before = structuredClone(original);
    const groups = groupHandoffIssues(original);
    expect(groups).toHaveLength(4);
    expect(groups[1].issues).toContainEqual({
      step: 1,
      message: "Assign a rental vehicle.",
    });
    expect(
      groups[0].issues.some(
        issue => issue.message === "Assign a rental vehicle."
      )
    ).toBe(false);
    expect(groups.flatMap(group => group.issues)).toHaveLength(original.length);
    expect(original).toEqual(before);
  });
  it("allows scheduling with no vehicle and zero manual mileage under the existing readiness rule", () => {
    const draft = {
      ...emptyRentalDraft(),
      renterName: "Fixture renter",
      locationId: 1,
    };
    expect(schedulingIssues(draft, "later", vehicle)).toEqual([]);
    expect(schedulingIssues(draft, "manual", vehicle)).toEqual([]);
    expect(schedulingIssues(draft, "inventory", vehicle)).toEqual([
      "Select a rental vehicle, or choose Assign at pickup.",
    ]);
  });
  it("explains each existing missing scheduling requirement instead of silently disabling", () => {
    const issues = schedulingIssues(emptyRentalDraft(), "manual", {
      ...vehicle,
      ymm: "",
      vin: "INVALID",
      lastOdometer: -1,
    });
    expect(issues).toHaveLength(5);
    expect(issues.join(" ")).toContain("full name");
    expect(issues.join(" ")).toContain("pickup location");
    expect(issues.join(" ")).toContain("17-character");
    expect(issues.join(" ")).toContain("whole-number");
  });
  it.each([-1, 0.5, 2000001, Number.NaN])(
    "keeps invalid manual mileage %s blocked",
    mileage => {
      const draft = {
        ...emptyRentalDraft(),
        renterName: "Fixture renter",
        locationId: 1,
      };
      expect(
        schedulingIssues(draft, "manual", {
          ...vehicle,
          lastOdometer: mileage,
        }).join(" ")
      ).toContain("mileage");
    }
  );
  it("scopes semantic theme and mobile overrides to this page without changing shared styles", () => {
    expect(rentalWorkspaceStyles).toContain("--r-card: var(--card)");
    expect(rentalWorkspaceStyles).toContain("--r-fg: var(--card-foreground)");
    expect(rentalWorkspaceStyles).toContain("--r-border: var(--border)");
    expect(rentalWorkspaceStyles).toContain("--r-callout: var(--muted)");
    expect(rentalWorkspaceStyles).toContain(
      ".rental-resource .r-summary { display: block; }"
    );
    expect(rentalWorkspaceStyles).toContain("@media (max-width: 600px)");
    expect(rentalWorkspaceStyles).toContain("@media (prefers-contrast: more)");
    expect(rentalWorkspaceStyles).toContain("transform: none");
  });
});

describe("Parent browser rental fixtures", () => {
  it.each(["claims", "shop", "admin"] as const)(
    "provides read-only %s fixtures with nonempty list and all reminder query dependencies",
    role => {
      const queries = rentalBrowserFixtures(role, true);
      expect(queries["rentalHandoff.session"].actor?.role).toBe(role);
      expect(queries["rentalHandoff.get"].draft.vehicleId).toBe(0);
      expect(queries["rentalHandoff.reminders"].subscription).toEqual({
        enabled: false,
        canceled: false,
      });
      expect(queries["rentalHandoff.list"]).toHaveLength(1);
      expect(queries["rentalHandoff.get"].packets).toEqual([]);
      expect(
        queries["rentalHandoff.session"].launchGaps.length
      ).toBeGreaterThan(0);
      expect(rentalBrowserTargets.themeValues).toEqual([
        "light",
        "dark",
        "high-contrast",
      ]);
      expect(rentalBrowserTargets.viewports).toEqual([320, 390, 1280]);
      expect(Object.keys(queries)).not.toContain("rentalHandoff.create");
    }
  );
});

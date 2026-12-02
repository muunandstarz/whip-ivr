import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The onboarding tour must describe the same reporting clock as the canonical
// metrics service. This does not activate holiday exclusions or alter a timer.
describe("callback-clock onboarding guidance", () => {
  it("states weekday Eastern 9–18 hours and the actual holiday limitation", () => {
    const source = readFileSync(new URL("./OnboardingModal.tsx", import.meta.url), "utf8");
    expect(source).toContain("Monday–Friday, 9 AM – 6 PM Eastern");
    expect(source).toContain("Company holidays are not automatically excluded from the callback clock.");
    expect(source).not.toContain("Business hours are 8 AM");
    const metrics = readFileSync(new URL("../../../server/claimsDeskMetrics.ts", import.meta.url), "utf8");
    expect(metrics).toContain("Monday–Friday 09:00–18:00 America/New_York");
    expect(metrics).toContain("Holidays are not excluded without an approved holiday calendar");
  });
});

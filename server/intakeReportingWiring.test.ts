import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const db = readFileSync(new URL("./db.ts", import.meta.url), "utf8");
const intakeFunction = db.slice(db.indexOf("export async function getIntakeRecords("), db.indexOf("export async function getIntakeRecordById("));
const historyFunction = db.slice(db.indexOf("export async function getCallbackLogAll("), db.indexOf("export async function getCallbackSpeedMetrics("));
const intakePage = readFileSync(new URL("../client/src/pages/IntakeRecords.tsx", import.meta.url), "utf8");

describe("reporting-only database wiring", () => {
  it("enriches paginated intake rows from complete canonical evidence while retaining captured fields", () => {
    expect(intakeFunction).toContain("collectLegacyClaimsDeskEvidence()");
    expect(intakeFunction).toContain("intakeReportingIndex(evidence, new Date())");
    expect(intakeFunction).toContain("...record, ...intakeReportingFields(reporting.get(record.id))");
    expect(intakeFunction).toContain(".limit(limit)");
    expect(intakeFunction).toContain(".offset(offset)");
    expect(intakeFunction).not.toMatch(/\.(update|delete|insert)\(/);
  });
  it("keeps history and dispositions paginated but calculates SLA using complete canonical evidence", () => {
    expect(historyFunction).toContain("cl.disposition");
    expect(historyFunction).toContain("cl.outcome");
    expect(historyFunction).toContain("cl.notes");
    expect(historyFunction).toContain("LIMIT ${limit} OFFSET ${offset}");
    expect(historyFunction).toContain("collectLegacyClaimsDeskEvidence()");
    expect(historyFunction).toContain("callbackHistoryReporting(historyRows");
    expect(historyFunction).not.toContain("TIMESTAMPDIFF");
    expect(historyFunction).not.toMatch(/\.(update|delete|insert)\(/);
  });
  it("does not calculate intake SLA from captured deadlines or email/SMS-written callbackAt", () => {
    expect(intakePage).toContain("<IntakeCallbackStatus record={r}");
    expect(intakePage).not.toContain("record.callbackDueBy");
    expect(intakePage).not.toMatch(/record\.callbackAt\s*\?/);
    expect(intakePage).not.toMatch(/\br\.callbackDueBy\b/);
    expect(intakePage).not.toMatch(/\br\.callbackAt\s*\?/);
    expect(intakePage).not.toContain("new Date() >");
  });
});

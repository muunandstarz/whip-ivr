import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../shared/liabilityKnowledge.sources.json", async () => ({
  default: (await import("./testFixtures/liabilityKnowledge")).syntheticLiabilitySnapshot(),
}));
import {
  LIABILITY_JURISDICTIONS,
  LIABILITY_STATE_CODES,
  LIABILITY_CONTEXT_WITHHELD_PREFIX,
  LIABILITY_SNAPSHOT_NOTICE,
  MAX_LIABILITY_LAW_CONTEXT_CHARS,
  buildLiabilityLawContext,
  findLiabilityJurisdiction,
  formatLiabilityStateReference,
  isLiabilityCheckedAt,
  isLiabilityNegligenceVerified,
  isSafeLiabilitySourceUrl,
  liabilityStateOptions,
  validateLiabilityKnowledge,
  type LiabilityJurisdiction,
} from "../shared/liabilityKnowledge";
import { syntheticLiabilitySnapshot } from "./testFixtures/liabilityKnowledge";

const records = LIABILITY_JURISDICTIONS as LiabilityJurisdiction[];
beforeEach(() => records.splice(0, records.length, ...syntheticLiabilitySnapshot()));
function selectedSnapshot(state: string) {
  const context = buildLiabilityLawContext(state);
  return JSON.parse(context.slice(context.indexOf("{\n")));
}

describe("liability official-reference helpers — synthetic data, no law research or network", () => {
  it("validates ten independent state records and flat data-derived labels", () => {
    expect(validateLiabilityKnowledge(records)).toEqual([]);
    expect(records.map(record => record.state)).toEqual(LIABILITY_STATE_CODES);
    expect(liabilityStateOptions).toHaveLength(10);
    for (const option of liabilityStateOptions) {
      expect(option.state).toBe(option.value);
      expect(option.name).toBe(findLiabilityJurisdiction(option.state)?.name);
      expect(option.label).toContain("See selected negligence references");
      expect(option.label).not.toContain("Pure Comparative");
    }
  });
  it.each(LIABILITY_STATE_CODES)("uses only %s's full supported context, including every exception/condition and exact source metadata", state => {
    const entry = findLiabilityJurisdiction(state)!;
    expect(entry.state).toBe(state);
    const context = buildLiabilityLawContext(state);
    expect(context.length).toBeLessThanOrEqual(MAX_LIABILITY_LAW_CONTEXT_CHARS);
    expect(context).toContain(LIABILITY_SNAPSHOT_NOTICE);
    const snapshot = selectedSnapshot(state);
    expect(snapshot.negligence).toEqual({ verification: "verified_in_selected_snapshot", ...entry.negligence });
    expect(snapshot.traffic).toEqual(entry.traffic);
    expect(snapshot.sources).toEqual(entry.sources);
    expect(snapshot.gaps).toEqual(entry.gaps);
    expect(snapshot.cautions).toEqual(entry.cautions);
    const display = formatLiabilityStateReference(state);
    expect(display).toContain(entry.negligence.applicability);
    for (const exception of entry.negligence.exceptions) expect(display).toContain(exception);
    for (const source of entry.sources.filter(source => entry.negligence.sourceIds.includes(source.id))) {
      for (const field of [source.id, source.title, source.url, source.checkedAt]) expect(display).toContain(field);
    }
    for (const other of records.filter(record => record.state !== state)) {
      expect(context).not.toContain(other.negligence.thresholdSummary);
      expect(display).not.toContain(other.negligence.thresholdSummary);
    }
  });
  it("derives classification from data rather than treating any state as a hardcoded negligence regime", () => {
    const entry = records.find(record => record.state === "FL")!;
    entry.negligence.kind = "other";
    entry.negligence.thresholdSummary = "SYNTHETIC FL changed classification marker; no real law.";
    const display = formatLiabilityStateReference("FL");
    expect(display).toContain(entry.negligence.thresholdSummary);
    expect(display).toContain("See selected negligence references");
    expect(display).not.toContain("never eliminated");
    expect(display).not.toContain("Pure Comparative — FL");
  });
  it("does not supply partial negligence or unverified traffic as established law", () => {
    const entry = records[0];
    entry.status = "partial";
    entry.negligence.thresholdSummary = "UNVERIFIED NEGLIGENCE MARKER";
    entry.traffic.push({
      ...entry.traffic[0], id: "MD-needs-verification", title: "UNVERIFIED TRAFFIC TITLE",
      summary: "UNVERIFIED TRAFFIC SUMMARY", sourceIds: [], status: "needs_verification",
    });
    const snapshot = selectedSnapshot("MD");
    expect(snapshot.negligence.verification).toBe("not_verified");
    expect(snapshot.traffic).toEqual([entry.traffic[0]]);
    expect(snapshot.withheldTrafficIds).toEqual(["MD-needs-verification"]);
    const context = buildLiabilityLawContext("MD");
    expect(context).not.toContain("UNVERIFIED NEGLIGENCE MARKER");
    expect(context).not.toContain("UNVERIFIED TRAFFIC SUMMARY");
    expect(context).not.toContain("UNVERIFIED TRAFFIC TITLE");
    expect(formatLiabilityStateReference("MD")).toContain("Negligence rule not verified");
    expect(formatLiabilityStateReference("MD")).not.toContain("UNVERIFIED NEGLIGENCE MARKER");
  });
  it.each(LIABILITY_STATE_CODES)("retains independently verified %s negligence despite overall partial status and unresolved gaps", state => {
    const entry = records.find(record => record.state === state)!;
    entry.status = "partial";
    entry.negligence.status = "verified";
    expect(validateLiabilityKnowledge(records)).toEqual([]);
    expect(isLiabilityNegligenceVerified(entry)).toBe(true);
    const snapshot = selectedSnapshot(state);
    expect(snapshot.status).toBe("partial");
    expect(snapshot.negligence).toEqual({ verification: "verified_in_selected_snapshot", ...entry.negligence });
    expect(snapshot.gaps).toEqual(entry.gaps);
    expect(snapshot.cautions).toEqual(entry.cautions);
    expect(snapshot.sources).toEqual(entry.sources);
    const display = formatLiabilityStateReference(state);
    expect(display).toContain("Negligence rule independently verified in this partial snapshot");
    for (const text of [entry.negligence.thresholdSummary, entry.negligence.damagesSummary,
      entry.negligence.applicability, ...entry.negligence.exceptions, ...entry.gaps, ...entry.cautions]) {
      expect(display).toContain(text);
    }
  });
  it.each(["verified", "partial"] as const)("withholds explicitly needs-verification negligence even if the overall snapshot is %s", status => {
    const entry = records[0];
    entry.status = status;
    entry.negligence.status = "needs_verification";
    expect(validateLiabilityKnowledge(records)).toEqual([]);
    expect(isLiabilityNegligenceVerified(entry)).toBe(false);
    expect(selectedSnapshot("MD").negligence.verification).toBe("not_verified");
    expect(buildLiabilityLawContext("MD")).not.toContain(entry.negligence.thresholdSummary);
    expect(formatLiabilityStateReference("MD")).not.toContain(entry.negligence.thresholdSummary);
    expect(formatLiabilityStateReference("MD")).toContain("Negligence rule not verified");
  });
  it("accepts an explicitly unverified empty traffic placeholder without supplying it as law", () => {
    const entry = records[0];
    entry.traffic.push({
      id: "MD-synthetic-unverified-placeholder", title: "SYNTHETIC unverified placeholder title",
      scenario: "parking", section: "SYNTHETIC no provision verified", summary: "", sourceIds: [],
      conditions: ["SYNTHETIC unresolved local verification; not a legal rule."], status: "needs_verification",
    });
    expect(validateLiabilityKnowledge(records)).toEqual([]);
    const snapshot = selectedSnapshot("MD");
    expect(snapshot.traffic).toEqual([entry.traffic[0]]);
    expect(snapshot.withheldTrafficIds).toEqual(["MD-synthetic-unverified-placeholder"]);
    expect(buildLiabilityLawContext("MD")).not.toContain("SYNTHETIC unverified placeholder title");
    entry.traffic[1].status = "verified";
    expect(validateLiabilityKnowledge(records).join("\n")).toContain("summary must be text, nonempty when verified");
    expect(buildLiabilityLawContext("MD")).toContain(LIABILITY_CONTEXT_WITHHELD_PREFIX);
    entry.traffic[1].status = "needs_verification";
    (entry.traffic[1] as any).summary = null;
    expect(validateLiabilityKnowledge(records).join("\n")).toContain("summary must be text");
  });
  it("withholds unknown, duplicate, unavailable and malformed selected states without law inference", () => {
    expect(findLiabilityJurisdiction("ZZ")).toBeUndefined();
    expect(findLiabilityJurisdiction("md")).toBeUndefined();
    expect(buildLiabilityLawContext("ZZ")).toMatch(/^LIABILITY REFERENCE CONTEXT WITHHELD:/);
    expect(formatLiabilityStateReference("ZZ")).toContain("No recovery finding");
    records.push(structuredClone(records[0]));
    expect(findLiabilityJurisdiction("MD")).toBeUndefined();
    records.pop();
    records[0].status = "unavailable";
    records[0].traffic = [];
    expect(buildLiabilityLawContext("MD")).toMatch(/^LIABILITY REFERENCE CONTEXT WITHHELD:/);
    expect(formatLiabilityStateReference("MD")).not.toContain(records[0].negligence.thresholdSummary);
    records[0].status = "verified";
    records[0].sources[0].url = "javascript:alert(1)";
    expect(findLiabilityJurisdiction("MD")).toBeUndefined();
    expect(buildLiabilityLawContext("MD")).toMatch(/^LIABILITY REFERENCE CONTEXT WITHHELD:/);
  });
  it("withholds the whole oversized selected-state context rather than dropping exceptions, conditions or citations", () => {
    records[0].negligence.applicability = `OVERSIZED_START ${"x".repeat(MAX_LIABILITY_LAW_CONTEXT_CHARS)} OVERSIZED_END`;
    for (const output of [buildLiabilityLawContext("MD"), formatLiabilityStateReference("MD")]) {
      expect(output).toContain(LIABILITY_CONTEXT_WITHHELD_PREFIX);
      expect(output).toContain("withheld in full");
      expect(output).not.toContain("OVERSIZED_START");
      expect(output).not.toContain("OVERSIZED_END");
      expect(output.length).toBeLessThan(MAX_LIABILITY_LAW_CONTEXT_CHARS);
    }
  });
});

describe("pure snapshot integrity validation", () => {
  it("detects duplicate states, source IDs and traffic IDs", () => {
    const data = syntheticLiabilitySnapshot();
    data.push(structuredClone(data[0]));
    const errors = validateLiabilityKnowledge(data).join("\n");
    expect(errors).toContain("state is duplicate");
    expect(errors).toContain("sources[0].id is duplicate");
    expect(errors).toContain("traffic[0].id is duplicate");
  });
  it("rejects an invalid independent negligence status and verified negligence in an unavailable jurisdiction", () => {
    const data = syntheticLiabilitySnapshot();
    (data[0].negligence as any).status = "partial";
    expect(validateLiabilityKnowledge(data).join("\n")).toContain("negligence.status is invalid");
    data[0].status = "unavailable";
    data[0].negligence.status = "verified";
    data[0].traffic = [];
    expect(isLiabilityNegligenceVerified(data[0])).toBe(false);
    expect(validateLiabilityKnowledge(data).join("\n")).toContain("negligence cannot be verified in an unavailable jurisdiction");
  });
  it("requires full recorded proof and applicability for independently verified negligence in a partial snapshot", () => {
    const data = syntheticLiabilitySnapshot();
    data[0].status = "partial";
    data[0].negligence.status = "verified";
    data[0].negligence.sourceIds = [];
    data[0].negligence.applicability = "";
    const errors = validateLiabilityKnowledge(data).join("\n");
    expect(errors).toContain("negligence has no official source proof");
    expect(errors).toContain("negligence.applicability must be text, nonempty when verified");
    data[0].negligence.sourceIds = ["MD-synthetic-negligence"];
    data[0].sources[0].evidenceExcerpt = "";
    expect(validateLiabilityKnowledge(data).join("\n")).toContain("incomplete official source proof");
  });
  it("requires every reference ID to resolve within the same jurisdiction and disallows repeated fact references", () => {
    const data = syntheticLiabilitySnapshot();
    data[0].negligence.sourceIds = ["VA-synthetic-negligence"];
    data[0].traffic[0].sourceIds.push("MD-synthetic-traffic");
    expect(validateLiabilityKnowledge(data).join("\n")).toContain("references missing source ID: VA-synthetic-negligence");
    expect(validateLiabilityKnowledge(data).join("\n")).toContain("sourceIds contains duplicates");
  });
  it.each(["title", "publisher", "section", "evidenceExcerpt"] as const)("requires nonempty recorded official-source %s proof for verified facts", field => {
    const data = syntheticLiabilitySnapshot();
    data[0].sources[0][field] = " ";
    expect(validateLiabilityKnowledge(data).join("\n")).toContain("incomplete official source proof");
  });
  it("rejects unsupported classifications, malformed shape, blank applicability and missing proof", () => {
    expect(validateLiabilityKnowledge(null)).toContain("Knowledge snapshot must be an array.");
    expect(validateLiabilityKnowledge([null]).join("\n")).toContain("must be an object");
    const data = syntheticLiabilitySnapshot();
    data[0].negligence.applicability = "";
    data[0].negligence.sourceIds = [];
    data[0].traffic[0].sourceIds = [];
    const errors = validateLiabilityKnowledge(data).join("\n");
    expect(errors).toContain("applicability must be text, nonempty when verified");
    expect(errors.match(/no official source proof/g)).toHaveLength(2);
    (data[0].negligence as any).kind = "invented-kind";
    expect(validateLiabilityKnowledge(data).join("\n")).toContain("kind is invalid");
  });
  it.each(["https://official.example.invalid/section?q=1#text", "http://official.example.invalid/section"])("accepts source-safe http(s) links: %s", url => {
    expect(isSafeLiabilitySourceUrl(url)).toBe(true);
  });
  it.each(["javascript:alert(1)", "data:text/plain,x", "file:///tmp/x", "//example.invalid/x", "https://name:password@example.invalid/x", "https://example.invalid/\nunsafe"])("rejects unsafe or credential-bearing source links: %s", url => {
    expect(isSafeLiabilitySourceUrl(url)).toBe(false);
    const data = syntheticLiabilitySnapshot();
    data[0].sources[0].url = url;
    expect(validateLiabilityKnowledge(data).join("\n")).toContain("safe http(s) link");
  });
  it.each(["2026-12-02", "2026-12-02T10:00:00Z", "2026-12-02T10:00:00.123-07:00"])("accepts explicit ISO date evidence: %s", date => {
    expect(isLiabilityCheckedAt(date)).toBe(true);
  });
  it.each(["", "yesterday", "12/02/2026", "2026-02-30", "2026-12-02T10:00:00", "2026-13-01"])("rejects invalid or ambiguous date evidence: %s", date => {
    expect(isLiabilityCheckedAt(date)).toBe(false);
    const data = syntheticLiabilitySnapshot();
    data[0].sources[0].checkedAt = date;
    expect(validateLiabilityKnowledge(data).join("\n")).toContain("not a valid ISO date");
  });
});

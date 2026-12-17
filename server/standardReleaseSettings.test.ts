import { TRPCError } from "@trpc/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RELEASE_STATE_RULES,
  type ReleaseStateRule,
} from "../shared/standardRelease";
import {
  getStandardReleaseSettings,
  saveStandardReleaseSettings,
  type StandardReleaseSettingsActor,
  type StandardReleaseSettingsDependencies,
} from "./standardReleaseSettings";
import { getDb } from "./db";

// Every service call supplies its isolated storage adapter. An accidental call to
// the application's DB accessor fails before it can even resolve a connection.
vi.mock("./db", () => ({ getDb: vi.fn(() => { throw new Error("Tests must use injected release settings storage"); }) }));
afterEach(() => { expect(getDb).not.toHaveBeenCalled(); });

const prefix = "docgen.release.state.";
const handler = { id: 41, role: "user" };
const admin = { id: 42, role: "admin" };
type Entry = { key: string; value: string };
const defaults = (): ReleaseStateRule[] => DEFAULT_RELEASE_STATE_RULES.map(rule => ({ ...rule }));
const entry = (rule: ReleaseStateRule): Entry => ({ key: prefix + rule.state, value: JSON.stringify(rule) });
function setup(initial: Entry[] = []) {
  let rows = structuredClone(initial);
  const deps: StandardReleaseSettingsDependencies = {
    settings: vi.fn(async () => structuredClone(rows)),
    // Model the production adapter's all-or-nothing, complete-batch contract.
    writeSettings: vi.fn(async entries => {
      const next = new Map(rows.map(row => [row.key, row.value]));
      for (const row of entries) next.set(row.key, row.value);
      rows = [...next].map(([key, value]) => ({ key, value }));
    }),
  };
  return { deps, stored: () => structuredClone(rows) };
}

async function expectSafeFailure(operation: Promise<unknown>, code: string, secret: string) {
  const error = await operation.catch(value => value);
  expect(error).toBeInstanceOf(TRPCError);
  if (!(error instanceof TRPCError)) throw new Error("Expected a safe RPC error");
  expect(error).toMatchObject({ code });
  expect(error.message).not.toContain(secret);
  expect(error.cause).toBeUndefined();
  return error;
}

describe("standard release settings reads", () => {
  it("returns all nine shipped states for a handler without creating settings rows", async () => {
    const { deps, stored } = setup();
    expect(await getStandardReleaseSettings(handler, deps)).toEqual({ rules: defaults(), canEdit: false });
    expect((await getStandardReleaseSettings(admin, deps)).canEdit).toBe(true);
    expect(deps.writeSettings).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
    expect(defaults().map(rule => rule.state)).toEqual(["MD", "GA", "FL", "IL", "VA", "PA", "NJ", "MA", "TX"]);
    expect(defaults().every(rule => !rule.witness && !rule.attorney && rule.georgiaParagraph === (rule.state === "GA"))).toBe(true);
  });

  it("fills only missing states and retains saved witness/attorney flags", async () => {
    const md = { ...defaults()[0], witness: true };
    const nj = { ...defaults()[6], attorney: true };
    const { deps } = setup([entry(nj), entry(md)]);
    const result = await getStandardReleaseSettings(handler, deps);
    expect(result.rules).toEqual(defaults().map(rule => rule.state === "MD" ? md : rule.state === "NJ" ? nj : rule));
    expect(result.rules).toHaveLength(9);
    expect(deps.writeSettings).not.toHaveBeenCalled();
  });

  it("does not mutate or expose mutable references to shipped defaults", async () => {
    const before = defaults();
    const { deps } = setup();
    const result = await getStandardReleaseSettings(handler, deps);
    result.rules[0].witness = true;
    result.rules[0].name = "Changed locally";
    expect(DEFAULT_RELEASE_STATE_RULES).toEqual(before);
    expect((await getStandardReleaseSettings(handler, deps)).rules).toEqual(before);
  });

  it("ignores foreign namespaces including corrupt header and suspended Mailroom values", async () => {
    const foreign = [
      { key: "docgen.estimateHeader.companyName", value: "not JSON" },
      { key: "mailroom_enabled", value: "broken" },
      { key: "settingsMailFeatureControls", value: "broken" },
      { key: "docgen.releaseOther.state.MD", value: "broken" },
      { key: "docgen.release.stateful.MD", value: "broken" },
    ];
    const { deps, stored } = setup(foreign);
    expect((await getStandardReleaseSettings(handler, deps)).rules).toEqual(defaults());
    expect(deps.writeSettings).not.toHaveBeenCalled();
    expect(stored()).toEqual(foreign);
  });

  it.each([
    ["invalid JSON", "{not json"],
    ["JSON null", "null"],
    ["JSON array", "[]"],
    ["JSON string", '"MD"'],
    ["missing fields", JSON.stringify({ state: "MD", witness: true })],
    ["unknown field", JSON.stringify({ ...defaults()[0], legalWording: "unapproved" })],
    ["altered name", JSON.stringify({ ...defaults()[0], name: "Not Maryland" })],
    ["invalid designation", JSON.stringify({ ...defaults()[0], designation: "Province" })],
    ["Georgia flag outside GA", JSON.stringify({ ...defaults()[0], georgiaParagraph: true })],
    ["non-boolean flag", JSON.stringify({ ...defaults()[0], witness: "false" })],
    ["oversized JSON", JSON.stringify(defaults()[0]) + " ".repeat(256)],
    ["key/state mismatch", JSON.stringify(defaults()[1])],
  ])("fails safely for its own malformed row: %s", async (_label, value) => {
    const { deps } = setup([{ key: prefix + "MD", value }]);
    await expect(getStandardReleaseSettings(handler, deps)).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: expect.stringMatching(/saved release settings could not be read/i) });
    expect(deps.writeSettings).not.toHaveBeenCalled();
  });

  it("rejects an unknown state or duplicate namespaced row instead of returning defaults", async () => {
    for (const rows of [[{ key: prefix + "NY", value: "{}" }], [entry(defaults()[0]), entry(defaults()[0])]]) {
      const { deps } = setup(rows);
      await expect(getStandardReleaseSettings(handler, deps)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    }
  });

  it("reads an explicit controlled Georgia flag override without inventing another state paragraph", async () => {
    const { deps } = setup([entry({ ...defaults()[1], georgiaParagraph: false })]);
    const result = await getStandardReleaseSettings(handler, deps);
    expect(result.rules.find(row => row.state === "GA")?.georgiaParagraph).toBe(false);
    expect(result.rules.every(row => !row.georgiaParagraph)).toBe(true);
  });

  it("fails closed and conceals storage error details instead of fabricating availability", async () => {
    const { deps } = setup();
    const secret = "mysql://private-user:secret@internal/table SELECT * FROM mail_settings";
    vi.mocked(deps.settings).mockRejectedValueOnce(new Error(secret));
    const error = await expectSafeFailure(getStandardReleaseSettings(handler, deps), "PRECONDITION_FAILED", secret);
    expect(error.message).toMatch(/temporarily unavailable/i);
    expect(error).not.toHaveProperty("rules");
    expect(deps.writeSettings).not.toHaveBeenCalled();
  });
});

describe("standard release settings saves", () => {
  it.each(["user", "manager", "owner", "superadmin", "Admin", "admin "])("denies non-native-admin role %s before any storage or input validation", async role => {
    const { deps } = setup();
    await expect(saveStandardReleaseSettings({ ...handler, role }, null, deps)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(deps.settings).not.toHaveBeenCalled();
    expect(deps.writeSettings).not.toHaveBeenCalled();
  });

  it.each([null, {}, { id: 0, role: "admin" }, { id: 1, role: "" }, { id: NaN, role: "admin" }])("rejects an unauthenticated actor before storage: %j", async actor => {
    const { deps } = setup();
    await expect(getStandardReleaseSettings(actor as StandardReleaseSettingsActor, deps)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(saveStandardReleaseSettings(actor as StandardReleaseSettingsActor, defaults(), deps)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(deps.settings).not.toHaveBeenCalled();
    expect(deps.writeSettings).not.toHaveBeenCalled();
  });

  it("saves every state's editable booleans in one bounded batch and reads them back", async () => {
    const foreign = [
      { key: "docgen.estimateHeader.companyName", value: '"Unchanged header"' },
      { key: "mailroom_enabled", value: "false" },
    ];
    const { deps, stored } = setup(foreign);
    const rules = defaults().map((rule, index) => ({ ...rule, witness: index % 2 === 0, attorney: index % 3 === 0 }));
    const result = await saveStandardReleaseSettings(admin, [...rules].reverse(), deps);
    expect(result).toEqual({ rules, canEdit: true });
    expect(deps.settings).not.toHaveBeenCalled();
    expect(deps.writeSettings).toHaveBeenCalledTimes(1);
    const entries = vi.mocked(deps.writeSettings).mock.calls[0][0];
    expect(entries).toHaveLength(9);
    expect(new Set(entries.map(row => row.key)).size).toBe(9);
    expect(entries.map(row => row.key)).toEqual(rules.map(rule => prefix + rule.state));
    expect(entries.every(row => row.key.length <= 64 && row.value.length <= 255)).toBe(true);
    expect(entries.map(row => JSON.parse(row.value))).toEqual(rules);
    expect(stored().filter(row => !row.key.startsWith(prefix))).toEqual(foreign);
    expect(await getStandardReleaseSettings(handler, deps)).toEqual({ rules, canEdit: false });
  });

  it("persists controlled governing designations and the GA-only paragraph flag without a code change", async () => {
    const { deps } = setup();
    const rules = defaults().map(rule => rule.state === "VA" ? { ...rule, designation: "State" as const } : rule.state === "GA" ? { ...rule, georgiaParagraph: false } : rule);
    expect((await saveStandardReleaseSettings(admin, rules, deps)).rules).toEqual(rules);
    expect((await getStandardReleaseSettings(handler, deps)).rules).toEqual(rules);
    expect(deps.writeSettings).toHaveBeenCalledOnce();
  });

  it.each([
    ["not an array", null],
    ["missing state", defaults().slice(0, 8)],
    ["extra state", [...defaults(), defaults()[0]]],
    ["duplicate state", defaults().map((rule, index) => index === 8 ? defaults()[0] : rule)],
    ["unknown state", defaults().map((rule, index) => index === 0 ? { ...rule, state: "NY" } : rule)],
    ["changed canonical name", defaults().map((rule, index) => index === 0 ? { ...rule, name: "Other" } : rule)],
    ["invalid designation", defaults().map(rule => rule.state === "VA" ? { ...rule, designation: "Province" } : rule)],
    ["Georgia enabled elsewhere", defaults().map(rule => rule.state === "TX" ? { ...rule, georgiaParagraph: true } : rule)],
    ["string witness flag", defaults().map((rule, index) => index === 0 ? { ...rule, witness: "false" } : rule)],
    ["numeric attorney flag", defaults().map((rule, index) => index === 0 ? { ...rule, attorney: 1 } : rule)],
    ["unknown legal wording field", defaults().map((rule, index) => index === 0 ? { ...rule, wording: "Changed wording" } : rule)],
    ["missing boolean", defaults().map((rule, index) => index === 0 ? { state: rule.state, name: rule.name, designation: rule.designation, georgiaParagraph: rule.georgiaParagraph, witness: false } : rule)],
  ])("validates the entire strict table before storage: %s", async (_label, rules) => {
    const { deps } = setup();
    await expect(saveStandardReleaseSettings(admin, rules, deps)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(deps.settings).not.toHaveBeenCalled();
    expect(deps.writeSettings).not.toHaveBeenCalled();
  });

  it("does not report success or expose a driver error when an atomic batch fails", async () => {
    const original = defaults().map(entry);
    const { deps, stored } = setup(original);
    const secret = "SQL error UPDATE mail_settings password=private";
    vi.mocked(deps.writeSettings).mockImplementationOnce(async entries => {
      expect(entries).toHaveLength(9);
      throw new Error(secret);
    });
    const error = await expectSafeFailure(saveStandardReleaseSettings(admin, defaults().map(rule => ({ ...rule, witness: true })), deps), "PRECONDITION_FAILED", secret);
    expect(error.message).toMatch(/could not be confirmed saved/i);
    expect(error).not.toHaveProperty("rules");
    expect(stored()).toEqual(original);
    expect(deps.writeSettings).toHaveBeenCalledTimes(1);
  });
});

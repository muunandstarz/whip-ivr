import { afterEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { transformSync } from "esbuild";
import {
  STATES,
  runCalc,
  genLetter,
  genSnapsheet,
  type Claimant,
} from "./ProRataCalc";
import {
  createClaimantDraft,
  parseAmount,
  validateAllocationDraft,
  type AllocationDraft,
} from "./proRataInputs";

// Executable baseline comes only from the assigned, immutable repository HEAD.
const original = execFileSync(
  "git",
  [
    "show",
    "25e8f5ddd74ff07d630a77e40275a2f47c77c111:client/src/pages/ProRataCalc.tsx",
  ],
  { encoding: "utf8" }
);
const baselineCode = original.slice(
  original.indexOf("// ─── State Data"),
  original.indexOf("// ─── Claimant Card")
);
const baseline = new Function(
  transformSync(
    `${baselineCode}\nreturn { STATES, runCalc, genLetter, genSnapsheet };`,
    { loader: "ts", target: "es2022" }
  ).code
)() as {
  STATES: typeof STATES;
  runCalc: typeof runCalc;
  genLetter: typeof genLetter;
  genSnapsheet: typeof genSnapsheet;
};
const claimant = (id: string, patch: Partial<Claimant> = {}): Claimant => ({
  id,
  name: `Synthetic ${id}`,
  carrier: "Synthetic Carrier",
  fault: 0,
  pd: 0,
  pdDed: 0,
  pdOop: 0,
  bi: 0,
  biOop: 0,
  demandDate: "2026-11-01",
  ...patch,
});
const draft = (patch: Partial<AllocationDraft> = {}): AllocationDraft => ({
  stateCode: "MD",
  calcType: "both",
  claimNum: "SYNTHETIC-ONLY",
  memberFault: "100",
  pdLimit: "15000",
  biLimitPP: "30000",
  biLimitOcc: "60000",
  claimants: [{ ...createClaimantDraft("a"), pd: "0" }],
  ...patch,
});
const validate = (value: AllocationDraft) =>
  validateAllocationDraft(value, Object.keys(STATES));
afterEach(() => vi.useRealTimers());

describe("Pro Rata allocation and approved output parity", () => {
  it("keeps every state fact, legal note and reference limit unchanged", () =>
    expect(STATES).toEqual(baseline.STATES));
  it("preserves exact allocation objects and text for identical valid inputs across all states and calculation modes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
    const rows = [
      claimant("a", {
        pd: 20000.25,
        pdDed: 500,
        pdOop: 300.5,
        bi: 42000.33,
        biOop: 100,
      }),
      claimant("b", {
        pd: 18000.25,
        pdDed: 750.25,
        pdOop: 300,
        bi: 22000.11,
        fault: 52,
      }),
    ];
    for (const state of Object.keys(STATES))
      for (const type of ["both", "pd", "bi"])
        for (const fault of [0, 37.5, 100]) {
          const args = [
            state,
            fault,
            15000.5,
            30000.5,
            60000.5,
            type,
            "SYNTHETIC-ONLY",
            rows,
          ] as const;
          const actual = runCalc(...args);
          const expected = baseline.runCalc(...args);
          expect(actual).toEqual(expected);
          expect(genSnapsheet(actual)).toBe(baseline.genSnapsheet(expected));
          for (let idx = 0; idx < rows.length; idx++)
            expect(genLetter(actual, idx)).toBe(
              baseline.genLetter(expected, idx)
            );
        }
  });
  it("preserves all letter branches and first-dollar exhaustion wording", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
    const cases = [
      runCalc("MD", 100, 15000, 30000, 60000, "both", "", [
        claimant("a", { fault: 1, pd: 100, bi: 100 }),
      ]),
      runCalc("GA", 100, 25000, 25000, 50000, "both", "SYNTHETIC", [
        claimant("a", { fault: 50, pd: 100, bi: 100 }),
      ]),
      runCalc("TX", 100, 100, 100, 100, "pd", "SYNTHETIC", [
        claimant("a", { pd: 200, pdDed: 200, pdOop: 100 }),
      ]),
      runCalc("TX", 100, 1000, 1000, 1000, "both", "SYNTHETIC", [
        claimant("a", { pd: 2000, pdDed: 100, pdOop: 50, bi: 2000 }),
      ]),
      runCalc("TX", 0, 1000, 1000, 1000, "both", "SYNTHETIC", [
        claimant("a", { name: "", carrier: "", pd: 0, bi: 0 }),
      ]),
    ];
    for (const result of cases)
      expect(genLetter(result, 0)).toBe(baseline.genLetter(result, 0));
    expect(genLetter(cases[0], 999)).toBe(
      "Select a claimant to generate a letter."
    );
  });
  it("keeps first-dollar priority, payment caps, zero handling and fractional precision", () => {
    const rows = [
      claimant("a", { pd: 300, pdDed: 30, pdOop: 20 }),
      claimant("b", { pd: 100, pdDed: 10 }),
    ];
    const r = runCalc("TX", 100, 160, 100, 100, "pd", "SYNTHETIC", rows);
    expect(r.pdResults.map(c => c.payment)).toEqual([125, 35]);
    expect(r.pdResults.reduce((sum, c) => sum + c.payment, 0)).toBe(r.availPD);
    const underLimit = runCalc(
      "TX",
      100,
      10000,
      100,
      100,
      "pd",
      "SYNTHETIC",
      rows
    );
    expect(underLimit.pdResults.map(c => c.payment)).toEqual([350, 110]);
    const firstDollar = runCalc(
      "TX",
      100,
      30,
      100,
      100,
      "pd",
      "SYNTHETIC",
      rows
    );
    expect(firstDollar.pdResults.map(c => c.payment)).toEqual([25, 5]);
    expect(
      firstDollar.pdResults.every(
        c => c.firstDollarProRataApplied && c.damagesPayment === 0
      )
    ).toBe(true);
    const fractions = runCalc("TX", 100, 1, 100, 100, "pd", "SYNTHETIC", [
      claimant("a", { pd: 1 }),
      claimant("b", { pd: 1 }),
      claimant("c", { pd: 1 }),
    ]);
    expect(fractions.pdResults.map(c => c.payment)).toEqual([
      1 / 3,
      1 / 3,
      1 / 3,
    ]);
    expect(fractions.pdResults.reduce((sum, c) => sum + c.payment, 0)).toBe(1);
    for (const fault of [0, 100]) {
      const zero = runCalc("TX", fault, 0, 0, 0, "both", "SYNTHETIC", [
        claimant("a"),
      ]);
      expect(
        [...zero.pdResults, ...zero.biResults].every(
          c => c.payment === 0 && Number.isFinite(c.payment)
        )
      ).toBe(true);
    }
  });
  it("preserves BI caps and legal fault bars, including GA first-come exhaustion", () => {
    expect(
      runCalc("MD", 100, 100, 100, 100, "bi", "", [
        claimant("a", { bi: 100, fault: 1 }),
      ]).biResults[0].blocked
    ).toBe(true);
    expect(
      runCalc("GA", 100, 100, 100, 100, "bi", "", [
        claimant("a", { bi: 100, fault: 50 }),
      ]).biResults[0].blocked
    ).toBe(true);
    expect(
      runCalc("TX", 100, 100, 100, 100, "bi", "", [
        claimant("a", { bi: 100, fault: 50 }),
      ]).biResults[0].payment
    ).toBe(100);
    expect(
      runCalc("TX", 100, 100, 100, 100, "bi", "", [
        claimant("a", { bi: 100, fault: 51 }),
      ]).biResults[0].blocked
    ).toBe(true);
    const ga = runCalc("GA", 100, 100, 70, 100, "bi", "", [
      claimant("late", { bi: 100, demandDate: "2026-11-03" }),
      claimant("early", { bi: 100, demandDate: "2026-11-01" }),
      claimant("last", { bi: 100, demandDate: "2026-11-04" }),
    ]);
    expect(ga.biResults.map(c => [c.id, c.payment])).toEqual([
      ["early", 70],
      ["late", 30],
      ["last", 0],
    ]);
    expect(ga.biExhausted).toBe(true);
    expect(ga.biExhaustedAt).toBe("Synthetic late");
  });
  it("repairs only mismatched claimant association when Georgia BI order differs from PD order", () => {
    const result = runCalc("GA", 100, 1000, 5000, 10000, "both", "SYNTHETIC", [
      claimant("late", { pd: 100, bi: 777, demandDate: "2026-11-03" }),
      claimant("early", { pd: 200, bi: 2222, demandDate: "2026-11-01" }),
    ]);
    expect(result.pdResults.map(c => c.id)).toEqual(["late", "early"]);
    expect(result.biResults.map(c => c.id)).toEqual(["early", "late"]);
    expect(genLetter(result, 0)).toContain(
      "Your total bodily injury damages claimed: $777.00"
    );
    expect(genLetter(result, 0)).not.toContain("$2,222.00");
    // Same template, with its previously wrong positional BI result paired correctly.
    const correctlyPaired = {
      ...result,
      biResults: result.pdResults.map(
        c => result.biResults.find(b => b.id === c.id)!
      ),
    };
    expect(genLetter(result, 0)).toBe(baseline.genLetter(correctlyPaired, 0));
    expect(genLetter(result, 1)).toBe(baseline.genLetter(correctlyPaired, 1));
  });
});

describe("Pro Rata required facts and amount validation", () => {
  it.each(["0", "0.00", "1250.50", "1,250.50", "$1,250.50", ".5", " 1250.50 "])(
    "accepts supported amount %s without rounding it",
    value => expect(parseAmount(value)).not.toBeNull()
  );
  it.each([
    "",
    " ",
    "-1",
    "-0.01",
    "NaN",
    "Infinity",
    "12oops",
    "12,50",
    "1,00,000",
    "1e6",
    "--2",
    "0x10",
    "$$2",
    "9999999999999999999999999",
  ])("rejects blank, malformed, negative or unsafe amount %s", value =>
    expect(parseAmount(value)).toBeNull()
  );
  it("rejects blank required facts while allowing optional blanks and explicit zero", () => {
    expect(validate(draft()).issues).toEqual([]);
    const missing = validate(
      draft({
        memberFault: "",
        pdLimit: "",
        claimants: [createClaimantDraft("a")],
      })
    );
    expect(missing.issues.map(i => i.field)).toEqual([
      "memberFault",
      "pdLimit",
      "claimant-a-pd",
    ]);
    const zero = validate(
      draft({ memberFault: "0", pdLimit: "0", biLimitPP: "0", biLimitOcc: "0" })
    );
    expect(zero.issues).toEqual([]);
    expect(zero.claimants[0].pdOop).toBe(0);
  });
  it("rejects out-of-range faults, negative money, absent rows and invalid selected types", () => {
    const parsed = validate(
      draft({
        memberFault: "101",
        pdLimit: "-2",
        calcType: "bad",
        stateCode: "bad",
        claimants: [],
      })
    );
    expect(parsed.issues.map(i => i.field)).toEqual([
      "stateCode",
      "calcType",
      "memberFault",
      "pdLimit",
      "claimants",
    ]);
    const invalidRow = {
      ...createClaimantDraft("a"),
      pd: "abc",
      fault: "-1",
      pdDed: "-100",
    };
    expect(
      validate(draft({ claimants: [invalidRow] })).issues.map(i => i.field)
    ).toEqual(["claimant-a-fault", "claimant-a-pd", "claimant-a-pdDed"]);
  });
  it("requires actual valid Georgia demand dates only for positive BI amounts", () => {
    const row = { ...createClaimantDraft("a"), bi: "100" };
    for (const date of ["", "2026-02-30", "not-a-date"])
      expect(
        validate(
          draft({ stateCode: "GA", claimants: [{ ...row, demandDate: date }] })
        ).issues.some(i => i.field === "claimant-a-demandDate")
      ).toBe(true);
    expect(
      validate(
        draft({
          stateCode: "GA",
          claimants: [{ ...row, demandDate: "2026-02-28" }],
        })
      ).issues
    ).toEqual([]);
    expect(validate(draft({ stateCode: "GA", calcType: "pd" })).issues).toEqual(
      []
    );
    expect(
      validate(draft({ stateCode: "GA", claimants: [{ ...row, bi: "0" }] }))
        .issues
    ).toEqual([]);
  });
  it("ignores inactive calculation amounts and rejects aggregate precision overflow", () => {
    const row = { ...createClaimantDraft("a"), pd: "0", bi: "bad" };
    expect(
      validate(
        draft({
          calcType: "pd",
          biLimitPP: "",
          biLimitOcc: "",
          claimants: [row],
        })
      ).issues
    ).toEqual([]);
    const large = String(Number.MAX_SAFE_INTEGER / 200);
    const total = validate(
      draft({
        claimants: [
          {
            ...createClaimantDraft("a"),
            pd: large,
            pdDed: large,
            pdOop: large,
          },
        ],
      })
    );
    expect(total.issues.map(i => i.field)).toContain("claimants");
  });
  it("creates independent empty claimant rows for resets without retaining claimant facts", () => {
    const a = createClaimantDraft("reset-a"),
      b = createClaimantDraft("reset-b");
    expect(a.id).not.toBe(b.id);
    expect({ ...a, id: "" }).toEqual({ ...b, id: "" });
    expect(a.pd).toBe("");
    expect(a.name).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import {
  calculateDeskExpression,
  MAX_DESK_EXPRESSION_LENGTH,
} from "./deskCalculator";

describe("calculateDeskExpression", () => {
  it.each([
    ["0", "0"],
    ["42", "42"],
    ["00012.500", "12.5"],
    [".5 + 1.", "1.5"],
    [" 12.5 +\t7.25\n", "19.75"],
    ["2 + 3 * 4", "14"],
    ["18 / 3 * 2", "12"],
    ["10 - 4 - 1", "5"],
    ["(2 + 3) * 4", "20"],
    ["((8 + 4) / (5 - 2))", "4"],
    ["-5 + 2", "-3"],
    ["-2 * -3", "6"],
    ["2--3", "5"],
    ["--2", "2"],
    ["-(2 + 3) * 2", "-10"],
    ["8 / -2", "-4"],
    ["2 × 3 + 8 ÷ 4", "8"],
    ["2 * 3 + 8 / 4", "8"],
    ["2 × 3 / 2 ÷ .5", "6"],
  ])("evaluates %s as %s", (expression, expected) => {
    expect(calculateDeskExpression(expression)).toBe(expected);
  });

  it.each([
    ["50%", "0.5"],
    ["200 * 10%", "20"],
    ["200 + 10%", "200.1"],
    ["200 - 10%", "199.9"],
    ["(20 + 30)%", "0.5"],
    ["-50%", "-0.5"],
    ["100%%", "0.01"],
    ["1 / 50%", "2"],
  ])("treats postfix percent literally as division by 100: %s", (expression, expected) => {
    expect(calculateDeskExpression(expression)).toBe(expected);
  });

  it.each([
    ["0.1 + 0.2", "0.3"],
    ["1 / 3", "0.333333333333"],
    ["2 / 3", "0.666666666667"],
    ["1234567890123", "1234567890120"],
    ["1000000000000000000000", "1000000000000000000000"],
    ["-1000000000000000000000", "-1000000000000000000000"],
    ["0.00000001", "0.00000001"],
    ["-0.00000001", "-0.00000001"],
    ["0.000000012345678901234", "0.0000000123456789012"],
    ["-0", "0"],
    ["0 / -2", "0"],
    ["1 / 3 * 3", "1"],
  ])("normalizes only the final result without scientific notation: %s", (expression, expected) => {
    const result = calculateDeskExpression(expression);
    expect(result).toBe(expected);
    expect(result).not.toMatch(/e|Infinity|NaN/);
  });

  it("expands very small and large finite values without scientific notation", () => {
    const small = calculateDeskExpression(`1${"%".repeat(150)}`);
    expect(small).toBe(`0.${"0".repeat(299)}1`);
    const large = calculateDeskExpression(`1/(1${"%".repeat(150)})`);
    expect(large).toBe(`1${"0".repeat(300)}`);
  });

  it.each(["", " ", "\n\t"])("explains empty input %j", expression => {
    expect(() => calculateDeskExpression(expression)).toThrow("Enter a calculation first.");
  });

  it.each(["1+", "1/", "-", "(", "(2+3", "2*(3+4", "1 + (2 *"])(
    "gives a friendly error for incomplete input %s",
    expression => {
      expect(() => calculateDeskExpression(expression)).toThrow(/Complete|closing parenthesis/);
    },
  );

  it.each([
    ".", "1.2.3", "..5", "()", ")", "1)", "1 2", "2(3)", "(2)3",
    "(2)(3)", "%1", "*2", "/2", "+2", "2++3", "2**3", "2//3", "2+/3",
  ])("rejects malformed input %s", expression => {
    expect(() => calculateDeskExpression(expression)).toThrow(Error);
    expect(() => calculateDeskExpression(expression)).not.toThrow(/RangeError|SyntaxError|NaN/);
  });

  it.each([
    "1e3", "0x10", "Infinity", "NaN", "Math.random()", "alert(1)",
    "globalThis.process.exit()", "1;2", "`${1}`", "[1]", "1,000", "2^3",
    "constructor.constructor('return 1')()",
  ])("rejects unsupported syntax and injection text %s", expression => {
    expect(() => calculateDeskExpression(expression)).toThrow("Use only numbers");
  });

  it.each(["1/0", "0/0", "1/-0", "5 ÷ (3 - 3)", "1/(0%)"])(
    "rejects division by zero in %s",
    expression => {
      expect(() => calculateDeskExpression(expression)).toThrow("Cannot divide by zero.");
    },
  );

  it("enforces the 160-character bound on the original input, including whitespace", () => {
    expect(MAX_DESK_EXPRESSION_LENGTH).toBe(160);
    expect(calculateDeskExpression("1".padEnd(MAX_DESK_EXPRESSION_LENGTH))).toBe("1");
    expect(() => calculateDeskExpression("1".padEnd(MAX_DESK_EXPRESSION_LENGTH + 1)))
      .toThrow("Keep calculations to 160 characters or fewer.");
    expect(() => calculateDeskExpression(" ".repeat(MAX_DESK_EXPRESSION_LENGTH + 1)))
      .toThrow("Keep calculations to 160 characters or fewer.");
  });

  it("bounds nested parentheses and unary negation before recursion becomes unsafe", () => {
    expect(calculateDeskExpression(`${"(".repeat(32)}1${")".repeat(32)}`)).toBe("1");
    expect(calculateDeskExpression(`${"-".repeat(32)}1`)).toBe("1");
    for (const expression of [
      `${"(".repeat(33)}1${")".repeat(33)}`,
      `${"-".repeat(33)}1`,
      `${"(-".repeat(17)}1${")".repeat(17)}`,
    ]) {
      expect(() => calculateDeskExpression(expression))
        .toThrow("Use no more than 32 nested parentheses or minus signs.");
    }
  });

  it("rejects arithmetic overflow within the length bound instead of displaying Infinity", () => {
    const overflow = `1/(1${"%".repeat(155)})`;
    expect(overflow.length).toBe(MAX_DESK_EXPRESSION_LENGTH);
    expect(() => calculateDeskExpression(overflow)).toThrow("The result is too large.");
  });

  it("is reusable and does not retain input or result state between calculations", () => {
    expect(calculateDeskExpression("3+4")).toBe("7");
    expect(() => calculateDeskExpression("3/")).toThrow();
    expect(calculateDeskExpression("8-2")).toBe("6");
    expect(calculateDeskExpression("3+4")).toBe("7");
  });
});

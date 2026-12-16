export const MAX_DESK_EXPRESSION_LENGTH = 160;

const MAX_EXPRESSION_DEPTH = 32;
const RESULT_SIGNIFICANT_DIGITS = 12;

function finite(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error("The result is too large. Try smaller numbers.");
  }
  return value;
}

/** Round only the final result, and expand scientific notation for the display. */
function formatResult(value: number): string {
  const rounded = finite(Number(value.toPrecision(RESULT_SIGNIFICANT_DIGITS)));
  if (rounded === 0) return "0";

  const [coefficient, exponentText] = rounded.toString().split("e");
  if (exponentText === undefined) return coefficient;

  const sign = coefficient.startsWith("-") ? "-" : "";
  const unsigned = coefficient.replace(/^-/, "");
  const [integer, fraction = ""] = unsigned.split(".");
  const digits = integer + fraction;
  const decimalPosition = integer.length + Number(exponentText);
  if (decimalPosition <= 0) {
    return `${sign}0.${"0".repeat(-decimalPosition)}${digits}`;
  }
  if (decimalPosition >= digits.length) {
    return sign + digits + "0".repeat(decimalPosition - digits.length);
  }
  return `${sign}${digits.slice(0, decimalPosition)}.${digits.slice(decimalPosition)}`;
}

/**
 * Evaluate a local scratch calculation without executing code or changing fields.
 * Supports decimal numbers, + - * / (also × ÷), parentheses and unary minus.
 * Postfix % is literally division by 100: 200 + 10% is 200.1, not 220.
 * Uses ordinary finite JavaScript arithmetic, rounded to 12 significant digits
 * only for the final plain-decimal display; this is not financial decimal math.
 * Throws a user-facing Error for invalid/incomplete input or unsafe bounds.
 */
export function calculateDeskExpression(expression: string): string {
  if (expression.length > MAX_DESK_EXPRESSION_LENGTH) {
    throw new Error(`Keep calculations to ${MAX_DESK_EXPRESSION_LENGTH} characters or fewer.`);
  }
  if (!expression.trim()) throw new Error("Enter a calculation first.");
  if (!/^[0-9+\-*/().%×÷\s]+$/.test(expression)) {
    throw new Error("Use only numbers, decimal points, + − × ÷, parentheses and %.");
  }

  const input = expression.replace(/×/g, "*").replace(/÷/g, "/");
  let position = 0;

  function skipSpaces(): void {
    while (position < input.length && /\s/.test(input[position])) position++;
  }

  function peek(): string | undefined {
    skipSpaces();
    return input[position];
  }

  function parseExpression(depth: number): number {
    let value = parseTerm(depth);
    while (true) {
      const operator = peek();
      if (operator !== "+" && operator !== "-") return value;
      position++;
      const right = parseTerm(depth);
      value = finite(operator === "+" ? value + right : value - right);
    }
  }

  function parseTerm(depth: number): number {
    let value = parseUnary(depth);
    while (true) {
      const operator = peek();
      if (operator !== "*" && operator !== "/") return value;
      position++;
      const right = parseUnary(depth);
      if (operator === "/" && right === 0) {
        throw new Error("Cannot divide by zero.");
      }
      value = finite(operator === "*" ? value * right : value / right);
    }
  }

  function parseUnary(depth: number): number {
    if (depth > MAX_EXPRESSION_DEPTH) {
      throw new Error(`Use no more than ${MAX_EXPRESSION_DEPTH} nested parentheses or minus signs.`);
    }
    if (peek() === "-") {
      position++;
      return -parseUnary(depth + 1);
    }
    let value = parsePrimary(depth);
    while (peek() === "%") {
      position++;
      value /= 100;
    }
    return value;
  }

  function parsePrimary(depth: number): number {
    const token = peek();
    if (token === undefined) {
      throw new Error("Complete the calculation with a number or closing parenthesis.");
    }
    if (token === "(") {
      position++;
      const value = parseExpression(depth + 1);
      if (peek() !== ")") throw new Error("Add the missing closing parenthesis.");
      position++;
      return value;
    }
    const start = position;
    while (position < input.length && /[0-9.]/.test(input[position])) position++;
    const number = input.slice(start, position);
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(number)) {
      throw new Error("Enter a valid number with at most one decimal point.");
    }
    return finite(Number(number));
  }

  const result = parseExpression(0);
  if (peek() !== undefined) {
    throw new Error("Check the operators and parentheses; use an operator between numbers.");
  }
  return formatResult(result);
}

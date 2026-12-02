import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import ts from "typescript";
import { REFERENCE_CONTENT_MANIFEST } from "./reference-content-manifest.mjs";

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const OUTPUT_PATH = "client/src/lib/referenceStaticContent.generated.json";
const visibleProps = new Set(["label", "title", "description", "placeholder", "hint", "helpText", "emptyText", "tooltip", "alt"]);
const inlineTags = new Set(["span", "strong", "em", "b", "i", "small", "code", "a", "time", "mark", "br"]);
const decode = text => text.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, entity => {
  const named = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " " };
  if (named[entity]) return named[entity];
  const hex = entity.startsWith("&#x");
  const number = Number.parseInt(entity.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
  return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
});
const clean = text => decode(text).replace(/\s+/g, " ").trim();
function unwrap(node) {
  while (node && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) || ts.isTypeAssertionExpression(node))) node = node.expression;
  return node;
}
// Never evaluate JavaScript or resolve identifiers/imports/runtime inputs.
function literals(node) {
  node = unwrap(node);
  if (!node) return [];
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isConditionalExpression(node)) return [...literals(node.whenTrue), ...literals(node.whenFalse)];
  if (ts.isBinaryExpression(node) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind)) return literals(node.right);
  return [];
}
function declaration(source, name) {
  let found;
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) found = statement;
    if (ts.isVariableStatement(statement)) for (const item of statement.declarationList.declarations) {
      if (ts.isIdentifier(item.name) && item.name.text === name) found = item;
    }
  }
  if (!found) throw new Error(`Missing explicit scope ${name} in ${source.fileName}`);
  return found;
}
function property(node, name) {
  node = unwrap(node);
  return ts.isObjectLiteralExpression(node) ? node.properties.find(item => ts.isPropertyAssignment(item) && item.name.getText().replace(/^['"]|['"]$/g, "") === name)?.initializer : undefined;
}
function dataStrings(node, fields) {
  node = unwrap(node);
  if (!node) return [];
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(item => dataStrings(item, fields));
  if (ts.isObjectLiteralExpression(node)) return (fields ?? []).flatMap(field => dataStrings(property(node, field)));
  return literals(node);
}
function staticRows(source, config) {
  let node = unwrap(declaration(source, config.name).initializer);
  if (config.arrayReceiver) {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) throw new Error(`Invalid static array receiver ${config.name}`);
    node = unwrap(node.expression.expression);
  }
  const rows = ts.isArrayLiteralExpression(node) ? [...node.elements] : [node];
  return rows.flatMap(row => {
    const label = clean(["term", "label", "title", "name", "city"].flatMap(field => literals(property(row, field))).join(" · ")) || config.name.replace(/_/g, " ");
    if (config.excludeLabels?.includes(label)) return [];
    if (config.children) {
      const children = unwrap(property(row, config.children));
      if (!children || !ts.isArrayLiteralExpression(children)) throw new Error(`Missing approved child array ${config.name}`);
      const prefix = dataStrings(row, config.parentFields).join(" · ");
      return children.elements.map(child => ({ label: clean([prefix, ...literals(property(child, "label"))].join(" · ")), text: clean(dataStrings(child, config.fields).join(" · ")) }));
    }
    return [{ label, text: clean(dataStrings(row, config.fields).join(" · ")) }];
  }).filter(row => row.text);
}
function combine(parts) {
  let variants = [""];
  for (const alternatives of parts) {
    if (!alternatives.length) continue;
    // Avoid exponential branch expansion; individual descendants still get indexed.
    if (variants.length * alternatives.length > 64) return [];
    variants = variants.flatMap(prefix => alternatives.map(text => `${prefix} ${text}`));
  }
  return variants;
}
function jsxPassages(scope, helpers) {
  const texts = [];
  const add = text => { text = clean(text); if (/[\p{L}\p{N}]/u.test(text)) texts.push(text); };
  const tag = node => node.tagName.getText();
  const excluded = node => ["style", "script"].includes(tag(node)) || node.attributes.properties.some(prop => ts.isJsxAttribute(prop) && prop.name.text === "hidden" && (!prop.initializer || prop.initializer.getText() === "{true}"));
  const inlineText = child => {
    if (ts.isJsxText(child)) return [child.text];
    if (ts.isJsxExpression(child)) return literals(child.expression);
    if (ts.isJsxElement(child) && inlineTags.has(tag(child.openingElement)) && !excluded(child.openingElement)) return combine(child.children.map(inlineText));
    return [];
  };
  const visit = node => {
    if (ts.isJsxElement(node)) {
      if (excluded(node.openingElement)) return;
      let inlineRun = [];
      const flush = () => { combine(inlineRun).forEach(add); inlineRun = []; };
      for (const child of node.children) {
        const alternatives = inlineText(child);
        if (alternatives.length) inlineRun.push(alternatives);
        else flush();
      }
      flush();
      visitProps(node.openingElement);
      for (const child of node.children) visit(child);
      return;
    }
    if (ts.isJsxSelfClosingElement(node)) { if (!excluded(node)) visitProps(node); return; }
    if (ts.isJsxAttribute(node)) return; // Never traverse event handlers, CSS or other technical props.
    if (node !== scope && ts.isFunctionDeclaration(node)) return; // Not a rendered component subtree.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && helpers[node.expression.text]) {
      add(helpers[node.expression.text].flatMap(index => literals(node.arguments[index])).join(" · "));
    }
    // Calls are inspected only for JSX descendants or explicit field helper positions;
    // strings in API calls, local state initializers and document builders are not content.
    ts.forEachChild(node, visit);
  };
  const visitProps = node => {
    const parts = [];
    for (const prop of node.attributes.properties) {
      if (!ts.isJsxAttribute(prop)) continue;
      if (visibleProps.has(prop.name.text)) parts.push(ts.isJsxExpression(prop.initializer) ? literals(prop.initializer.expression) : literals(prop.initializer));
      // Components passed via visible slots can contain additional JSX/help text.
      if (prop.initializer && ts.isJsxExpression(prop.initializer) && ["actions", "children", "footer", "header"].includes(prop.name.text)) visit(prop.initializer.expression);
    }
    combine(parts).forEach(add);
  };
  visit(scope);
  return [...new Set(texts)];
}
/** Testable pure extraction; does not execute or import the supplied source. */
export function extractStaticJsxCopy(text, scopeName, helperCalls = {}) {
  const source = ts.createSourceFile("local-page.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  return jsxPassages(declaration(source, scopeName), helperCalls);
}
export function generateReferenceContentIndex(root = PROJECT_ROOT) {
  const files = new Map();
  const load = file => {
    if (!files.has(file)) {
      if (!/^client\/src\/(pages|components)\/.+\.(tsx|ts)$/.test(file) || /(?:test|fixture|\.facts)/i.test(file)) throw new Error(`Unsafe source ${file}`);
      const text = fs.readFileSync(path.join(root, file), "utf8");
      files.set(file, { ast: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS), hash: createHash("sha256").update(text).digest("hex") });
    }
    return files.get(file);
  };
  const passages = {}, coverage = [];
  for (const entry of REFERENCE_CONTENT_MANIFEST) {
    const result = [];
    for (const source of entry.sources) {
      const { ast } = load(source.file);
      for (const name of source.jsx ?? []) for (const text of jsxPassages(declaration(ast, name), source.helperCalls ?? {})) {
        result.push({ label: "Static page help", text, source: entry.mode === "static-help-only" ? "Static local help only — not workspace or caller records" : "Static local page copy — review full page and applicability" });
      }
      for (const config of source.data ?? []) for (const row of staticRows(ast, config)) result.push({ ...row, source: config.source ?? "Existing static local reference copy — review full page and applicability" });
    }
    passages[entry.href] = [...new Map(result.map(item => [JSON.stringify(item), item])).values()];
    coverage.push({ href: entry.href, mode: entry.mode, passageCount: passages[entry.href].length, sources: [...new Set(entry.sources.map(source => source.file))] });
  }
  return { version: 1, coverage, sourceHashes: Object.fromEntries([...files].map(([file, { hash }]) => [file, hash])), passages };
}
export function serializedReferenceContentIndex(root = PROJECT_ROOT) {
  return `${JSON.stringify(generateReferenceContentIndex(root), null, 2)}\n`;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const generated = serializedReferenceContentIndex();
  const output = path.join(PROJECT_ROOT, OUTPUT_PATH);
  if (process.argv.includes("--check")) {
    if (!fs.existsSync(output) || fs.readFileSync(output, "utf8") !== generated) {
      console.error("Reference content index is stale. Run node scripts/generate-reference-content-index.mjs");
      process.exitCode = 1;
    } else console.log("Reference content index is current.");
  } else {
    fs.writeFileSync(output, generated);
    console.log(`Generated ${OUTPUT_PATH} from explicit local static sources.`);
  }
}

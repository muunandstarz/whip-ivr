import {
  PDFArray, PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull,
  PDFNumber, PDFObject, PDFRef, PDFString,
} from "pdf-lib";

function reject(): never { throw new Error("AvowPrint: Unsupported malformed, shared or unbounded PDF accessibility structure."); }
const STANDARD_ROLES = new Set(("Document Part Art Sect Div BlockQuote Caption TOC TOCI Index NonStruct Private " +
  "P H H1 H2 H3 H4 H5 H6 L LI Lbl LBody Table TR TH TD THead TBody TFoot Span Quote Note Reference BibEntry Code Link Annot Ruby RB RT RP Warichu WT WP Figure Formula Form").split(" "));
const ATTRIBUTE_KEYS = new Set(("O Placement WritingMode BackgroundColor BorderColor BorderStyle BorderThickness " +
  "Color Padding SpaceBefore SpaceAfter StartIndent EndIndent TextIndent TextAlign BBox Width Height " +
  "BlockAlign InlineAlign TBorderStyle TPadding BaselineShift LineHeight TextDecorationColor TextDecorationThickness " +
  "TextDecorationType ColumnCount ColumnGap ColumnWidths GlyphOrientationVertical RubyAlign RubyPosition " +
  "ListNumbering RowSpan ColSpan Headers Scope Summary Role checked Desc").split(" "));
const RESERVED_NAMES = new Set("Action JavaScript Launch SubmitForm ImportData GoTo GoToR GoToE URI Named Rendition Movie Sound RichMedia Screen 3D FileAttachment Widget Sig".split(" "));

/** This proves ONLY nonvisual accessibility roles. It never admits a source by
 * itself: the caller must still scan every original object, including orphans.
 * Attribute dictionaries/arrays are edge-checked before scanner memoization so
 * reuse under an unknown catalog, annotation or action role cannot inherit trust.
 */
export function inspectAvowPdfStructure(doc: PDFDocument): {
  present: boolean;
  allowsAttribute: (dict: PDFDict, key: string) => boolean;
  assertOccurrence: (object: PDFObject, parent?: PDFDict | PDFArray, key?: string) => void;
} {
  const resolve = (input: PDFObject | undefined): PDFObject | undefined => {
    const refs = new Set<PDFRef>();
    while (input instanceof PDFRef) {
      if (refs.has(input) || refs.size >= 64) reject();
      refs.add(input); input = doc.context.lookup(input);
      if (!input) reject();
    }
    return input;
  };
  const get = (dict: PDFDict, key: string) => resolve(dict.get(PDFName.of(key), true));
  const name = (input: PDFObject | undefined) => input instanceof PDFName ? input.decodeText() : undefined;
  const integer = (input: PDFObject | undefined) => input instanceof PDFNumber && Number.isSafeInteger(input.asNumber()) && input.asNumber() >= 0;
  const string = (input: PDFObject | undefined) => (input instanceof PDFString || input instanceof PDFHexString) && input.asBytes().length <= 65536;
  const edges = new Map<PDFObject, Map<PDFDict | PDFArray, Set<string>>>();
  const edge = (object: PDFObject, parent: PDFDict | PDFArray, key: string) => {
    const parents = edges.get(object) ?? new Map<PDFDict | PDFArray, Set<string>>();
    const keys = parents.get(parent) ?? new Set<string>(); keys.add(key); parents.set(parent, keys); edges.set(object, parents);
  };
  const elements = new Set<PDFDict>(), attributed = new Set<PDFDict>();
  const rawRoot = doc.catalog.get(PDFName.of("StructTreeRoot"), true);
  if (rawRoot === undefined) return { present: false, allowsAttribute: () => false, assertOccurrence: () => {} };
  const root = resolve(rawRoot);
  if (!(root instanceof PDFDict) || name(get(root, "Type")) !== "StructTreeRoot" ||
      root.entries().some(([key]) => !["Type", "K", "ParentTree", "ParentTreeNextKey", "RoleMap"].includes(key.decodeText()))) reject();
  edge(root, doc.catalog, "StructTreeRoot");
  const roles = get(root, "RoleMap");
  if (roles !== undefined && (!(roles instanceof PDFDict) || roles.entries().length > 256)) reject();
  const validRole = (role: string | undefined) => {
    const seen = new Set<string>();
    while (role && !STANDARD_ROLES.has(role)) {
      if (!(roles instanceof PDFDict) || seen.has(role) || seen.size >= 64) return false;
      seen.add(role); role = name(get(roles, role));
    }
    return !!role;
  };
  if (roles instanceof PDFDict) for (const [key, value] of roles.entries())
    if (!(resolve(value) instanceof PDFName) || !validRole(key.decodeText())) reject();
  const pages = new Set<PDFDict>(doc.getPages().map(page => page.node));
  const mcids = new Map<PDFDict, Map<number, PDFDict>>();
  let work = 0;
  const bounded = (depth: number) => { if (++work > 50000 || depth > 64) reject(); };
  const passive = (input: PDFObject | undefined, depth: number, parent: PDFDict | PDFArray, key: string): void => {
    bounded(depth); const value = resolve(input);
    if (value instanceof PDFArray) {
      if (depth > 4 || value.size() > 256 || edges.has(value)) reject();
      edge(value, parent, key);
      value.asArray().forEach((item, index) => passive(item, depth + 1, value, String(index)));
    } else if (!(value instanceof PDFNumber && Number.isFinite(value.asNumber())) &&
        !(value instanceof PDFName && !RESERVED_NAMES.has(value.decodeText())) &&
        !(value instanceof PDFBool) && value !== PDFNull && !string(value)) reject();
  };
  const attribute = (input: PDFObject | undefined, parent: PDFDict | PDFArray, key: string) => {
    const value = resolve(input);
    if (!(value instanceof PDFDict) || edges.has(value) ||
        !["Layout", "List", "Table", "PrintField"].includes(name(get(value, "O")) ?? "") ||
        value.entries().some(([entry]) => !ATTRIBUTE_KEYS.has(entry.decodeText()))) reject();
    edge(value, parent, key);
    for (const [entry, item] of value.entries()) passive(item, 0, value, entry.decodeText());
  };
  const attributes = (element: PDFDict) => {
    const value = get(element, "A");
    if (value === undefined) return;
    attributed.add(element);
    if (value instanceof PDFArray) {
      if (!value.size() || value.size() > 128 || edges.has(value)) reject();
      edge(value, element, "A"); let previousAttribute = false;
      for (let i = 0; i < value.size(); i++) {
        const item = resolve(value.get(i));
        if (integer(item)) { if (!previousAttribute) reject(); previousAttribute = false; }
        else { attribute(item, value, String(i)); previousAttribute = true; }
      }
    } else attribute(value, element, "A");
  };
  const kidArrays = new Set<PDFArray>();
  const children = (input: PDFObject | undefined, parent: PDFDict, page: PDFDict | undefined, depth: number,
      edgeParent: PDFDict | PDFArray = parent, edgeKey = "K"): void => {
    bounded(depth); const value = resolve(input);
    if (value instanceof PDFArray) {
      if (!value.size() || value.size() > 10000 || kidArrays.has(value)) reject();
      kidArrays.add(value); edge(value, edgeParent, edgeKey);
      value.asArray().forEach((item, index) => children(item, parent, page, depth + 1, value, String(index))); return;
    }
    if (integer(value)) {
      if (parent === root || !page) reject();
      const ids = mcids.get(page) ?? new Map<number, PDFDict>(), id = (value as PDFNumber).asNumber();
      if (ids.has(id)) reject(); ids.set(id, parent); mcids.set(page, ids); return;
    }
    if (!(value instanceof PDFDict) || elements.has(value) || elements.size >= 10000 || name(get(value, "Type")) !== "StructElem" ||
        get(value, "P") !== parent || !validRole(name(get(value, "S"))) ||
        value.entries().some(([key]) => !["Type", "S", "P", "Pg", "K", "A", "T", "Lang", "Alt", "ActualText", "E", "ID", "R"].includes(key.decodeText()))) reject();
    elements.add(value);
    edge(value, edgeParent, edgeKey); edge(parent, value, "P");
    const ownPage = get(value, "Pg");
    if (ownPage !== undefined && (!(ownPage instanceof PDFDict) || !pages.has(ownPage))) reject();
    const effectivePage = ownPage === undefined ? page : ownPage as PDFDict;
    for (const key of ["T", "Lang", "Alt", "ActualText", "E", "ID"]) if (get(value, key) !== undefined && !string(get(value, key))) reject();
    if (get(value, "R") !== undefined && !integer(get(value, "R"))) reject();
    attributes(value);
    if (get(value, "K") !== undefined) children(get(value, "K"), value, effectivePage, depth + 1);
  };
  children(get(root, "K"), root, undefined, 0);
  if (!elements.size) reject();
  if (get(root, "ParentTreeNextKey") !== undefined && !integer(get(root, "ParentTreeNextKey"))) reject();
  const numbers = new Map<number, PDFArray>(), treeSeen = new Set<PDFDict>();
  const readParentTree = (input: PDFObject | undefined, depth: number): [number, number] => {
    bounded(depth); const node = resolve(input);
    if (!(node instanceof PDFDict) || treeSeen.has(node) || treeSeen.size >= 10000 ||
        node.entries().some(([key]) => !["Nums", "Kids", "Limits"].includes(key.decodeText()))) reject();
    treeSeen.add(node);
    const nums = get(node, "Nums"), kids = get(node, "Kids");
    if ((nums === undefined) === (kids === undefined)) reject();
    const range: number[] = [];
    if (nums !== undefined) {
      if (!(nums instanceof PDFArray) || !nums.size() || nums.size() % 2 || nums.size() > 20000) reject();
      for (let i = 0; i < nums.size(); i += 2) {
        const key = resolve(nums.get(i)), entries = resolve(nums.get(i + 1));
        if (!integer(key) || !(entries instanceof PDFArray) || entries.size() > 50000) reject();
        const id = (key as PDFNumber).asNumber();
        if (numbers.has(id) || (range.length && id <= range[range.length - 1])) reject();
        numbers.set(id, entries); range.push(id);
        entries.asArray().forEach((item, index) => {
          bounded(depth); const element = resolve(item);
          if (element !== PDFNull) {
            if (!(element instanceof PDFDict) || !elements.has(element)) reject();
            edge(element, entries, String(index));
          }
        });
      }
    } else {
      if (!(kids instanceof PDFArray) || !kids.size() || kids.size() > 10000) reject();
      for (const kid of kids.asArray()) { const [low, high] = readParentTree(kid, depth + 1); if (range.length && low <= range[range.length - 1]) reject(); range.push(low, high); }
    }
    const low = range[0], high = range[range.length - 1], limits = get(node, "Limits");
    if (limits !== undefined && (!(limits instanceof PDFArray) || limits.size() !== 2 ||
        !(resolve(limits.get(0)) instanceof PDFNumber) || !(resolve(limits.get(1)) instanceof PDFNumber) ||
        (resolve(limits.get(0)) as PDFNumber).asNumber() !== low || (resolve(limits.get(1)) as PDFNumber).asNumber() !== high)) reject();
    return [low, high];
  };
  const parentTree = get(root, "ParentTree");
  if (parentTree !== undefined) readParentTree(parentTree, 0);
  const pageKeys = new Set<number>();
  for (const page of Array.from(pages)) {
    const ids = mcids.get(page), key = get(page, "StructParents");
    if (key === undefined) { if (ids?.size) reject(); continue; }
    if (!integer(key) || pageKeys.has((key as PDFNumber).asNumber())) reject();
    pageKeys.add((key as PDFNumber).asNumber());
    const entries = numbers.get((key as PDFNumber).asNumber());
    if (!entries) reject();
    entries.asArray().forEach((item, id) => { if (resolve(item) !== (ids?.get(id) ?? PDFNull)) reject(); });
    if (ids && Array.from(ids.keys()).some(id => id >= entries.size())) reject();
  }
  if (numbers.size !== pageKeys.size) reject();
  const mark = get(doc.catalog, "MarkInfo");
  if (mark !== undefined && (!(mark instanceof PDFDict) || mark.entries().some(([key, value]) =>
      !["Marked", "UserProperties", "Suspects"].includes(key.decodeText()) || !(resolve(value) instanceof PDFBool)))) reject();
  return {
    present: true,
    allowsAttribute: (dict, key) => key === "A" && attributed.has(dict),
    assertOccurrence: (object, parent, key) => {
      if (edges.has(object) && parent !== undefined && (!key || !edges.get(object)?.get(parent)?.has(key))) reject();
      if (object instanceof PDFDict && name(get(object, "Type")) === "StructElem" && !elements.has(object)) reject();
      if (object instanceof PDFDict && name(get(object, "Type")) === "StructTreeRoot" && object !== root) reject();
    },
  };
}

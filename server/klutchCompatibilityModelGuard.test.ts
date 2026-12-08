import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

const workspace = fs.readFileSync("client/src/components/KlutchPolicyDocumentsWorkspace.tsx", "utf8");
const parsed = ts.createSourceFile("KlutchPolicyDocumentsWorkspace.tsx", workspace, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = parsed.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === "KlutchPolicyDocumentsWorkspace")!;

function functionSource(name: string, statements: ts.NodeArray<ts.Statement> = component.body!.statements) {
  const node = statements.find((entry): entry is ts.FunctionDeclaration => ts.isFunctionDeclaration(entry) && entry.name?.text === name);
  if (!node) throw new Error(`Missing real workspace function: ${name}`);
  return node.getText(parsed).replace(/^export /, "");
}

function variableSource(name: string) {
  const node = component.body!.statements.find((entry) => ts.isVariableStatement(entry) && entry.declarationList.declarations.some((declaration) => declaration.name.getText(parsed) === name));
  if (!node) throw new Error(`Missing real workspace variable: ${name}`);
  return node.getText(parsed);
}

const helper = functionSource("requiresKlutchActiveWorkspace", parsed.statements);
const preview = functionSource("previewDocument");
const create = functionSource("createDocument");
const builder = variableSource("buildPdf");
const message = parsed.statements.find((entry) => ts.isVariableStatement(entry) && entry.declarationList.declarations.some((declaration) => declaration.name.getText(parsed) === "KLUTCH_ACTIVE_WORKSPACE_MESSAGE"))!.getText(parsed);
const kinds = ["declarations", "tnc_denial", "carrier_position", "cancellation_notice", "endorsement"] as const;

function evaluate(source: string, context: Record<string, any> = {}) {
  const script = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, jsx: ts.JsxEmit.React } }).outputText;
  return vm.runInNewContext(script, context);
}

const requiresActive = evaluate(`${helper}\nrequiresKlutchActiveWorkspace;`) as (kind: string, policy?: any, declaration?: any) => boolean;

function policy(extraTerms: Record<string, unknown> = {}) {
  return {
    id: 101, policyNumber: "KIC-MD-000101", leaseId: "SYNTHETIC FILE", state: "MD",
    effectiveOn: "2026-12-08", expiresOn: "2027-12-08", status: "active",
    terms: { leaseId: "SYNTHETIC FILE", memberName: "SYNTHETIC MEMBER", memberNumber: "SYNTHETIC MEMBER ID", vehicle: "SYNTHETIC PRIMARY", vin: "SYNTHETIC PRIMARY VIN", coverages: [], totalPremium: 1820, ...extraTerms },
  };
}
const scheduledVehicle = { id: "synthetic-vehicle-1", vehicle: "SYNTHETIC SCHEDULED", vin: "SYNTHETIC SCHEDULED VIN", valueBasis: "acv" };
const enhancedTerms = [
  { declarationModel: "model-2026-12" },
  { declarationModel: "model-2026-12", vehicles: [] },
  { vehicles: [scheduledVehicle] },
  { vehicles: [scheduledVehicle, { ...scheduledVehicle, id: "synthetic-vehicle-2" }] },
];

function actions(kind: string, activePolicy = policy(), declarationPolicy = activePolicy) {
  const context = {
    activePolicy, declarationPolicy, documentType: kind, declarationTerm: { id: 201 },
    docForm: { claimNumber: "", cancellationDate: "2026-12-09" },
    approvedSignoff: { requireApprovedSignoff: vi.fn(async () => ({ name: "SYNTHETIC HANDLER", title: "SYNTHETIC TITLE" })) },
    documentMutation: { mutateAsync: vi.fn(async () => ({ deliveryStatus: "CREATED_NOT_SENT" })) },
    cancellationMutation: { mutateAsync: vi.fn(async () => ({ deliveryStatus: "CREATED_NOT_SENT" })) },
    policyDetailQuery: { data: { claims: [] } },
    buildPdf: vi.fn(async () => ({})), openPdf: vi.fn(), setPreviewUrl: vi.fn(), setPreviewFilename: vi.fn(),
    toast: { error: vi.fn(), success: vi.fn() },
    React: { createElement: (type: string, props: object, ...children: unknown[]) => ({ type, props, children }) },
    normalizeKlutchDocumentSignoff: (form: object) => form,
    canonicalizeSnapSheetClaim: (claim: string) => claim,
    cleanFilename: (filename: string) => filename,
    KLUTCH_DOCUMENT_LABELS: Object.fromEntries(kinds.map((entry) => [entry, entry])),
    utils: { klutchPolicies: { get: { invalidate: vi.fn(async () => {}) } } },
  };
  const realActions = evaluate(`${message}\n${helper}\n${functionSource("validateCompatibilityModel")}\n${functionSource("validatePreviewInputs")}\n${preview}\n${create}\n({ previewDocument, createDocument });`, context);
  return { ...context, ...realActions };
}

function expectBlocked(context: ReturnType<typeof actions>) {
  expect(context.approvedSignoff.requireApprovedSignoff).not.toHaveBeenCalled();
  expect(context.documentMutation.mutateAsync).not.toHaveBeenCalled();
  expect(context.cancellationMutation.mutateAsync).not.toHaveBeenCalled();
  expect(context.buildPdf).not.toHaveBeenCalled();
  expect(context.openPdf).not.toHaveBeenCalled();
  expect(context.setPreviewFilename).not.toHaveBeenCalled();
  expect(context.activePolicy.status).toBe("active");
  expect(context.toast.error).toHaveBeenCalledOnce();
  const [copy, options] = context.toast.error.mock.calls[0];
  expect(copy).toContain("/kb/klutch-policy-documents");
  expect(copy).toContain("only the primary vehicle");
  expect(options.description).toMatchObject({ type: "a", props: { href: "/kb/klutch-policy-documents" } });
}

describe("Klutch React compatibility declaration-model guard", () => {
  it.each(kinds)("recognizes explicit models and schedules for %s without inferring them from legacy fields", kind => {
    expect(requiresActive(kind)).toBe(false);
    expect(requiresActive(kind, policy())).toBe(false);
    expect(requiresActive(kind, policy({ vehicles: [] }))).toBe(false);
    expect(requiresActive(kind, policy({ vehicle: "SYNTHETIC LEGACY", vin: "SYNTHETIC LEGACY VIN", statedValue: 270300 }))).toBe(false);
    for (const terms of enhancedTerms) expect(requiresActive(kind, policy(terms))).toBe(true);
  });

  it("checks the selected declaration terms independently of a legacy active policy", () => {
    for (const terms of enhancedTerms) expect(requiresActive("declarations", policy(), policy(terms))).toBe(true);
    for (const kind of kinds.filter(entry => entry !== "declarations")) expect(requiresActive(kind, policy(), policy({ declarationModel: "model-2026-12" }))).toBe(false);
  });

  it("conservatively directs an enhanced active policy even when a historical legacy declaration term is selected", () => {
    expect(requiresActive("declarations", policy({ declarationModel: "model-2026-12" }), policy())).toBe(true);
    expect(requiresActive("declarations", policy(), policy())).toBe(false);
  });

  it.each(kinds)("stops actual %s preview and record/cancel actions before sign-off, mutations, or output", async kind => {
    for (const terms of enhancedTerms) {
      const previewContext = actions(kind, policy(terms));
      await previewContext.previewDocument();
      expectBlocked(previewContext);
      const createContext = actions(kind, policy(terms));
      await createContext.createDocument("download");
      expectBlocked(createContext);
    }
  });

  it("stops actual DEC actions for a model-tagged or scheduled selected term under a legacy active policy", async () => {
    for (const terms of enhancedTerms) {
      const previewContext = actions("declarations", policy(), policy(terms));
      await previewContext.previewDocument();
      expectBlocked(previewContext);
      const createContext = actions("declarations", policy(), policy(terms));
      await createContext.createDocument("download");
      expectBlocked(createContext);
    }
  });

  it("also stops actual DEC actions for an enhanced active policy and historical legacy selected term", async () => {
    for (const action of ["previewDocument", "createDocument"] as const) {
      const context = actions("declarations", policy({ declarationModel: "model-2026-12" }), policy());
      await context[action]("download");
      expectBlocked(context);
    }
  });

  it.each(kinds)("keeps actual legacy %s preview and created-not-sent paths unchanged", async kind => {
    const previewContext = actions(kind);
    await previewContext.previewDocument();
    expect(previewContext.approvedSignoff.requireApprovedSignoff).toHaveBeenCalledOnce();
    expect(previewContext.documentMutation.mutateAsync).not.toHaveBeenCalled();
    expect(previewContext.cancellationMutation.mutateAsync).not.toHaveBeenCalled();
    expect(previewContext.buildPdf).toHaveBeenCalledOnce();
    expect(previewContext.openPdf).toHaveBeenCalledOnce();
    expect(previewContext.toast.error).not.toHaveBeenCalled();

    const createContext = actions(kind);
    await createContext.createDocument("download");
    expect(createContext.approvedSignoff.requireApprovedSignoff).toHaveBeenCalledOnce();
    expect(createContext.documentMutation.mutateAsync).toHaveBeenCalledTimes(kind === "cancellation_notice" ? 0 : 1);
    expect(createContext.cancellationMutation.mutateAsync).toHaveBeenCalledTimes(kind === "cancellation_notice" ? 1 : 0);
    expect(createContext.buildPdf).toHaveBeenCalledOnce();
    expect(createContext.openPdf).toHaveBeenCalledOnce();
    expect(createContext.toast.error).not.toHaveBeenCalled();
    expect(createContext.activePolicy.status).toBe(kind === "cancellation_notice" ? "cancelled" : "active");
    if (kind === "declarations") expect(createContext.documentMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ termId: 201, documentType: "declarations" }));
  });

  it.each(kinds)("guards the actual %s PDF builder before allocation or primary-only rendering", async kind => {
    const jsPDF = vi.fn(() => { throw new Error("Reached synthetic PDF allocation"); });
    const buildPdf = evaluate(`${message}\n${helper}\n${builder}\nbuildPdf;`, { jsPDF });
    for (const terms of enhancedTerms) await expect(buildPdf(kind, policy(terms), { name: "SYNTHETIC HANDLER", title: "SYNTHETIC TITLE" })).rejects.toThrow("/kb/klutch-policy-documents");
    expect(jsPDF).not.toHaveBeenCalled();
    await expect(buildPdf(kind, policy(), { name: "SYNTHETIC HANDLER", title: "SYNTHETIC TITLE" })).rejects.toThrow("Reached synthetic PDF allocation");
    expect(jsPDF).toHaveBeenCalledOnce();
  });

  it("places guards before preview, sign-off, audit and cancellation mutation boundaries in the actual source", () => {
    const boundary = "if (!validateCompatibilityModel(documentType, activePolicy, declarationPolicy)) return;";
    for (const source of [preview, create]) {
      expect(source.indexOf(boundary)).toBeGreaterThanOrEqual(0);
      expect(source.indexOf(boundary)).toBeLessThan(source.indexOf("approvedSignoff.requireApprovedSignoff()"));
      expect(source.indexOf(boundary)).toBeLessThan(source.indexOf("await buildPdf("));
      expect(source.indexOf(boundary)).toBeLessThan(source.indexOf("openPdf("));
    }
    for (const mutation of ["cancellationMutation.mutateAsync(", "documentMutation.mutateAsync(", 'activePolicy.status = "cancelled"']) expect(create.indexOf(boundary)).toBeLessThan(create.indexOf(mutation));
    expect(builder.indexOf("requiresKlutchActiveWorkspace(kind, policy)")).toBeLessThan(builder.indexOf("new jsPDF("));
    expect(builder.indexOf("requiresKlutchActiveWorkspace(kind, policy)")).toBeLessThan(builder.indexOf("const terms = policy.terms;"));
  });

  it("shows an actionable model-selection link without auto-navigation or changes to new legacy drafts", () => {
    expect(workspace).toContain("const activeWorkspaceRequired = requiresKlutchActiveWorkspace(documentType, activePolicy, declarationPolicy);");
    expect(workspace).toMatch(/\{activeWorkspaceRequired && <div role="alert"[^\n]+href="\/kb\/klutch-policy-documents"/);
    expect(workspace).not.toMatch(/(?:window\.)?location\.(?:href|assign|replace)|\bnavigate\(/);
    for (const source of [functionSource("issuePolicy"), functionSource("previewDraftDeclarations"), variableSource("buildDraftPolicy")]) {
      expect(source).not.toContain("validateCompatibilityModel");
      expect(source).not.toContain("requiresKlutchActiveWorkspace");
      expect(source).not.toContain("declarationModel:");
      expect(source).not.toContain("vehicles:");
    }
    expect(workspace).toContain("declarationModel?: typeof KLUTCH_DECLARATION_MODEL;");
    expect(workspace).toContain("vehicles?: KlutchPolicyVehicle[];");
  });
});

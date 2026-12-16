// Read-only, build-time source-copy allowlist. Never discover files via glob/import traversal.
// JSX includes static rendered text and approved visible props only, not handler strings,
// prompts, PDF/document builders, CSS, runtime values or private records.
const page = (name) => `client/src/pages/${name}.tsx`;
const kb = (name) => page(`kb/${name}`);
const component = (name) => `client/src/components/${name}.tsx`;
const jsx = (file, scopes, helperCalls = {}) => ({ file, jsx: scopes, helperCalls });
const data = (file, declarations) => ({ file, data: declarations });
const legalHelp = data(kb("LiabilityLawReference"), [
  { name: "SNAPSHOT_NOTE" }, { name: "APPLICATION_NOTE" }, { name: "REFERENCE_NOTE" },
]);
const coverageHelp = [
  // Audited legal/coverage fields are indexed at runtime through referenceKnowledge only.
  // Do not copy ORIGINAL_STATE_DATA, baseline JSON, old denial notices or legacy state flags.
  data(kb("ReferenceHub"), [
    { name: "TOTAL_LOSS_NOTICE" }, { name: "MAIL_NOTICE" },
    { name: "MAIL_CARDS", fields: ["title", "items"] },
    { name: "TABS", fields: ["label", "description"] },
  ]),
];
export const REFERENCE_CONTENT_MANIFEST = [
  { href: "/pro-rata", mode: "static-local", sources: [jsx(page("ProRataCalc"), ["ProRataCalc", "ClaimantCard", "DraftField"], { field: [1, 3] })] },
  { href: "/doc-generator?tab=lou-calculator", mode: "static-local", sources: [
    jsx(page("DocGenerator"), ["LOUCalculatorTab"]),
    jsx(component("InsuranceDirectRepairUpload"), ["InsuranceDirectRepairUpload"]),
    jsx(component("InsuranceDirectDvReview"), ["InsuranceDirectDvReview"]),
  ] },
  { href: "/doc-generator?tab=estimate-header-swap", mode: "static-help-only", sources: [
    jsx(component("EstimateHeaderSwap"), ["EstimateHeaderSwap"]),
  ] },
  { href: "https://dvcalc-unkzbfqd.manus.space/agent-login", mode: "external-metadata-only", sources: [] },
  { href: "/doc-generator?tab=subro-demand", mode: "static-local", sources: [jsx(page("DocGenerator"), ["SubroDemandTab"])] },
  { href: "/doc-generator?tab=tl-settlement", mode: "static-local", sources: [jsx(page("DocGenerator"), ["TLSettlementTab"])] },
  { href: "/kb/markets", mode: "static-local-and-structured", sources: [
    jsx(kb("MarketsAndPolicy"), ["MarketsAndPolicy", "MarketCard"]),
    data(kb("MarketsAndPolicy"), [
      { name: "MARKET_DIRECTORY", fields: ["state", "city", "address", "towing", "towingPOC", "towingBackup", "claimsImpound", "onSite"] },
      { name: "TOW_PARTNERS", fields: ["market", "name", "contact", "phone", "notes"] },
      // Only directory identifiers; negligence comes from LIABILITY_JURISDICTIONS.
      { name: "COVERAGE_MARKETS", fields: ["abbr", "name", "city", "polPrefix"], arrayReceiver: true },
      { name: "TABS", fields: ["label", "description"] },
      { name: "TOS_SECTIONS", fields: ["title", "body"], source: "Existing member agreement copy — not verified legal authority" },
      { name: "GLOSSARY_TERMS", fields: ["term", "def"], excludeLabels: ["Contributory Negligence"], source: "Existing glossary copy — not verified legal or coverage authority" },
    ]),
  ] },
  { href: "/kb/reference-hub", mode: "static-local-and-structured", sources: coverageHelp },
  { href: "/kb/glossary", mode: "static-local", sources: [
    jsx(kb("Glossary"), ["GlossaryPage", "CopyDefinition"]),
    data(kb("Glossary"), [{ name: "GLOSSARY", fields: ["term", "cat", "def"], source: "Existing glossary definition — not verified legal or coverage authority" }]),
  ] },
  { href: "/kb/vehicle-anatomy", mode: "static-local", sources: [
    jsx(kb("VehicleAnatomy"), ["VehicleAnatomy"]),
    data(kb("VehicleAnatomy"), [
      { name: "PARTS", fields: ["label", "description", "docTips", "commonClaims"] },
      { name: "GENERAL_GUIDE", fields: ["title", "items"] },
    ]),
  ] },
  { href: "/kb/resources", mode: "static-local", sources: [
    jsx(kb("ResourcesLinks"), ["ResourcesLinks", "ResourceItem"]),
    data(kb("ResourcesLinks"), [{ name: "SECTIONS", children: "items", parentFields: ["title"], fields: ["label", "note"] }]),
  ] },
  { href: "/kb/liability-guide", mode: "structured-legal-and-neutral-help", sources: [legalHelp] },
  { href: "/kb/liability-guide?reference=traffic#liability-traffic-laws", mode: "structured-legal-and-neutral-help", sources: [legalHelp] },
  { href: "/kb/liability-guide?reference=negligence#liability-state-rules", mode: "structured-legal-and-neutral-help", sources: [legalHelp] },
  { href: "/kb/denied-escalation", mode: "static-local", sources: [
    jsx(kb("DeniedClaimEscalation"), ["DeniedClaimEscalation"]),
    jsx(kb("DeniedEscalationAdvicePanel"), ["DeniedEscalationAdvicePanel"]),
    data("client/src/pages/kb/deniedEscalationWorkflow.ts", [
      { name: "CHECKLIST_REQUIRED" }, { name: "CHECKLIST_OBTAIN" }, { name: "CHECKLIST_OPTIONAL" },
      { name: "DECISION_ROWS" }, { name: "SITUATIONS", fields: ["title", "steps"] },
      { name: "DOI_LINKS", fields: ["state", "code"] },
      { name: "ATTORNEYS", fields: ["market", "name", "role", "description", "phone", "email", "office", "bar"], source: "Existing attorney directory — verify contacts and obtain approval before engagement" },
    ]),
  ] },
  { href: "/kb/total-recon", mode: "static-local-and-structured", sources: [jsx(kb("MarketsAndPolicy"), ["TotalReconRepairGuide"])] },
  { href: "/medical-bill-review", mode: "static-help-only", sources: [
    jsx(page("DocGenerator"), ["MedicalReviewWorkspace"]),
    jsx(component("MedicalDemandReviewWorkflow"), ["MedicalDemandReviewWorkflow"]),
    jsx(component("PipBillReviewWorkflow"), ["PipBillReviewWorkflow"], { field: [1] }),
    jsx(component("PipBillLineEditor"), ["PipBillLineEditor"], { field: [1] }),
    jsx(component("PipMedicalAdvicePanel"), ["PipMedicalAdvicePanel"]),
    jsx(component("PipCorrespondenceEditor"), ["PipCorrespondenceEditor"], { field: [1] }),
  ] },
  { href: "/avowprint", mode: "static-help-only", sources: [
    jsx(page("AvowPrint"), ["AvowWorkspace", "AvowEditor"]),
    jsx(component("avowprint/AvowNativeWorkspace"), ["AvowNativeWorkspace"]),
    jsx(component("avowprint/AvowLibrary"), ["AvowLibrary"]),
  ] },
  { href: "/rental-handoff", mode: "static-help-only", sources: [jsx(page("RentalHandoff"), ["RentalHandoff", "RentalList", "NewRental", "ExistingRental", "RentalEditor", "HandoffHeading", "Stepper", "PacketHistory"])] },
  { href: "/claims-workspace", mode: "static-help-only", sources: [jsx(page("ClaimsWorkspace"), ["ClaimsWorkspace", "ClaimsWorkspaceBody", "TaskBucket", "RichEditor", "AccidentWorkspace"])] },
  { href: "/analytics", mode: "static-help-only", sources: [jsx(page("Analytics"), ["Analytics", "AnalyticsContent"])] },
];

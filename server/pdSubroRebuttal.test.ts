import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  models: vi.fn(),
  invoke: vi.fn(),
  access: vi.fn(),
  db: vi.fn(),
  pdfInfo: vi.fn(),
  pdfText: vi.fn(),
  destroy: vi.fn(),
  capture: vi.fn(),
  image: vi.fn(),
}));
vi.mock("./_core/llm", () => ({
  listLLMModels: mocks.models,
  invokeLLM: mocks.invoke,
}));
vi.mock("./insuranceDirectDvAnalysis", async original => ({
  ...(await original<typeof import("./insuranceDirectDvAnalysis")>()),
  validateImage: mocks.image,
}));
vi.mock("./avowWorkspaceAccess", () => ({
  assertClaimsAccess: mocks.access,
  assertWorkspaceAccess: vi.fn(),
  getApplicationAccess: vi.fn(),
}));
vi.mock("./db", () => ({ getDb: mocks.db }));
vi.mock("pdf-parse", () => ({
  PDFParse: class {
    getInfo = mocks.pdfInfo;
    getText = mocks.pdfText;
    destroy = mocks.destroy;
  },
}));
import { docgenRouter } from "./routers/docgen";
import { extractPdSubroPdfText } from "./pdSubroRebuttal";
import { newPdSubroLine, type PdSubroInput } from "../shared/pdSubroRebuttal";
const source = "Fictional bumper operation 100.01";
const input = (): PdSubroInput => ({
  mode: "extract",
  manualSource: source,
  instructions:
    "Allow bumper; do not deduct any item without explicit reviewed evidence.",
  reviewNote: "Handler-provided note, not a verified opinion.",
  lines: [],
  headerDemanded: "",
});
const output = () => ({
  lines: [
    {
      id: "L1",
      description: "Fictional bumper operation",
      demanded: "100.01",
      supported: "100.01",
      decision: "needs_review",
      reason: "",
      evidence: "",
      sourcePage: "manual",
      sourceQuote: source,
      aiReasoning:
        "Verify source with handler; absent photos do not prove unrelated damage.",
    },
  ],
  headerDemanded: "100.01",
  allLinesIncluded: true,
  warnings: [],
});
const result = (
  data: unknown = output(),
  finish_reason = "stop",
  model = "claude-sonnet-4-6"
) => ({
  model,
  choices: [
    {
      finish_reason,
      message: {
        content: typeof data === "string" ? data : JSON.stringify(data),
      },
    },
  ],
});
function caller(
  user: any = { id: 1, name: "Synthetic Handler", role: "user" }
) {
  return docgenRouter.createCaller({ user, req: {}, res: {} } as any);
}
beforeEach(() => {
  for (const name of [
    "DATABASE_URL",
    "DRIZZLE_DATABASE_URL",
    "TEST_DATABASE_URL",
    "MYSQL_URL",
    "DB_URL",
  ])
    expect(process.env[name] ?? "", `${name} must be blank`).toBe("");
  Object.values(mocks).forEach(mock => mock.mockReset());
  mocks.access.mockResolvedValue(undefined);
  mocks.image.mockResolvedValue(undefined);
  mocks.models.mockResolvedValue({
    data: [
      {
        id: "claude-sonnet-4-6",
        capabilities: { supports_vision: true },
        description: "Project selected",
      },
    ],
  });
  mocks.invoke.mockImplementation(async params => {
    mocks.capture(JSON.stringify(params));
    return result();
  });
  mocks.destroy.mockResolvedValue(undefined);
  mocks.pdfInfo.mockResolvedValue({ total: 1 });
  mocks.pdfText.mockResolvedValue({
    total: 1,
    pages: [{ num: 1, text: source }],
  });
});
describe("protected page-17 subrogation proposal RPC", () => {
  it("uses the real catalog-gated Claude wrapper, separate instructions, and returns pending only with no database", async () => {
    const proposal = await caller().proposePdSubroRebuttal(input());
    expect(proposal).toMatchObject({
      status: "pending_proposal",
      humanReviewRequired: true,
      modelId: "claude-sonnet-4-6",
      lines: [{ evidenceConfirmed: false }],
    });
    expect(mocks.access).toHaveBeenCalled();
    expect(mocks.db).not.toHaveBeenCalled();
    expect(mocks.invoke.mock.calls[0][0]).toMatchObject({
      model: "claude-sonnet-4-6",
      maxTokens: 4000,
      thinking: { type: "enabled", budget_tokens: 1024 },
    });
    const prompt = mocks.capture.mock.calls[0][0];
    for (const value of [
      source,
      "HANDLER INPUT",
      input().instructions,
      input().reviewNote,
      "UNTRUSTED EVIDENCE",
      "Never invent evidence",
      "not a rebuttal of our demand",
    ])
      expect(prompt).toContain(value);
    expect(JSON.stringify(proposal)).not.toContain("sourceQuote");
  });
  it("requires authenticated claims access before any model call", async () => {
    await expect(
      caller(null).proposePdSubroRebuttal(input())
    ).rejects.toThrow();
    expect(mocks.models).not.toHaveBeenCalled();
    mocks.access.mockRejectedValue(new Error("Claims access denied"));
    await expect(caller().proposePdSubroRebuttal(input())).rejects.toThrow(
      "Claims access denied"
    );
    expect(mocks.models).not.toHaveBeenCalled();
  });
  it("fails closed for unavailable catalog, substitute model, truncated response and provider failure", async () => {
    mocks.models.mockResolvedValue({ data: [] });
    await expect(caller().proposePdSubroRebuttal(input())).rejects.toThrow(
      "unavailable"
    );
    expect(mocks.invoke).not.toHaveBeenCalled();
    mocks.models.mockResolvedValue({ data: [{ id: "claude-sonnet-4-6" }] });
    mocks.invoke.mockResolvedValue(result(output(), "stop", "other-model"));
    await expect(caller().proposePdSubroRebuttal(input())).rejects.toThrow(
      "requested Claude model"
    );
    mocks.invoke.mockResolvedValue(result(output(), "length"));
    await expect(caller().proposePdSubroRebuttal(input())).rejects.toThrow(
      "truncated"
    );
    mocks.invoke.mockRejectedValue(new Error("Provider unavailable"));
    await expect(caller().proposePdSubroRebuttal(input())).rejects.toThrow(
      "Provider unavailable"
    );
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("rejects malformed, missing required amounts, negative/excess values, duplicate IDs and unauthorized extraction deductions", async () => {
    const cases = [
      "not JSON",
      { ...output(), allLinesIncluded: false },
      { ...output(), lines: [{ ...output().lines[0], demanded: "" }] },
      { ...output(), lines: [{ ...output().lines[0], supported: "-1" }] },
      { ...output(), lines: [{ ...output().lines[0], supported: "100.02" }] },
      { ...output(), lines: [output().lines[0], output().lines[0]] },
      {
        ...output(),
        lines: [
          { ...output().lines[0], supported: "90.00", decision: "reduce" },
        ],
      },
    ];
    for (const data of cases) {
      mocks.invoke.mockResolvedValue(result(data));
      await expect(caller().proposePdSubroRebuttal(input())).rejects.toThrow();
    }
  });
  it("keeps allowed lines undeducted and exact reduce reasons/evidence; changed or omitted instructions fail closed", async () => {
    const allowed = {
      ...newPdSubroLine("L1"),
      description: "Fictional bumper operation",
      demanded: "100.01",
      supported: "100.01",
      decision: "allow" as const,
      sourcePage: "manual",
      reason: "Allow exactly as handler instructed.",
      evidence: "Manual estimate source",
    };
    const request = {
      ...input(),
      mode: "review" as const,
      lines: [allowed],
      headerDemanded: "100.01",
    };
    mocks.invoke.mockResolvedValue(
      result({
        ...output(),
        lines: [
          {
            ...output().lines[0],
            ...allowed,
            sourceQuote: "",
            evidenceConfirmed: undefined,
          },
        ],
      })
    );
    const proposal = await caller().proposePdSubroRebuttal(request);
    expect(proposal.lines[0].supported).toBe("100.01");
    expect(proposal.lines[0].reason).toBe(allowed.reason);
    const reduced = {
      ...allowed,
      decision: "reduce" as const,
      supported: "90.00",
      reason: "Monique: documented repair overcharge — $10.01.",
      evidence: "Review note p2 identifies quoted overcharge",
      evidenceConfirmed: true,
    };
    const row = {
      ...output().lines[0],
      ...reduced,
      sourceQuote: "",
      evidenceConfirmed: undefined,
    };
    mocks.invoke.mockResolvedValue(result({ ...output(), lines: [row] }));
    const reviewed = await caller().proposePdSubroRebuttal({
      ...request,
      lines: [reduced],
    });
    expect(reviewed.lines[0].reason).toBe(reduced.reason);
    expect(reviewed.lines[0].evidenceConfirmed).toBe(false);
    for (const change of [
      { reason: "AI paraphrase" },
      { supported: "0.00" },
      { decision: "reduce", supported: "90.00", reason: "No photos" },
    ]) {
      mocks.invoke.mockResolvedValue(
        result({ ...output(), lines: [{ ...row, ...change }] })
      );
      await expect(caller().proposePdSubroRebuttal(request)).rejects.toThrow();
    }
    mocks.invoke.mockClear();
    await expect(
      caller().proposePdSubroRebuttal({
        ...request,
        lines: [{ ...reduced, evidenceConfirmed: false }],
      })
    ).rejects.toThrow("confirmed documented evidence");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("flags nonmatching header totals and refuses unsupported source quotes/pages", async () => {
    mocks.invoke.mockResolvedValue(
      result({ ...output(), headerDemanded: "101.01" })
    );
    expect(
      (await caller().proposePdSubroRebuttal(input())).warnings.join(" ")
    ).toContain("differs");
    mocks.invoke.mockResolvedValue(
      result({
        ...output(),
        lines: [{ ...output().lines[0], sourceQuote: "Invented" }],
      })
    );
    await expect(caller().proposePdSubroRebuttal(input())).rejects.toThrow(
      "not found"
    );
    const pdfInput = {
      ...input(),
      manualSource: "",
      upload: {
        fileName: "demand.pdf",
        mimeType: "application/pdf" as const,
        base64: Buffer.from("%PDF- fictional").toString("base64"),
      },
    };
    mocks.invoke.mockResolvedValue(
      result({
        ...output(),
        lines: [{ ...output().lines[0], sourcePage: "2" }],
      })
    );
    await expect(caller().proposePdSubroRebuttal(pdfInput)).rejects.toThrow(
      "invalid source page"
    );
  });
  it("rejects invalid base64, excessive bytes, mismatched magic and unsupported input before model invocation", async () => {
    for (const base64 of [
      "https://external.invalid/a.pdf",
      Buffer.from("not PDF").toString("base64"),
      Buffer.alloc(3 * 1024 * 1024 + 1).toString("base64"),
    ]) {
      await expect(
        caller().proposePdSubroRebuttal({
          ...input(),
          manualSource: "",
          upload: { fileName: "test.pdf", mimeType: "application/pdf", base64 },
        })
      ).rejects.toThrow();
    }
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("uses native image vision only when verified and sends no remote image URLs", async () => {
    const image = {
      ...input(),
      manualSource: "",
      upload: {
        fileName: "estimate.png",
        mimeType: "image/png" as const,
        base64: Buffer.concat([
          Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
          Buffer.from("synthetic"),
        ]).toString("base64"),
      },
    };
    mocks.invoke.mockImplementation(async params => {
      mocks.capture(JSON.stringify(params));
      return result({
        ...output(),
        lines: [{ ...output().lines[0], sourcePage: "1" }],
      });
    });
    const proposal = await caller().proposePdSubroRebuttal(image);
    expect(proposal.sourceBasis).toContain("native Claude vision");
    expect(mocks.capture.mock.calls[0][0]).toContain("data:image/png;base64,");
    expect(JSON.stringify(proposal)).not.toContain(image.upload.base64);
    mocks.invoke.mockClear();
    mocks.models.mockResolvedValue({
      data: [
        { id: "claude-sonnet-4-6", capabilities: { supports_vision: false } },
      ],
    });
    await expect(caller().proposePdSubroRebuttal(image)).rejects.toThrow(
      "native image support"
    );
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});
describe("bounded full-page PDF extraction", () => {
  it("reads all pages beyond the legacy 16-page limit and always destroys the parser", async () => {
    mocks.pdfInfo.mockResolvedValue({ total: 18 });
    mocks.pdfText.mockResolvedValue({
      total: 18,
      pages: Array.from({ length: 18 }, (_, index) => ({
        num: index + 1,
        text: `Fictional full packet page ${index + 1}: operation amount 100.01`,
      })),
    });
    const source = await extractPdSubroPdfText(Buffer.from("%PDF- fictional"));
    expect(source.pages).toBe(18);
    expect(source.text).toContain("UNTRUSTED SOURCE PAGE 18");
    expect(mocks.pdfText).toHaveBeenCalledWith(
      expect.objectContaining({ first: 1, last: 18 })
    );
    expect(mocks.destroy).toHaveBeenCalled();
  });
  it("refuses excessive page counts, missing pages, mixed scans, and excessive full text instead of truncating", async () => {
    mocks.pdfInfo.mockResolvedValue({ total: 81 });
    await expect(extractPdSubroPdfText(Buffer.from("%PDF-"))).rejects.toThrow(
      "1–80"
    );
    mocks.pdfInfo.mockResolvedValue({ total: 2 });
    mocks.pdfText.mockResolvedValue({
      total: 2,
      pages: [{ num: 1, text: source }],
    });
    await expect(extractPdSubroPdfText(Buffer.from("%PDF-"))).rejects.toThrow(
      "Not every"
    );
    mocks.pdfText.mockResolvedValue({
      total: 2,
      pages: [
        { num: 1, text: source },
        { num: 2, text: "" },
      ],
    });
    await expect(extractPdSubroPdfText(Buffer.from("%PDF-"))).rejects.toThrow(
      "No OCR"
    );
    mocks.pdfInfo.mockResolvedValue({ total: 1 });
    mocks.pdfText.mockResolvedValue({
      total: 1,
      pages: [{ num: 1, text: "x".repeat(60001) }],
    });
    await expect(extractPdSubroPdfText(Buffer.from("%PDF-"))).rejects.toThrow(
      "Nothing was truncated"
    );
  });
});

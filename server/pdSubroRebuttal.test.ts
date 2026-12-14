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
    "TIDB_DATABASE_URL",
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

describe("protected handler coverage-note classification RPC", () => {
  const excludedQuote =
    "Fictional bumper operation is not covered — pre-existing damage.";
  const allowedQuote = "Fictional door repair is covered in full.";
  const thirdSource = "Fictional calibration operation 30.00";
  const doorSource = "Fictional door repair 200.29";
  const coverageInput = (): PdSubroInput => ({
    ...input(),
    mode: "coverage",
    manualSource: `${source}\n${doorSource}\n${thirdSource}\nTotal 330.30`,
    reviewNote: `${excludedQuote}\n${allowedQuote}\nCalibration applicability is unresolved; confirm with handler.`,
    instructions: "Draft a letter, not a payment authorization.",
  });
  const coverageOutput = () => ({
    ...output(),
    headerDemanded: "330.30",
    lines: [
      {
        ...output().lines[0],
        decision: "exclude",
        supported: "0.00",
        reason: excludedQuote,
        evidence: "MODEL INVENTED PROOF must be discarded",
      },
      {
        ...output().lines[0],
        id: "L2",
        description: "Fictional door repair",
        demanded: "200.29",
        supported: "200.29",
        decision: "allow",
        reason: allowedQuote,
        evidence: "MODEL INVENTED PROOF",
        sourceQuote: doorSource,
      },
      {
        ...output().lines[0],
        id: "L3",
        description: "Fictional calibration operation",
        demanded: "30.00",
        supported: "30.00",
        decision: "needs_review",
        reason: "Unsupported reasoning is not evidence",
        evidence: "No photos is not proof",
        sourceQuote: thirdSource,
      },
    ],
  });
  const existingLines = () =>
    coverageOutput().lines.map(({ sourceQuote: _quote, ...row }) => ({
      ...row,
      decision: "needs_review" as const,
      reason: "",
      evidence: "",
      evidenceConfirmed: false,
    }));
  it("extracts all source charges and classifies allowed/excluded/unresolved without dropping demand or inventing proof", async () => {
    mocks.invoke.mockImplementation(async params => {
      mocks.capture(JSON.stringify(params));
      return result(coverageOutput());
    });
    const proposal = await caller().proposePdSubroRebuttal(coverageInput());
    expect(proposal).toMatchObject({
      status: "pending_proposal",
      modelId: "claude-sonnet-4-6",
      humanReviewRequired: true,
      headerDemanded: "330.30",
    });
    expect(proposal.lines).toHaveLength(3);
    expect(proposal.lines[0]).toMatchObject({
      id: "L1",
      demanded: "100.01",
      supported: "0.00",
      decision: "exclude",
      reason: excludedQuote,
      evidence: `Handler coverage note: ${excludedQuote}`,
      evidenceConfirmed: false,
      decisionSource: "coverage_note",
    });
    expect(proposal.lines[1]).toMatchObject({
      supported: "200.29",
      decision: "allow",
      reason: allowedQuote,
      evidence: `Handler coverage note: ${allowedQuote}`,
      decisionSource: "coverage_note",
      evidenceConfirmed: false,
    });
    expect(proposal.lines[2]).toMatchObject({
      demanded: "30.00",
      supported: "30.00",
      decision: "needs_review",
      reason: "",
      evidence: "",
      evidenceConfirmed: false,
    });
    expect(JSON.stringify(proposal)).not.toContain("sourceQuote");
    expect(JSON.stringify(proposal)).not.toContain("MODEL INVENTED PROOF");
    expect(proposal.warnings.join(" ")).not.toContain("differs");
    expect(mocks.capture.mock.calls[0][0]).toContain(
      "reviewNote is the authoritative handler coverage note"
    );
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("requires a nonempty existing coverage reviewNote before even catalog/provider and rejects extra input note fields", async () => {
    for (const request of [
      { ...coverageInput(), reviewNote: " \n " },
      { ...coverageInput(), coverageNote: excludedQuote },
    ])
      await expect(
        caller().proposePdSubroRebuttal(request as PdSubroInput)
      ).rejects.toThrow();
    expect(mocks.models).not.toHaveBeenCalled();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it.each(["allow", "exclude"])(
    "rejects %s quotes from source/instructions, paraphrases, empty quotes, and model provenance",
    async decision => {
      for (const reason of [
        "",
        " ",
        "Bumper damage predates the loss",
        source,
        coverageInput().instructions,
      ]) {
        const data = coverageOutput();
        data.lines[0] = {
          ...data.lines[0],
          decision,
          supported: decision === "exclude" ? "0.00" : "100.01",
          reason,
        };
        mocks.invoke.mockResolvedValue(result(data));
        await expect(
          caller().proposePdSubroRebuttal(coverageInput())
        ).rejects.toThrow("verbatim quote");
      }
      mocks.invoke.mockResolvedValue(
        result({
          ...coverageOutput(),
          lines: coverageOutput().lines.map(row => ({
            ...row,
            decisionSource: "manual",
          })),
        })
      );
      await expect(
        caller().proposePdSubroRebuttal(coverageInput())
      ).rejects.toThrow("invalid required line data");
    }
  );
  it.each([
    { decision: "exclude", supported: "0.01", expected: "exactly zero" },
    { decision: "allow", supported: "90.00", expected: "full demanded" },
    { decision: "needs_review", supported: "90.00", expected: "full demanded" },
    { decision: "reduce", supported: "90.00", expected: "partial reduction" },
    { decision: "reduce", supported: "0.00", expected: "partial reduction" },
  ])(
    "rejects new coverage $decision with supported $supported",
    async change => {
      const { expected, ...fields } = change;
      mocks.invoke.mockResolvedValue(
        result({
          ...coverageOutput(),
          lines: [
            { ...coverageOutput().lines[0], ...fields },
            ...coverageOutput().lines.slice(1),
          ],
        })
      );
      await expect(
        caller().proposePdSubroRebuttal(coverageInput())
      ).rejects.toThrow(expected);
    }
  );
  it("keeps ambiguous and unmatched rows unresolved, fully supported and without false evidence", async () => {
    const request = {
      ...coverageInput(),
      reviewNote:
        "Bumper may not be covered; verify. No direction for other repairs.",
    };
    const data = {
      ...coverageOutput(),
      lines: coverageOutput().lines.map(row => ({
        ...row,
        decision: "needs_review",
        supported: row.demanded,
        reason: "Possible uncovered damage",
        evidence: "Absent photos",
      })),
    };
    mocks.invoke.mockResolvedValue(result(data));
    const proposal = await caller().proposePdSubroRebuttal(request);
    expect(
      proposal.lines.every(
        row =>
          row.decision === "needs_review" &&
          row.supported === row.demanded &&
          row.reason === "" &&
          row.evidence === "" &&
          row.evidenceConfirmed === false
      )
    ).toBe(true);
  });
  it("existing-line coverage keeps exact IDs, descriptions, demanded strings, source references and excluded charges; input header wins", async () => {
    const request = {
      ...coverageInput(),
      lines: existingLines(),
      headerDemanded: "330.30",
    };
    mocks.invoke.mockResolvedValue(
      result({ ...coverageOutput(), headerDemanded: "230.29" })
    );
    const proposal = await caller().proposePdSubroRebuttal(request);
    expect(proposal.headerDemanded).toBe("330.30");
    expect(
      proposal.lines.map(row => ({
        id: row.id,
        description: row.description,
        demanded: row.demanded,
        sourcePage: row.sourcePage,
      }))
    ).toEqual(
      request.lines.map(row => ({
        id: row.id,
        description: row.description,
        demanded: row.demanded,
        sourcePage: row.sourcePage,
      }))
    );
    expect(proposal.lines[0].demanded).toBe("100.01");
    mocks.invoke.mockResolvedValue(
      result({
        ...coverageOutput(),
        lines: [...coverageOutput().lines].reverse(),
      })
    );
    expect(
      (await caller().proposePdSubroRebuttal(request)).lines.map(row => row.id)
    ).toEqual(["L1", "L2", "L3"]);
    for (const lines of [
      coverageOutput().lines.slice(1),
      [
        ...coverageOutput().lines,
        { ...coverageOutput().lines[0], id: "ADDED" },
      ],
      [
        { ...coverageOutput().lines[0], id: "CHANGED" },
        ...coverageOutput().lines.slice(1),
      ],
    ]) {
      mocks.invoke.mockResolvedValue(result({ ...coverageOutput(), lines }));
      await expect(caller().proposePdSubroRebuttal(request)).rejects.toThrow(
        "omitted or added"
      );
    }
    for (const fields of [
      { description: "AI replacement" },
      { demanded: "100.1" },
      { sourcePage: "1" },
    ]) {
      mocks.invoke.mockResolvedValue(
        result({
          ...coverageOutput(),
          lines: [
            { ...coverageOutput().lines[0], ...fields },
            ...coverageOutput().lines.slice(1),
          ],
        })
      );
      await expect(caller().proposePdSubroRebuttal(request)).rejects.toThrow(
        "changed explicit source facts"
      );
    }
    mocks.invoke.mockResolvedValue(result(coverageOutput()));
    const mismatch = await caller().proposePdSubroRebuttal({
      ...request,
      headerDemanded: "230.29",
    });
    expect(mismatch.warnings.join(" ")).toContain("differs");
  });
  it.each([undefined, "manual" as const])(
    "preserves binding manual allow, reduce and exclude verbatim with provenance %s despite AI rewrites",
    async decisionSource => {
      const rows = existingLines().map((row, index) => ({
        ...row,
        ...(decisionSource ? { decisionSource } : {}),
        decision: (["allow", "reduce", "exclude"] as const)[index],
        supported: ["100.01", "180.29", "0.00"][index],
        reason: `Exact manual decision ${index} — retain punctuation.`,
        evidence: `Confirmed manual document ${index}`,
        evidenceConfirmed: true,
        aiReasoning: `Existing handler reasoning ${index}`,
      }));
      mocks.invoke.mockResolvedValue(
        result({
          ...coverageOutput(),
          lines: coverageOutput().lines.map(row => ({
            ...row,
            decision: "needs_review",
            supported: row.demanded,
            reason: "AI rewritten reason",
            evidence: "AI changed proof",
            aiReasoning: "AI changed reasoning",
          })),
        })
      );
      const proposal = await caller().proposePdSubroRebuttal({
        ...coverageInput(),
        lines: rows,
        headerDemanded: "330.30",
      });
      expect(proposal.lines).toEqual(
        rows.map(row => ({ ...row, evidenceConfirmed: false }))
      );
      expect(proposal.lines[0].supported).toBe("100.01");
    }
  );
  it("reclassifies old note-derived exclusions and allowances using the current note, including back to needs_review", async () => {
    const rows = coverageOutput().lines.map(
      ({ sourceQuote: _quote, ...row }) => ({
        ...row,
        decision: row.decision as "exclude" | "allow" | "needs_review",
        decisionSource: "coverage_note" as const,
        evidenceConfirmed: false,
      })
    );
    const newAllow = "Fictional bumper operation is now covered in full.";
    const newExclude = "Fictional door repair is not covered.";
    const request = {
      ...coverageInput(),
      reviewNote: `${newAllow}\n${newExclude}`,
      lines: rows,
      headerDemanded: "330.30",
    };
    mocks.invoke.mockResolvedValue(
      result({
        ...coverageOutput(),
        lines: [
          {
            ...coverageOutput().lines[0],
            decision: "allow",
            supported: "100.01",
            reason: newAllow,
          },
          {
            ...coverageOutput().lines[1],
            decision: "exclude",
            supported: "0.00",
            reason: newExclude,
          },
          coverageOutput().lines[2],
        ],
      })
    );
    const proposal = await caller().proposePdSubroRebuttal(request);
    expect(proposal.lines[0]).toMatchObject({
      decision: "allow",
      supported: "100.01",
      reason: newAllow,
      evidence: `Handler coverage note: ${newAllow}`,
    });
    expect(proposal.lines[1]).toMatchObject({
      decision: "exclude",
      demanded: "200.29",
      supported: "0.00",
      reason: newExclude,
    });
    mocks.invoke.mockResolvedValue(result(coverageOutput()));
    await expect(caller().proposePdSubroRebuttal(request)).rejects.toThrow(
      "verbatim quote"
    );
    mocks.invoke.mockResolvedValue(
      result({
        ...coverageOutput(),
        lines: coverageOutput().lines.map(row => ({
          ...row,
          decision: "needs_review",
          supported: row.demanded,
          reason: "",
          evidence: "",
        })),
      })
    );
    const ambiguous = await caller().proposePdSubroRebuttal({
      ...request,
      reviewNote: "All coverage needs further verification.",
    });
    expect(
      ambiguous.lines.every(
        row => row.decision === "needs_review" && row.supported === row.demanded
      )
    ).toBe(true);
  });
  it("classifies manual needs_review rows but blocks unconfirmed manual reductions/exclusions and invalid manual allows before provider", async () => {
    const rows = existingLines().map(row => ({
      ...row,
      decisionSource: "manual" as const,
    }));
    mocks.invoke.mockResolvedValue(result(coverageOutput()));
    const proposal = await caller().proposePdSubroRebuttal({
      ...coverageInput(),
      lines: rows,
      headerDemanded: "330.30",
    });
    expect(proposal.lines[0].decisionSource).toBe("coverage_note");
    mocks.invoke.mockClear();
    for (const fields of [
      {
        decision: "reduce" as const,
        supported: "90.00",
        reason: "Manual reduction",
        evidence: "Manual evidence",
      },
      {
        decision: "exclude" as const,
        supported: "0.00",
        reason: "Manual exclusion",
        evidence: "Manual evidence",
      },
      { decision: "allow" as const, supported: "90.00" },
    ])
      await expect(
        caller().proposePdSubroRebuttal({
          ...coverageInput(),
          lines: [{ ...rows[0], ...fields }],
        })
      ).rejects.toThrow();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("coverage extraction uses the unchanged real PDF page, verbatim source quote and explicit-cent checks", async () => {
    const request: PdSubroInput = {
      ...coverageInput(),
      manualSource: "",
      upload: {
        fileName: "fictional.pdf",
        mimeType: "application/pdf",
        base64: Buffer.from("%PDF- fictional").toString("base64"),
      },
    };
    mocks.pdfInfo.mockResolvedValue({ total: 2 });
    mocks.pdfText.mockResolvedValue({
      total: 2,
      pages: [
        { num: 1, text: `${source}\n${doorSource}` },
        { num: 2, text: `${thirdSource}\nTotal 330.30` },
      ],
    });
    const data = {
      ...coverageOutput(),
      lines: coverageOutput().lines.map((row, index) => ({
        ...row,
        sourcePage: index === 2 ? "2" : "1",
      })),
    };
    mocks.invoke.mockResolvedValue(result(data));
    expect((await caller().proposePdSubroRebuttal(request)).lines).toHaveLength(
      3
    );
    for (const [fields, expected] of [
      [{ sourcePage: "3" }, "invalid source page"],
      [{ sourcePage: "2" }, "not found"],
      [{ sourceQuote: "Invented repair 100.01" }, "not found"],
      [{ demanded: "100.02" }, "not explicitly shown as cents"],
    ] as const) {
      mocks.invoke.mockResolvedValue(
        result({
          ...data,
          lines: [{ ...data.lines[0], ...fields }, ...data.lines.slice(1)],
        })
      );
      await expect(caller().proposePdSubroRebuttal(request)).rejects.toThrow(
        expected
      );
    }
    mocks.invoke.mockResolvedValue(
      result({
        ...coverageOutput(),
        lines: [
          {
            ...coverageOutput().lines[0],
            sourceQuote: "Fictional bumper operation 100",
          },
          ...coverageOutput().lines.slice(1),
        ],
      })
    );
    await expect(
      caller().proposePdSubroRebuttal({
        ...coverageInput(),
        manualSource:
          "Fictional bumper operation 100\n" + doorSource + "\n" + thirdSource,
      })
    ).rejects.toThrow("not explicitly shown as cents");
  });
  it("original review accepts a confirmed exclude, preserves optional provenance and still rejects raw AI changes", async () => {
    const row = {
      ...existingLines()[0],
      decision: "exclude" as const,
      decisionSource: "manual" as const,
      supported: "0.00",
      reason: excludedQuote,
      evidence: "Confirmed handler source",
      evidenceConfirmed: true,
    };
    const {
      evidenceConfirmed: _confirmed,
      decisionSource: _provenance,
      ...aiRow
    } = row;
    const request = {
      ...input(),
      mode: "review" as const,
      lines: [row],
      headerDemanded: "100.01",
    };
    mocks.invoke.mockResolvedValue(
      result({ ...output(), lines: [{ ...aiRow, sourceQuote: "" }] })
    );
    expect(
      (await caller().proposePdSubroRebuttal(request)).lines[0]
    ).toMatchObject({ ...row, evidenceConfirmed: false });
    mocks.invoke.mockResolvedValue(
      result({
        ...output(),
        lines: [{ ...aiRow, supported: "0.01", sourceQuote: "" }],
      })
    );
    await expect(caller().proposePdSubroRebuttal(request)).rejects.toThrow(
      "changed a handler"
    );
    mocks.invoke.mockClear();
    await expect(
      caller().proposePdSubroRebuttal({
        ...request,
        lines: [{ ...row, supported: "0.01" }],
      })
    ).rejects.toThrow("zero for exclusion");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("coverage retains authentication, claims access, catalog/exact-Claude and fail-not-truncate safeguards without DB/fallback", async () => {
    await expect(
      caller(null).proposePdSubroRebuttal(coverageInput())
    ).rejects.toThrow();
    expect(mocks.models).not.toHaveBeenCalled();
    mocks.access.mockRejectedValueOnce(new Error("Claims access denied"));
    await expect(
      caller().proposePdSubroRebuttal(coverageInput())
    ).rejects.toThrow("Claims access denied");
    expect(mocks.models).not.toHaveBeenCalled();
    mocks.models.mockResolvedValue({ data: [] });
    await expect(
      caller().proposePdSubroRebuttal(coverageInput())
    ).rejects.toThrow("unavailable");
    expect(mocks.invoke).not.toHaveBeenCalled();
    mocks.models.mockResolvedValue({ data: [{ id: "claude-sonnet-4-6" }] });
    for (const [data, finish, model] of [
      [coverageOutput(), "stop", "substitute-model"],
      [coverageOutput(), "length", "claude-sonnet-4-6"],
      [
        { ...coverageOutput(), allLinesIncluded: false },
        "stop",
        "claude-sonnet-4-6",
      ],
      [
        {
          ...coverageOutput(),
          lines: [coverageOutput().lines[0], coverageOutput().lines[0]],
        },
        "stop",
        "claude-sonnet-4-6",
      ],
    ] as const) {
      mocks.invoke.mockResolvedValue(result(data, finish, model));
      await expect(
        caller().proposePdSubroRebuttal(coverageInput())
      ).rejects.toThrow();
    }
    mocks.invoke.mockRejectedValue(new Error("Provider unavailable"));
    await expect(
      caller().proposePdSubroRebuttal(coverageInput())
    ).rejects.toThrow("Provider unavailable");
    expect(
      mocks.invoke.mock.calls.every(
        ([params]) =>
          params.model === "claude-sonnet-4-6" && params.maxTokens === 4000
      )
    ).toBe(true);
    expect(mocks.db).not.toHaveBeenCalled();
  });
});

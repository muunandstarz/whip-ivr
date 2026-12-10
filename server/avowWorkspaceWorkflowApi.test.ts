import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ create: vi.fn(), use: vi.fn() }));
vi.mock("./avowWorkspaceService", () => ({ avowWorkspaceService: { create: h.create } }));
vi.mock("./avowWorkspaceWorkflows", () => ({ avowWorkspaceWorkflowService: { getForUse: h.use } }));
vi.mock("./avowprintApi", () => ({ assertAvowSameOrigin: () => undefined }));
vi.mock("./avowWorkspaceAccess", async original => ({ ...await original<typeof import("./avowWorkspaceAccess")>(), assertWorkspaceAccess: async (actor: any) => { if (actor?.avowGoogleVerified !== true) throw new Error("Verified Google company identity required"); return { workspace: true, workspaceAdmin: false, claimsDesk: false, companyOwner: false }; } }));
import { publicProcedure, router } from "./_core/trpc";
import { avowWorkspaceRouter } from "./routers/avowWorkspace";
import { workflowRemoveInput } from "../shared/avowWorkspaceWorkflows";
const ID = "10000000-0000-4000-8000-000000000ABC", FOLDER = "20000000-0000-4000-8000-000000000DEF";
const ctx = { user: null, workspaceUser: { id: 7, role: "user", avowGoogleVerified: true }, req: { headers: {} }, res: {} } as any;
const app = router({ avowWorkspace: avowWorkspaceRouter, untouched: publicProcedure.query(() => true) });
const source = () => ({ title: "Checked workflow", composition: { body: "Exact optional cover." }, workflow: { id: ID.toLowerCase(), revision: 3, name: "Agreement", steps: [{ id: "agreement", label: "Agreement", required: true, assetIds: [] }] }, recipients: [{ id: "customer", name: "", email: "", role: "signer", order: 1, authentication: "email" }], routing: "parallel" });
beforeEach(() => {
  vi.resetAllMocks(); h.use.mockImplementation(async (_context, input) => { workflowRemoveInput.parse(input); return source(); });
  h.create.mockResolvedValue({ id: "created-company-document" });
});
describe("strict company workflow use", () => {
  it.each([undefined, FOLDER])("copies only checked id/revision and passes folder %s separately into native creation", async folderId => {
    await expect(app.createCaller(ctx).avowWorkspace.useWorkflow({ id: ID, revision: 3, ...(folderId ? { folderId } : {}) })).resolves.toEqual({ id: "created-company-document" });
    expect(h.use.mock.calls[0][1]).toEqual({ id: ID.toLowerCase(), revision: 3 });
    expect(h.create.mock.calls[0][1]).toEqual({ ...source(), folderId: folderId?.toLowerCase() });
    expect(h.create).toHaveBeenCalledTimes(1);
  });
  it("does not create a file when the exact reviewed workflow revision changed", async () => {
    h.use.mockRejectedValue(new Error("Workflow changed. Review again."));
    await expect(app.createCaller(ctx).avowWorkspace.useWorkflow({ id: ID, revision: 3, folderId: FOLDER })).rejects.toThrow("Workflow changed");
    expect(h.create).not.toHaveBeenCalled();
  });
  it.each(["recipients", "workflow", "composition", "kind", "title"])("rejects injected %s in workflow use", async field => {
    await expect(app.createCaller(ctx).avowWorkspace.useWorkflow({ id: ID, revision: 3, [field]: field === "kind" ? "total_loss" : {} } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(h.use).not.toHaveBeenCalled(); expect(h.create).not.toHaveBeenCalled();
  });
  it("keeps ordinary company create strict and does not accept workflow contact injection", async () => {
    await expect(app.createCaller(ctx).avowWorkspace.create({ title: "Unsafe injection", workflow: source().workflow, recipients: source().recipients } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(h.create).not.toHaveBeenCalled();
  });
});

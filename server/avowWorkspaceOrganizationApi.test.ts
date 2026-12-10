import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ create: vi.fn(), use: vi.fn() }));
vi.mock("./avowWorkspaceService", () => ({ avowWorkspaceService: { create: h.create } }));
vi.mock("./avowWorkspaceTemplates", () => ({ avowWorkspaceTemplateService: { getForUse: h.use } }));
vi.mock("./avowprintApi", () => ({ assertAvowSameOrigin: () => undefined }));
vi.mock("./avowWorkspaceAccess", async original => ({ ...await original<typeof import("./avowWorkspaceAccess")>(), assertWorkspaceAccess: async (actor: any) => { if (actor?.avowGoogleVerified !== true) throw new Error("Verified Google company identity required"); return { workspace: true, workspaceAdmin: false, claimsDesk: false, companyOwner: false }; } }));
import { publicProcedure, router } from "./_core/trpc";
import { avowWorkspaceRouter } from "./routers/avowWorkspace";
import { templateRemoveInput } from "../shared/avowWorkspaceTemplates";
const ID = "10000000-0000-4000-8000-000000000ABC";
const FOLDER = "20000000-0000-4000-8000-000000000DEF";
const ctx = { user: null, workspaceUser: { id: 7, role: "user", avowGoogleVerified: true }, req: { headers: {} }, res: {} } as any;
// Nested namespace uses the same company identity middleware as the real router.
const app = router({ avowWorkspace: avowWorkspaceRouter, untouched: publicProcedure.query(() => true) });
beforeEach(() => {
  vi.resetAllMocks();
  h.use.mockImplementation(async (_context, input) => { templateRemoveInput.parse(input); return { title: "Copied title", composition: { body: "Exact copied text.\n\nSecond paragraph." } }; });
  h.create.mockResolvedValue({ id: "created-company-document" });
});
describe("strict company template-use composition", () => {
  it.each([undefined, FOLDER])("copies only checked identity/revision and separately passes folder %s into native creation", async folderId => {
    const input = { id: ID, revision: 3, ...(folderId ? { folderId } : {}) };
    await expect(app.createCaller(ctx).avowWorkspace.useTemplate(input)).resolves.toEqual({ id: "created-company-document" });
    expect(h.use.mock.calls[0][1]).toEqual({ id: ID.toLowerCase(), revision: 3 });
    expect(h.create.mock.calls[0][1]).toEqual({ title: "Copied title", composition: { body: "Exact copied text.\n\nSecond paragraph." }, folderId: folderId?.toLowerCase() });
    expect(h.create).toHaveBeenCalledTimes(1);
  });
  it("does not create a document when the reviewed template revision fails", async () => {
    h.use.mockRejectedValue(new Error("Template changed. Review again."));
    await expect(app.createCaller(ctx).avowWorkspace.useTemplate({ id: ID, revision: 3, folderId: FOLDER })).rejects.toThrow("Template changed");
    expect(h.create).not.toHaveBeenCalled();
  });
});

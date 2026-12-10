import { describe, expect, it } from "vitest";
import { avowSourceKey } from "../shared/avowprintSourceKey";
import { emptyAttachments, type AvowDraft, workspaceDraftSchema } from "../shared/avowprint";
describe("native document source freshness", () => {
  const draft = (): AvowDraft => ({ tl: null, attachments: { ...emptyAttachments(), document: ["first", "second"] }, recipients: [], fields: [], routing: "sequential" });
  it("includes ordered sources, title and claim with one canonical helper", () => {
    const d = draft(); const key = avowSourceKey(d, "Title");
    expect(avowSourceKey(d, "Title", null)).toBe(key);
    expect(avowSourceKey({ ...d, attachments: { ...d.attachments, document: ["second", "first"] } }, "Title")).not.toBe(key);
    expect(avowSourceKey(d, "New title")).not.toBe(key);
    expect(avowSourceKey(d, "Title", "CLAIM")).not.toBe(key);
  });
  it("includes optional cover and exact workflow assignments without schema defaults", () => {
    const d = draft(); const before = JSON.stringify(d); const key = avowSourceKey(d, "Title");
    expect(avowSourceKey({ ...d, composition: { body: "Cover text" } }, "Title")).not.toBe(key);
    const workflow = { id: "10000000-0000-4000-8000-000000000001", revision: 1, name: "Recipe", steps: [{ id: "step", label: "Agreement", required: true, assetIds: ["first"] }] };
    const withWorkflow = { ...d, workflow };
    expect(avowSourceKey(withWorkflow, "Title")).not.toBe(key);
    expect(avowSourceKey({ ...d, workflow: { ...workflow, steps: [{ ...workflow.steps[0], assetIds: ["second"] }] } }, "Title")).not.toBe(avowSourceKey(withWorkflow, "Title"));
    expect(JSON.stringify(d)).toBe(before); expect(workspaceDraftSchema.parse(d)).toEqual(d);
    expect(Object.hasOwn(workspaceDraftSchema.parse(d), "workflow")).toBe(false);
    expect(Object.hasOwn(workspaceDraftSchema.parse(d), "composition")).toBe(false);
    expect(() => avowSourceKey(null, "")).not.toThrow();
  });
});

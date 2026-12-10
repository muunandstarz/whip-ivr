import { describe, expect, it } from "vitest";
import { reserveAvowCompletionPages } from "./avowprintSeal";

const recipient = (index: number) => ({ id: `role-${index}`, name: `Signer ${index}`, email: `signer${index}@example.test`, role: "signer", authentication: "email" });
describe("read-only completion certificate reservation", () => {
  it("reserves native continuation pages without mutating caller contacts or fields", async () => {
    const input = { avowId: "AP-isolated-layout-only", title: "Certificate layout", recipients: [recipient(1)], fields: [] };
    const before = structuredClone(input);
    expect(await reserveAvowCompletionPages(input)).toBeGreaterThan(1);
    expect(input).toEqual(before);
  });
  it("increases reservation for the maximum recipient count", async () => {
    const input = { avowId: "AP-isolated-layout-only", title: "Certificate layout", recipients: [recipient(1)], fields: [] };
    const single = await reserveAvowCompletionPages(input);
    const maximum = await reserveAvowCompletionPages({ ...input, recipients: Array.from({ length: 30 }, (_, index) => recipient(index)) });
    expect(maximum).toBeGreaterThan(single);
    expect(maximum).toBeLessThan(150); // the short-source fast path still leaves at least 150 certificate pages
  });
});

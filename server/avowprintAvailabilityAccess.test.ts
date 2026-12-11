import { describe, expect, it } from "vitest";
import { classifyProcedureApplicationAccess } from "./_core/trpc";

describe("private invitation availability application gate", () => {
  it("allows exactly the guarded public POST status check without Claims login", () => {
    expect(classifyProcedureApplicationAccess("avowprintSigning.check")).toBe("public");
    expect(classifyProcedureApplicationAccess("avowprintSigning.open")).toBe("public");
  });
  it("does not make team status or future procedures public", () => {
    expect(classifyProcedureApplicationAccess("avowprintSigning.teamRequest")).toBe("avow");
    expect(classifyProcedureApplicationAccess("avowprintSigning.futureCheck")).toBe("avow");
    expect(classifyProcedureApplicationAccess("avowprintSigning.requests")).toBe("avow");
    expect(classifyProcedureApplicationAccess("avowprint.list")).toBe("avow");
  });
});

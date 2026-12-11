import { describe, expect, it } from "vitest";
import {
  MAX_MEMBER_INVITES,
  MAX_MEMBER_INVITE_INPUT,
  parseMemberInvites,
  removeAcceptedMemberInvites,
  reviewMemberInvites,
} from "./avowMemberInvites";

const review = (raw: string) =>
  reviewMemberInvites(parseMemberInvites(raw), [], new Set());

describe("company member invitation paste parser", () => {
  it("normalizes bare addresses and optional display names across all separators", () => {
    expect(
      review(
        ' A@DRIVEWHIP.COM, Sam Lee <sam@drivewhip.page>;\n"Doe, Jane" <jane@drivewhip.com>\r\nb@drivewhip.com'
      ).eligible
    ).toEqual([
      { name: "Team member", email: "a@drivewhip.com" },
      { name: "Sam Lee", email: "sam@drivewhip.page" },
      { name: "Doe, Jane", email: "jane@drivewhip.com" },
      { name: "Team member", email: "b@drivewhip.com" },
    ]);
  });
  it("deduplicates case-insensitively, keeping the first greeting", () => {
    const result = review(
      "First <a@drivewhip.com>; A@DRIVEWHIP.COM; Last <a@drivewhip.com>"
    );
    expect(result.eligible).toEqual([
      { name: "First", email: "a@drivewhip.com" },
    ]);
    expect(result.excluded).toHaveLength(2);
    expect(
      result.excluded.every(entry => entry.reason.includes("Duplicate"))
    ).toBe(true);
  });
  it.each([
    "a@example.com",
    "a@sub.drivewhip.com",
    "a@drivewhip.com.evil",
    "not an email",
    "a@drivewhip.page@drivewhip.com",
    "<a@drivewhip.com>",
    "Broken <a@drivewhip.com",
    `${"N".repeat(129)} <a@drivewhip.com>`,
  ])("rejects invalid entry %s without losing valid peers", invalid => {
    const result = review(`${invalid};okay@drivewhip.com`);
    expect(result.eligible.map(row => row.email)).toEqual([
      "okay@drivewhip.com",
    ]);
    expect(result.excluded).toHaveLength(1);
    expect(result.excluded[0].raw).toBe(invalid);
  });
  it("ignores empty separators without inventing recipients", () => {
    expect(review(" ; ,\n\r\n ")).toEqual({ eligible: [], excluded: [] });
  });
  it("allows 500 entries and blocks the entire oversized paste, even duplicates", () => {
    expect(
      parseMemberInvites(
        Array.from(
          { length: MAX_MEMBER_INVITES },
          (_, i) => `m${i}@drivewhip.com`
        ).join("\n")
      ).entries
    ).toHaveLength(500);
    const tooMany = parseMemberInvites(
      Array(501).fill("a@drivewhip.com").join(";")
    );
    expect(tooMany.entries).toEqual([]);
    expect(tooMany.fatalError).toContain("at most 500");
  });
  it("bounds raw size without truncation or silent partial acceptance", () => {
    expect(
      parseMemberInvites(" ".repeat(MAX_MEMBER_INVITE_INPUT)).fatalError
    ).toBeUndefined();
    const tooLarge = parseMemberInvites(
      " ".repeat(MAX_MEMBER_INVITE_INPUT + 1)
    );
    expect(tooLarge.entries).toEqual([]);
    expect(tooLarge.fatalError).toContain("256,000 characters");
  });
  it("excludes live invitations, in-memory attempts and active/admin members", () => {
    const parsed = parseMemberInvites(
      "pending@drivewhip.com;uncertain@drivewhip.com;attempted@drivewhip.com;active@drivewhip.com;admin@drivewhip.com;failed@drivewhip.com;inactive@drivewhip.com"
    );
    const result = reviewMemberInvites(
      parsed,
      [
        { email: "PENDING@DRIVEWHIP.COM", status: "pending" },
        { email: "uncertain@drivewhip.com", status: "uncertain" },
        { email: "failed@drivewhip.com", status: "failed" },
      ],
      new Set(["attempted@drivewhip.com"]),
      [
        { email: "active@drivewhip.com", role: "member", active: true },
        { email: "admin@drivewhip.com", role: "admin", active: false },
        { email: "inactive@drivewhip.com", role: "member", active: false },
      ]
    );
    expect(result.eligible.map(row => row.email)).toEqual([
      "failed@drivewhip.com",
      "inactive@drivewhip.com",
    ]);
    expect(result.excluded).toHaveLength(5);
  });
  it("removes only accepted addresses and their duplicate spellings, retaining all other drafts", () => {
    const parsed = parseMemberInvites(
      "A@DRIVEWHIP.COM, A Person <a@drivewhip.com>;Failed <failed@drivewhip.com>\nuncertain@drivewhip.page;not-an-email"
    );
    expect(
      removeAcceptedMemberInvites(parsed, new Set(["a@drivewhip.com"]))
    ).toBe(
      "Failed <failed@drivewhip.com>\nuncertain@drivewhip.page\nnot-an-email"
    );
    expect(
      removeAcceptedMemberInvites(
        parseMemberInvites("a@drivewhip.com"),
        new Set(["a@drivewhip.com"])
      )
    ).toBe("");
  });
});

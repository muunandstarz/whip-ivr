import { describe, expect, it } from "vitest";
import { resolveApplicationAccess, canReadAvowResource, canWriteAvowResource } from "./avowWorkspaceAccess";
import { invitationCanBeAccepted, invitationHash, mayManageWorkspaceMember } from "./avowWorkspaceService";
import { renderWorkspaceInvitation } from "./avowWorkspaceEmail";
import { workspaceInviteInput, workspaceMemberInput, workspaceProfileInput, workspaceTokenInput } from "../shared/avowWorkspace";
const ownerId = "company-owner";
const member = resolveApplicationAccess({ id: 2, openId: "member", role: "user" }, { claimsAccess: false, role: "member", active: true }, ownerId);
const admin = resolveApplicationAccess({ id: 3, openId: "admin", role: "user" }, { claimsAccess: false, role: "admin", active: true }, ownerId);
const owner = resolveApplicationAccess({ id: 1, openId: ownerId }, undefined, ownerId);
describe("independent workspace access", () => {
  it("denies unknown SSO identities even with a global admin role", () => {
    expect(resolveApplicationAccess({ id: 7, role: "admin" }, undefined, ownerId)).toEqual({ claimsDesk: false, workspace: false, workspaceAdmin: false, companyOwner: false });
  });
  it("preserves legacy Claims admission without joining the new workspace", () => {
    expect(resolveApplicationAccess({ id: 4 }, { claimsAccess: true, role: "none", active: true }, ownerId)).toEqual({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false });
  });
  it("does not grant Claims access to workspace members or administrators", () => { expect(member.claimsDesk).toBe(false); expect(admin.claimsDesk).toBe(false); expect(admin.workspaceAdmin).toBe(true); });
  it("retains owner administration while rejecting cron/invalid identities", () => {
    expect(owner.companyOwner).toBe(true); expect(owner.workspaceAdmin).toBe(true);
    expect(resolveApplicationAccess({ id: 1, openId: ownerId, isCron: true }, undefined, ownerId).workspace).toBe(false);
    expect(resolveApplicationAccess({ id: 0, openId: ownerId }, undefined, ownerId).workspace).toBe(false);
  });
  it("revocation removes workspace access without demoting existing Claims access", () => {
    const access = resolveApplicationAccess({ id: 2 }, { claimsAccess: true, role: "admin", active: false }, ownerId);
    expect(access.workspace).toBe(false); expect(access.workspaceAdmin).toBe(false); expect(access.claimsDesk).toBe(true);
  });
  it("shares company reads, never legacy Claims reads", () => { expect(canReadAvowResource(member, true)).toBe(true); expect(canReadAvowResource(member, false)).toBe(false); });
  it("does not let administrators mutate another sender's company file", () => {
    expect(canWriteAvowResource(admin, true, { id: 3, role: "admin" }, 2)).toBe(false);
    expect(canWriteAvowResource(member, true, { id: 2 }, 2)).toBe(true);
    expect(canWriteAvowResource(owner, false, { id: 1, role: "admin" }, 2)).toBe(true);
  });
});
describe("workspace administration", () => {
  it("only the company owner can appoint or manage administrators", () => {
    expect(mayManageWorkspaceMember(admin, 3, { userId: 2, role: "member" }, ownerId, "admin")).toBe(false);
    expect(mayManageWorkspaceMember(owner, 1, { userId: 2, role: "member" }, ownerId, "admin")).toBe(true);
    expect(mayManageWorkspaceMember(admin, 3, { userId: 5, role: "admin" }, ownerId, "member")).toBe(false);
    expect(mayManageWorkspaceMember(admin, 3, { userId: 2, role: "member" }, ownerId, "member")).toBe(true);
  });
  it("protects the owner and prevents administrator self-escalation", () => {
    expect(mayManageWorkspaceMember(owner, 1, { userId: 1, role: "admin", openId: ownerId }, ownerId, "member")).toBe(false);
    expect(mayManageWorkspaceMember(admin, 3, { userId: 3, role: "admin" }, ownerId, "admin")).toBe(false);
  });
});
describe("staff invitation capability", () => {
  const row = { status: "pending", expiresAt: 2000, email: "member@drivewhip.com" };
  it("requires both a live mailbox token and the matching signed-in email", () => {
    expect(invitationCanBeAccepted(row, "MEMBER@drivewhip.com", 1000)).toBe(true);
    expect(invitationCanBeAccepted(row, "other@drivewhip.com", 1000)).toBe(false);
    expect(invitationCanBeAccepted(row, null, 1000)).toBe(false);
  });
  it.each(["accepted", "revoked", "failed"])("rejects %s invitations", status => { expect(invitationCanBeAccepted({ ...row, status }, row.email, 1000)).toBe(false); });
  it("rejects expired invitations at the exact expiry boundary", () => { expect(invitationCanBeAccepted(row, row.email, 2000)).toBe(false); });
  it("stores a one-way hash, not a signing token or plaintext URL", () => { const t = "a".repeat(43); expect(invitationHash(t)).toMatch(/^[a-f0-9]{64}$/); expect(invitationHash(t)).not.toContain(t); });
  it("rejects injected privileges and malformed tokens", () => {
    expect(workspaceInviteInput.safeParse({ email: row.email, name: "A", role: "admin" }).success).toBe(false);
    expect(workspaceInviteInput.safeParse({ email: row.email, name: "A", claimsAccess: true }).success).toBe(false);
    expect(workspaceTokenInput.safeParse({ token: "../" }).success).toBe(false);
    expect(workspaceTokenInput.safeParse({ token: "a".repeat(43) }).success).toBe(true);
    expect(workspaceMemberInput.safeParse({ userId: 2, role: "owner", active: true, revision: 1 }).success).toBe(false);
    expect(workspaceProfileInput.safeParse({ name: "Name", title: "", email: "forged@test.com" }).success).toBe(false);
  });
});
describe("invitation email", () => {
  const input = { name: '<script>alert("x")</script>', email: "member@drivewhip.com", inviterName: "Jasmine Lane Acosta", token: "a".repeat(43), expiresAt: Date.UTC(2026, 11, 16, 21) };
  it("uses the real logos and discloses company-wide file visibility", () => {
    const mail = renderWorkspaceInvitation(input);
    expect(mail.html).toContain("avowprint-official-wordmark_49d55a0f.png"); expect(mail.html).toContain("whip-official-email_e2c32253.png");
    expect(mail.html).toContain("Every authorized member can view all workspace files"); expect(mail.html).toContain("records acceptance only");
    expect(mail.html).toContain("The sender controls editing and sending."); expect(mail.text).toContain("The sender controls editing and sending.");
    expect(mail.html).toContain("Keep your personal invitation link private."); expect(mail.text).toContain("records your response only");
    expect(mail.html).not.toMatch(/Claims|whipclaimsivr\.com/); expect(mail.text).not.toMatch(/Claims|whipclaimsivr\.com/);
    expect(mail.html).toContain('src="https://avowprint.drivewhip.com/manus-storage/public/avowprint-official-wordmark_49d55a0f.png"');
    expect(mail.html).toContain('src="https://avowprint.drivewhip.com/manus-storage/public/whip-official-email_e2c32253.png"');
    expect(mail.html).not.toContain("<script>"); expect(mail.html).toContain("&lt;script&gt;");
    expect(mail.text).toContain("Eastern time"); expect(mail.subject).toBe("You're invited to AvowPrint by Whip");
    expect(mail.text).toContain("December 16, 2026 at 4:00 PM Eastern time"); expect(mail.text).toContain(`Sign in using ${input.email}`);
    expect(mail.html).toContain("drivewhip.com and drivewhip.page Google accounts can enter automatically without an invitation");
  });
  it("keeps the private URL behind a labeled action and makes preview inert", () => {
    const mail = renderWorkspaceInvitation(input); expect(mail.html).toContain(`href="https://avowprint.drivewhip.com/avowprint/join?token=${input.token}"`); expect(mail.html).toContain(">Join AvowPrint</a>");
    expect(mail.text).toContain(`Join AvowPrint: https://avowprint.drivewhip.com/avowprint/join?token=${input.token}`);
    expect(mail.text.split(input.token)).toHaveLength(2);
    const preview = renderWorkspaceInvitation({ ...input, preview: true }); expect(preview.html).toContain('href="#invitation-preview"'); expect(preview.html).not.toContain(input.token);
    expect(preview.text).toContain("Join AvowPrint: #invitation-preview"); expect(preview.text).not.toContain(input.token);
    expect(preview.html).not.toContain("https://avowprint.drivewhip.com/avowprint/join");
  });
});

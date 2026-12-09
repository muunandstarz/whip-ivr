import { z } from "zod";
export const workspaceInviteInput = z.object({ email: z.string().trim().email().max(320).transform(s => s.toLowerCase()).refine(s => ["drivewhip.com", "drivewhip.page"].includes(s.split("@").pop() ?? ""), "Use a drivewhip.com or drivewhip.page company email."), name: z.string().trim().min(1).max(128) }).strict();
export const workspaceProfileInput = z.object({ name: z.string().trim().min(1).max(128), title: z.string().trim().max(128) }).strict();
export const workspaceMemberInput = z.object({ userId: z.number().int().positive(), role: z.enum(["member", "admin"]), active: z.boolean(), revision: z.number().int().positive() }).strict();
export const workspaceTokenInput = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();

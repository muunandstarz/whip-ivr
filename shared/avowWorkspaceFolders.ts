import { z } from "zod";

/** Shared company organization only: folders never change file visibility. */
export type WorkspaceFolder = {
  id: string;
  name: string;
  ownerUserId: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
  documentCount: number;
  canManage: boolean;
};

const folderName = z.string().trim().min(1).max(80);
const folderId = z.string().uuid().transform(id => id.toLowerCase());
const revision = z.number().int().min(1);
export const folderCreateInput = z.object({ name: folderName }).strict();
export const folderRenameInput = z.object({ id: folderId, name: folderName, revision }).strict();
export const folderRemoveInput = z.object({ id: folderId, revision }).strict();
export const folderMoveInput = z.object({
  documentId: folderId,
  folderId: folderId.nullable(),
  expectedFolderId: folderId.nullable(),
}).strict();

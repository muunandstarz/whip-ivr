import { z } from "zod";
import { AVOW_COMPOSITION_BODY_MAX, AVOW_COMPOSITION_FORMAT } from "./avowCompositionFormat";

/** Optional native draft source; unfinished/blank text is valid on draft save. */
export const compositionSchema = z.object({ body: z.string().max(AVOW_COMPOSITION_BODY_MAX), format: z.literal(AVOW_COMPOSITION_FORMAT).optional() }).strict();

/** Shared company wording only; using a template copies it, never links a draft. */
export type WorkspaceTemplate = {
  id: string;
  name: string;
  title: string;
  body: string;
  ownerUserId: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
  canManage: boolean;
};

const templateId = z.string().uuid().transform(id => id.toLowerCase());
const revision = z.number().int().min(1);
const content = {
  name: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(256),
  // Preserve all body wording, including indentation and paragraph breaks.
  body: z.string().min(1).max(30_000).refine(body => body.trim().length > 0, "Enter template body text."),
};
export const templateCreateInput = z.object(content).strict();
export const templateUpdateInput = z.object({ id: templateId, revision, ...content }).strict();
export const templateRemoveInput = z.object({ id: templateId, revision }).strict();
export const templateUseInput = z.object({ id: templateId, revision, folderId: templateId.optional() }).strict();

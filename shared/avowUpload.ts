import { z } from "zod";
import { attachmentSlots } from "./avowprint";

// Browser hints are not admission: the server verifies the actual Word package
// after native resource authorization and retains the original bytes unchanged.
export const AVOW_DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document" as const;
export const AVOW_WORD_MAX_BYTES = 20 * 1024 * 1024;

export const AVOW_UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024;
// Leave ample room below the production gateway's approximately 32 MiB ceiling.
export const AVOW_UPLOAD_MULTIPART_BYTES = 24 * 1024 * 1024;
export const AVOW_UPLOAD_TTL_MS = 30 * 60 * 1000;
export const AVOW_UPLOAD_GLOBAL_BYTES = 512 * 1024 * 1024;
export const AVOW_UPLOAD_ACTOR_BYTES = 100 * 1024 * 1024;
export const avowUploadHash = z.string().regex(/^[a-f0-9]{64}$/);
export const avowUploadManifestSchema = z.object({
  revision: z.number().int().min(1).max(2_147_483_646),
  slot: z.enum(attachmentSlots),
  append: z.boolean().optional(),
  files: z.array(z.object({
    filename: z.string().min(1).max(240),
    size: z.number().int().min(1).max(50 * 1024 * 1024),
    sha256: avowUploadHash,
  }).strict()).min(1).max(20),
}).strict().refine(input => input.append === undefined || input.slot === "document", "Appending is available for document sources only.")
  .refine(input => input.files.reduce((n, file) => n + file.size, 0) <= AVOW_UPLOAD_ACTOR_BYTES, "Upload exceeds 100 MB.");
export type AvowUploadManifest = z.infer<typeof avowUploadManifestSchema>;
export type AvowUploadProgress = { phase: "preparing" | "uploading" | "processing"; uploadedBytes: number; totalBytes: number };
export function avowUploadChunks(manifest: Pick<AvowUploadManifest, "files">) {
  return manifest.files.flatMap((file, fileIndex) => Array.from({ length: Math.ceil(file.size / AVOW_UPLOAD_CHUNK_BYTES) }, (_, part) => ({
    fileIndex, offset: part * AVOW_UPLOAD_CHUNK_BYTES, size: Math.min(AVOW_UPLOAD_CHUNK_BYTES, file.size - part * AVOW_UPLOAD_CHUNK_BYTES),
  })));
}

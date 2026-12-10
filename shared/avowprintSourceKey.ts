import type { AvowDraft } from "./avowprint";
/** Ephemeral UI key only; never changes persisted drafts or immutable manifest hashing. */
export function avowSourceKey(draft: AvowDraft | undefined | null, title: string, claimNumber?: string | null): string {
  return JSON.stringify([draft?.tl, draft?.attachments, draft?.composition, draft?.workflow, title, claimNumber ?? ""]);
}

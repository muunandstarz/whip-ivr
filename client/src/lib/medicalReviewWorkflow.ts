/** UI-only workflow guards. No storage, model calls, or determination rules. */
export const MEDICAL_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;
export const PIP_UPLOAD_MAX_FILES = 6;

export function createMedicalRequestGate() {
  let generation = 0;
  let busy = false;
  return {
    begin(): number | null {
      if (busy) return null;
      busy = true;
      return ++generation;
    },
    current(token: number) {
      return token === generation;
    },
    finish(token: number) {
      if (token === generation) busy = false;
    },
    invalidate() {
      generation++;
      busy = false;
    },
  };
}

export function medicalUploadProblem(
  file: Pick<File, "name" | "size" | "type">,
  accept: string
): string | null {
  if (file.size === 0)
    return `${file.name} is empty. Choose a readable source document.`;
  if (file.size > MEDICAL_UPLOAD_MAX_BYTES)
    return `${file.name} exceeds the existing 50 MB per-file limit.`;
  const lower = file.name.toLowerCase();
  const supported = accept.split(",").some(value => {
    const item = value.trim();
    return item.startsWith(".")
      ? lower.endsWith(item)
      : item.endsWith("/*")
        ? file.type.startsWith(item.slice(0, -1))
        : file.type === item;
  });
  return supported
    ? null
    : `${file.name} is not a supported file type for this upload.`;
}

export function mergePipUploadQueue(current: File[], incoming: File[]) {
  const files = [...current];
  const notices: string[] = [];
  for (const file of incoming) {
    const problem = medicalUploadProblem(file, ".pdf,.png,.jpg,.jpeg");
    if (problem) {
      notices.push(problem);
      continue;
    }
    if (
      files.some(
        existing =>
          existing.name === file.name &&
          existing.size === file.size &&
          existing.lastModified === file.lastModified
      )
    ) {
      notices.push(`${file.name} is already queued.`);
      continue;
    }
    if (files.length >= PIP_UPLOAD_MAX_FILES) {
      notices.push(
        `${file.name} was not added: the extraction route accepts six files per packet.`
      );
      continue;
    }
    files.push(file);
  }
  return { files, added: files.length - current.length, notices };
}

export function medicalLiabilityProblem(value: string): string | null {
  if (!value.trim()) return null; // Preserve the existing optional API input.
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 100
    ? null
    : "Liability must be a number from 0 to 100 before running the review.";
}

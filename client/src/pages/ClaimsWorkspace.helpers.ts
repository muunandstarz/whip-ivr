import { useEffect, useRef, useState } from "react";
import { endOfWeek, startOfDay } from "date-fns";

export type NoteDraft = {
  id: number | null;
  title: string;
  content: string;
  tags: string[];
};
export const emptyNote = (): NoteDraft => ({
  id: null,
  title: "Untitled note",
  content: "",
  tags: [],
});

/** Sanitize only the displayed/editable copy; opening a legacy note never rewrites it. */
export function sanitizeNoteHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const allowed = new Set([
    "P",
    "DIV",
    "BR",
    "B",
    "STRONG",
    "I",
    "EM",
    "U",
    "S",
    "UL",
    "OL",
    "LI",
    "SPAN",
    "BLOCKQUOTE",
    "H1",
    "H2",
    "H3",
  ]);
  const blocked = new Set([
    "SCRIPT",
    "STYLE",
    "IFRAME",
    "OBJECT",
    "EMBED",
    "SVG",
    "MATH",
    "TEMPLATE",
    "LINK",
    "META",
  ]);
  const clean = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (blocked.has(child.tagName)) {
        child.remove();
        continue;
      }
      clean(child);
      if (!allowed.has(child.tagName)) {
        child.replaceWith(...Array.from(child.childNodes));
        continue;
      }
      const styles = child.getAttribute("style") ?? "";
      // Parse style in the active document; allow only formatting properties, never URLs or layout.
      const probe = document.createElement("span");
      probe.setAttribute("style", styles);
      const safeStyle = [
        "color",
        "background-color",
        "font-weight",
        "font-style",
        "text-decoration",
      ]
        .map(key => [key, probe.style.getPropertyValue(key)] as const)
        .filter(
          ([, value]) => value && !/url|expression|var\(|[<>]/i.test(value)
        )
        .map(([key, value]) => `${key}: ${value}`)
        .join("; ");
      for (const attr of Array.from(child.attributes))
        child.removeAttribute(attr.name);
      if (safeStyle) child.setAttribute("style", safeStyle);
    }
  };
  clean(doc.body);
  return doc.body.innerHTML;
}

export function notePlainText(html: string): string {
  const doc = new DOMParser().parseFromString(
    sanitizeNoteHtml(html),
    "text/html"
  );
  return doc.body.textContent ?? "";
}

export function taskBuckets<T extends { dueAt: Date | string | null }>(
  tasks: T[],
  now = new Date()
) {
  const buckets = {
    overdue: [] as T[],
    today: [] as T[],
    week: [] as T[],
    upcoming: [] as T[],
  };
  const today = startOfDay(now).getTime();
  const tomorrow = new Date(now);
  tomorrow.setHours(24, 0, 0, 0);
  const weekEnd = endOfWeek(now).getTime();
  for (const task of tasks) {
    const due = task.dueAt ? new Date(task.dueAt).getTime() : NaN;
    if (!Number.isFinite(due)) buckets.upcoming.push(task);
    else if (due < today) buckets.overdue.push(task);
    else if (due < tomorrow.getTime()) buckets.today.push(task);
    else if (due <= weekEnd) buckets.week.push(task);
    else buckets.upcoming.push(task);
  }
  for (const items of Object.values(buckets))
    items.sort(
      (a, b) =>
        (a.dueAt ? new Date(a.dueAt).getTime() : Infinity) -
        (b.dueAt ? new Date(b.dueAt).getTime() : Infinity)
    );
  return buckets;
}

export function tomorrowMorning(now = new Date()) {
  const date = new Date(now);
  date.setDate(date.getDate() + 1);
  date.setHours(9, 0, 0, 0);
  return date;
}

/** Serialize writes, track exact revisions, and flush before changing the selection. */
export function useWorkspaceNote(
  save: (draft: NoteDraft) => Promise<{ id: number; created: boolean }>,
  onSaved: () => void
) {
  const [draft, setDraft] = useState<NoteDraft>(emptyNote);
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState<
    "idle" | "dirty" | "saving" | "saved" | "error"
  >("idle");
  const [error, setError] = useState("");
  const current = useRef({ draft, revision: 0, saved: 0, generation: 0 });
  const callbacks = useRef({ save, onSaved });
  callbacks.current = { save, onSaved };
  const pending = useRef<Promise<boolean> | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      current.current.generation++;
    };
  }, []);
  const edit = (
    patch: Partial<NoteDraft> | ((draft: NoteDraft) => Partial<NoteDraft>)
  ) => {
    const state = current.current;
    state.draft = {
      ...state.draft,
      ...(typeof patch === "function" ? patch(state.draft) : patch),
    };
    state.revision++;
    setDraft(state.draft);
    setRevision(state.revision);
    setStatus("dirty");
    setError("");
  };
  const flush = (): Promise<boolean> => {
    if (pending.current) return pending.current;
    if (current.current.saved === current.current.revision)
      return Promise.resolve(true);
    const generation = current.current.generation;
    const work = async () => {
      while (
        mounted.current &&
        generation === current.current.generation &&
        current.current.saved !== current.current.revision
      ) {
        const snapshot = { ...current.current.draft };
        const savedRevision = current.current.revision;
        setStatus("saving");
        try {
          const result = await callbacks.current.save(snapshot);
          if (!mounted.current || generation !== current.current.generation)
            return false;
          current.current.draft = { ...current.current.draft, id: result.id };
          current.current.saved = savedRevision;
          setDraft(current.current.draft);
          callbacks.current.onSaved();
        } catch (cause) {
          if (mounted.current && generation === current.current.generation) {
            setStatus("error");
            setError(
              cause instanceof Error
                ? cause.message
                : "Note could not be saved. Your edits are still here."
            );
          }
          return false;
        }
      }
      if (!mounted.current || generation !== current.current.generation)
        return false;
      setStatus("saved");
      return true;
    };
    pending.current = work().finally(() => {
      pending.current = null;
    });
    return pending.current;
  };
  useEffect(() => {
    if (!draft.id || status !== "dirty") return;
    const timer = window.setTimeout(() => {
      void flush();
    }, 850);
    return () => window.clearTimeout(timer);
  }, [draft.id, revision, status]);
  const selection = useRef(0);
  const open = async (next: NoteDraft) => {
    if (next.id === current.current.draft.id) return true;
    const token = ++selection.current;
    if (!(await flush()) || !mounted.current || token !== selection.current)
      return false;
    current.current = {
      draft: next,
      revision: 0,
      saved: 0,
      generation: current.current.generation + 1,
    };
    setDraft(next);
    setRevision(0);
    setStatus(next.id ? "saved" : "idle");
    setError("");
    return true;
  };
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (
        current.current.saved !== current.current.revision ||
        pending.current
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const reset = () => {
    current.current = {
      draft: emptyNote(),
      revision: 0,
      saved: 0,
      generation: current.current.generation + 1,
    };
    selection.current++;
    setDraft(current.current.draft);
    setRevision(0);
    setStatus("idle");
    setError("");
  };
  return { draft, edit, flush, open, reset, status, error };
}

export async function copyWorkspaceText(text: string) {
  if (!navigator.clipboard?.writeText)
    throw new Error(
      "Clipboard access is unavailable. Select and copy the text manually."
    );
  await navigator.clipboard.writeText(text);
}

export function pointerPosition(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, "left" | "top" | "width" | "height">
) {
  return {
    x: Math.max(
      0,
      Math.min(100, ((clientX - rect.left) / (rect.width || 1)) * 100)
    ),
    y: Math.max(
      0,
      Math.min(100, ((clientY - rect.top) / (rect.height || 1)) * 100)
    ),
  };
}

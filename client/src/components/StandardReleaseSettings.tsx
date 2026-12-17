import React, { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Settings2 } from "lucide-react";
import {
  releaseStateRulesSchema,
  type ReleaseStateRule,
} from "@shared/standardRelease";
import { Button } from "@/components/ui/button";

export type StandardReleaseSettingsProps = {
  rules: readonly ReleaseStateRule[];
  canEdit: boolean;
  onSave: (rules: ReleaseStateRule[]) => Promise<void>;
};

type Editor = {
  draft: ReleaseStateRule[];
  baselineVersion: string;
  sourceVersion: string;
};
type Notice =
  | { kind: "idle" }
  | { kind: "error" | "invalid" }
  | { kind: "saved"; propVersion: string; draftVersion: string };

const copyRules = (rules: readonly ReleaseStateRule[]) =>
  rules.map(rule => ({ ...rule }));

// Refetches with new array/object identities are not changes. Ignore row ordering,
// too: state identity, not its position in a response, identifies a rule.
function versionOf(rules: readonly ReleaseStateRule[]) {
  return JSON.stringify(
    rules
      .map(
        ({
          state,
          name,
          designation,
          georgiaParagraph,
          witness,
          attorney,
        }) => ({
          state,
          name,
          designation,
          georgiaParagraph,
          witness,
          attorney,
        })
      )
      .sort((a, b) => a.state.localeCompare(b.state))
  );
}

export function StandardReleaseSettings({
  rules,
  canEdit,
  onSave,
}: StandardReleaseSettingsProps) {
  const id = useId();
  const propVersion = versionOf(rules);
  const [expanded, setExpanded] = useState(false);
  const [editor, setEditor] = useState<Editor>(() => ({
    draft: copyRules(rules),
    baselineVersion: propVersion,
    sourceVersion: propVersion,
  }));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>({ kind: "idle" });
  const observedVersion = useRef(propVersion);
  const latest = useRef({ propVersion, canEdit });
  latest.current = { propVersion, canEdit };
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  const draftVersion = versionOf(editor.draft);
  const dirty = draftVersion !== editor.baselineVersion;
  const conflict = dirty && propVersion !== editor.sourceVersion;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current += 1;
    };
  }, []);

  useEffect(() => {
    if (observedVersion.current !== propVersion) {
      observedVersion.current = propVersion;
      setNotice({ kind: "idle" });
    }
    setEditor(previous => {
      // Background updates may refresh a clean editor, never a dirty one.
      if (
        previous.sourceVersion === propVersion ||
        versionOf(previous.draft) !== previous.baselineVersion
      )
        return previous;
      return {
        draft: copyRules(rules),
        baselineVersion: propVersion,
        sourceVersion: propVersion,
      };
    });
  }, [
    propVersion,
    rules,
    draftVersion,
    editor.baselineVersion,
    editor.sourceVersion,
  ]);

  function edit(
    state: ReleaseStateRule["state"],
    changes: Partial<
      Pick<
        ReleaseStateRule,
        "designation" | "georgiaParagraph" | "witness" | "attorney"
      >
    >
  ) {
    if (!canEdit || inFlight.current) return;
    setNotice({ kind: "idle" });
    setEditor(previous => ({
      ...previous,
      draft: previous.draft.map(row =>
        row.state === state ? { ...row, ...changes } : row
      ),
    }));
  }

  async function save() {
    // The ref closes the same-event-loop gap before React disables the button.
    if (!canEdit || inFlight.current || !dirty || conflict) return;
    const parsed = releaseStateRulesSchema.safeParse(editor.draft);
    if (!parsed.success) {
      setNotice({ kind: "invalid" });
      return;
    }
    const submitted = copyRules(parsed.data);
    const submittedVersion = versionOf(submitted);
    const sourceVersion = propVersion;
    const requestGeneration = generation.current;
    inFlight.current = true;
    setSaving(true);
    setNotice({ kind: "idle" });
    const isCurrent = () =>
      mounted.current && generation.current === requestGeneration;
    try {
      // The parent owns persistence and canonical query synchronization. This
      // component neither queries nor cancels an already-started server write.
      await onSave(copyRules(submitted));
      if (!isCurrent() || !latest.current.canEdit) return;
      const currentVersion = latest.current.propVersion;
      if (
        currentVersion !== sourceVersion &&
        currentVersion !== submittedVersion
      ) {
        // A different canonical version arrived during this request. Keep the
        // draft/conflict and do not claim that the displayed version was saved.
        return;
      }
      setEditor({
        draft: submitted,
        baselineVersion: submittedVersion,
        sourceVersion: currentVersion,
      });
      setNotice({
        kind: "saved",
        propVersion: currentVersion,
        draftVersion: submittedVersion,
      });
    } catch {
      if (isCurrent() && latest.current.canEdit) setNotice({ kind: "error" });
    } finally {
      inFlight.current = false;
      if (isCurrent()) setSaving(false);
    }
  }

  const displayedRules = canEdit ? editor.draft : rules;
  const saved =
    notice.kind === "saved" &&
    notice.propVersion === propVersion &&
    notice.draftVersion === draftVersion;

  return (
    <section
      className="cd-card rounded-xl border border-blue-100 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      style={{
        width: "100%",
        minWidth: 0,
        maxWidth: "100%",
        overflow: "hidden",
        boxSizing: "border-box",
      }}
      aria-label="Release state settings"
    >
      <Button
        type="button"
        variant="ghost"
        className="w-full justify-start whitespace-normal rounded-none bg-blue-50/70 text-left text-blue-900 hover:bg-blue-100/70 dark:bg-slate-800 dark:text-blue-100"
        style={{
          minHeight: 44,
          height: "auto",
          padding: "12px",
          maxWidth: "100%",
        }}
        aria-expanded={expanded}
        aria-controls={`${id}-content`}
        onClick={() => setExpanded(value => !value)}
      >
        <Settings2 aria-hidden="true" />
        <span className="min-w-0 flex-1">Release state settings</span>
        <ChevronDown
          aria-hidden="true"
          className={expanded ? "rotate-180" : ""}
        />
      </Button>
      {expanded && (
        <div
          id={`${id}-content`}
          className="space-y-3 p-3"
          style={{ minWidth: 0, maxWidth: "100%" }}
        >
          <p
            id={`${id}-help`}
            className="text-sm text-slate-600 dark:text-slate-300"
          >
            {canEdit
              ? "Edit governing-law wording and release defaults for the nine supported states, then save. State codes and names are fixed."
              : "Current release defaults for the nine supported states. Only administrators can edit these settings."}{" "}
            The Georgia paragraph applies only to Georgia limited releases.
          </p>
          {canEdit && conflict && (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
            >
              <p>
                Settings changed while you were editing. Your unsaved edits are
                kept. Reload the latest settings to discard your edits, or
                explicitly keep your edits before saving over the latest
                version.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  style={{
                    minHeight: 44,
                    height: "auto",
                    whiteSpace: "normal",
                  }}
                  disabled={saving}
                  onClick={() => {
                    if (inFlight.current) return;
                    setEditor({
                      draft: copyRules(rules),
                      baselineVersion: propVersion,
                      sourceVersion: propVersion,
                    });
                    setNotice({ kind: "idle" });
                  }}
                >
                  Reload latest settings
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  style={{
                    minHeight: 44,
                    height: "auto",
                    whiteSpace: "normal",
                  }}
                  disabled={saving}
                  onClick={() => {
                    if (inFlight.current) return;
                    setEditor(previous => ({
                      ...previous,
                      baselineVersion: propVersion,
                      sourceVersion: propVersion,
                    }));
                    setNotice({ kind: "idle" });
                  }}
                >
                  Keep my edits
                </Button>
              </div>
            </div>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            On small screens, scroll within the table to see every setting.
          </p>
          <div
            className="cd-table-scroll rounded-lg border border-blue-100 dark:border-slate-700"
            style={{
              width: "100%",
              minWidth: 0,
              maxWidth: "100%",
              overflowX: "auto",
              boxSizing: "border-box",
            }}
            role="region"
            aria-label="Release state settings table, horizontally scrollable"
            aria-describedby={`${id}-help`}
            tabIndex={0}
          >
            <table
              className="w-full border-collapse text-sm"
              style={{ minWidth: 820, width: "100%" }}
              aria-busy={saving}
            >
              <caption className="sr-only">
                Release state rules and default signature options
              </caption>
              <thead className="bg-blue-50 text-left text-blue-950 dark:bg-slate-800 dark:text-blue-100">
                <tr>
                  {[
                    "State",
                    "State name",
                    "Governing designation",
                    "Georgia paragraph",
                    "Witness default",
                    "Attorney default",
                  ].map(heading => (
                    <th
                      key={heading}
                      scope="col"
                      className="px-3 py-3 font-medium"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {displayedRules.map(row => (
                  <tr
                    key={row.state}
                    className="border-t border-blue-100 dark:border-slate-700"
                  >
                    <th scope="row" className="px-3 py-2 text-left font-medium">
                      {row.state}
                    </th>
                    <td
                      className="px-3 py-2"
                      style={{ minWidth: 128, whiteSpace: "normal" }}
                    >
                      {row.name}
                    </td>
                    <td className="px-3 py-2">
                      {canEdit ? (
                        <select
                          aria-label={`Governing designation for ${row.name}`}
                          className="rounded-md border border-blue-200 bg-white px-2 text-sm text-slate-800 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                          style={{ minHeight: 44, maxWidth: "100%" }}
                          value={row.designation}
                          disabled={saving}
                          onChange={event =>
                            edit(row.state, {
                              designation: event.target
                                .value as ReleaseStateRule["designation"],
                            })
                          }
                        >
                          <option value="State">State</option>
                          <option value="Commonwealth">Commonwealth</option>
                        </select>
                      ) : (
                        row.designation
                      )}
                    </td>
                    {(["georgiaParagraph", "witness", "attorney"] as const).map(
                      field => {
                        const label =
                          field === "georgiaParagraph"
                            ? "Georgia paragraph"
                            : field === "witness"
                              ? "Witness default"
                              : "Attorney default";
                        const applicable =
                          field !== "georgiaParagraph" || row.state === "GA";
                        const checked = applicable && row[field];
                        return (
                          <td key={field} className="px-3 py-2">
                            {canEdit ? (
                              <label
                                className="inline-flex cursor-pointer items-center gap-2 rounded-md px-2 text-sm"
                                style={{ minWidth: 44, minHeight: 44 }}
                              >
                                <input
                                  type="checkbox"
                                  aria-label={`${label} for ${row.name}`}
                                  className="size-4 accent-teal-700 focus-visible:outline-2 focus-visible:outline-blue-600"
                                  checked={checked}
                                  disabled={saving || !applicable}
                                  onChange={event => {
                                    if (applicable)
                                      edit(row.state, {
                                        [field]: event.target.checked,
                                      });
                                  }}
                                />
                                <span>{checked ? "On" : "Off"}</span>
                              </label>
                            ) : (
                              <span>{checked ? "On" : "Off"}</span>
                            )}
                          </td>
                        );
                      }
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                className="whitespace-normal bg-teal-700 text-white hover:bg-teal-800"
                style={{ minHeight: 44, height: "auto", maxWidth: "100%" }}
                disabled={saving || !dirty || conflict}
                onClick={() => {
                  void save();
                }}
              >
                {saving ? "Saving…" : "Save state settings"}
              </Button>
              <p
                role="status"
                aria-live="polite"
                className="text-sm text-slate-600 dark:text-slate-300"
              >
                {saving
                  ? "Saving state settings…"
                  : saved
                    ? "Saved."
                    : dirty
                      ? "Unsaved changes."
                      : ""}
              </p>
            </div>
          )}
          {canEdit &&
            (notice.kind === "error" || notice.kind === "invalid") && (
              <p
                role="alert"
                className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
              >
                {notice.kind === "error"
                  ? "State settings could not be saved. Your edits are still here. Please try again."
                  : "Check the state settings before saving: all nine states must have their fixed names, a valid designation and valid default choices. The Georgia paragraph is available only for Georgia."}
              </p>
            )}
        </div>
      )}
    </section>
  );
}

export default StandardReleaseSettings;

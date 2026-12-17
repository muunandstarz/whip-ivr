// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RELEASE_STATE_RULES,
  releaseStateRulesSchema,
  type ReleaseStateRule,
} from "@shared/standardRelease";
import StandardReleaseSettings, {
  type StandardReleaseSettingsProps,
} from "./StandardReleaseSettings";

const freshRules = () => DEFAULT_RELEASE_STATE_RULES.map(row => ({ ...row }));
const deferred = () => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
let root: Root;
let el: HTMLDivElement;
let mounted: boolean;
let props: StandardReleaseSettingsProps;
let onSave: ReturnType<
  typeof vi.fn<(rules: ReleaseStateRule[]) => Promise<void>>
>;

function button(text: string) {
  const match = Array.from(
    el.querySelectorAll<HTMLButtonElement>("button")
  ).find(node => node.textContent?.trim() === text);
  expect(match, `Expected button: ${text}`).toBeDefined();
  return match!;
}
function checkbox(label: string) {
  const input = el.querySelector<HTMLInputElement>(
    `input[aria-label="${label}"]`
  );
  expect(input, `Expected checkbox: ${label}`).not.toBeNull();
  return input!;
}
function designation(name: string) {
  return el.querySelector<HTMLSelectElement>(
    `select[aria-label="Governing designation for ${name}"]`
  )!;
}
async function render(changes: Partial<StandardReleaseSettingsProps> = {}) {
  props = { ...props, ...changes };
  await act(async () => root.render(<StandardReleaseSettings {...props} />));
}
async function click(node: HTMLElement) {
  await act(async () => node.click());
}
async function open() {
  await click(button("Release state settings"));
}
async function select(name: string, value: string) {
  await act(async () => {
    designation(name).value = value;
    designation(name).dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function unmount() {
  await act(async () => root.unmount());
  mounted = false;
}

beforeEach(() => {
  for (const alias of [
    "DATABASE_URL",
    "DRIZZLE_DATABASE_URL",
    "TEST_DATABASE_URL",
    "MYSQL_URL",
    "TIDB_DATABASE_URL",
    "DB_URL",
  ]) {
    expect(process.env[alias] ?? "", `${alias} must be blank`).toBe("");
  }
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  onSave = vi
    .fn<(rules: ReleaseStateRule[]) => Promise<void>>()
    .mockResolvedValue(undefined);
  props = { rules: freshRules(), canEdit: true, onSave };
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  mounted = true;
});
afterEach(async () => {
  if (mounted) await unmount();
  el.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("release state settings controls", () => {
  it("starts collapsed, mounts its nine-row table only on explicit activation, and preserves edits across collapse", async () => {
    await render();
    const toggle = button("Release state settings");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(el.querySelector("table")).toBeNull();
    expect(el.querySelector("select, input")).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
    toggle.focus();
    expect(document.activeElement).toBe(toggle);
    await open();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(
      document.getElementById(toggle.getAttribute("aria-controls")!)
    ).not.toBeNull();
    expect(el.querySelectorAll("tbody tr")).toHaveLength(9);
    expect(el.querySelectorAll("tbody th[scope=row]")).toHaveLength(9);
    expect(el.querySelectorAll("thead th[scope=col]")).toHaveLength(6);
    expect(designation("Massachusetts").value).toBe("Commonwealth");
    expect(button("Save state settings").disabled).toBe(true);
    await click(checkbox("Witness default for Maryland"));
    await open();
    expect(el.querySelector("table")).toBeNull();
    await open();
    expect(checkbox("Witness default for Maryland").checked).toBe(true);
    expect(el.textContent).toContain("Unsaved changes.");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("edits every controlled field via actual controls and explicitly saves a validated, detached nine-row snapshot", async () => {
    const validate = vi.spyOn(releaseStateRulesSchema, "safeParse");
    await render();
    await open();
    for (const row of props.rules) {
      expect(checkbox(`Witness default for ${row.name}`).checked).toBe(false);
      expect(checkbox(`Attorney default for ${row.name}`).checked).toBe(false);
      await select(
        row.name,
        row.designation === "State" ? "Commonwealth" : "State"
      );
      await click(checkbox(`Witness default for ${row.name}`));
      await click(checkbox(`Attorney default for ${row.name}`));
    }
    const ga = checkbox("Georgia paragraph for Georgia");
    const initialGeorgia = ga.checked;
    await click(ga);
    expect(ga.checked).toBe(!initialGeorgia);
    expect(
      el.querySelectorAll("input:not([type=checkbox]), textarea")
    ).toHaveLength(0);
    expect(onSave).not.toHaveBeenCalled();
    await click(button("Save state settings"));
    expect(validate).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    const submitted = onSave.mock.calls[0][0];
    expect(submitted).toHaveLength(9);
    expect(releaseStateRulesSchema.safeParse(submitted).success).toBe(true);
    for (const row of submitted) {
      const initial = props.rules.find(rule => rule.state === row.state)!;
      expect(row.name).toBe(initial.name);
      expect(row.designation).not.toBe(initial.designation);
      expect(row.witness).toBe(true);
      expect(row.attorney).toBe(true);
      expect(row).not.toBe(initial);
      expect(initial.witness).toBe(false);
      expect(initial.attorney).toBe(false);
    }
    expect(submitted.find(row => row.state === "GA")!.georgiaParagraph).toBe(
      !initialGeorgia
    );
    expect(el.querySelector('[role="status"]')?.textContent).toBe("Saved.");
    expect(button("Save state settings").disabled).toBe(true);
    await click(checkbox("Attorney default for Maryland"));
    expect(el.querySelector('[role="status"]')?.textContent).toBe(
      "Unsaved changes."
    );
  });

  it("leaves the Georgia paragraph false and disabled in all eight other states", async () => {
    await render();
    await open();
    for (const row of props.rules.filter(row => row.state !== "GA")) {
      const input = checkbox(`Georgia paragraph for ${row.name}`);
      expect(input.checked).toBe(false);
      expect(input.disabled).toBe(true);
      await click(input);
      expect(input.checked).toBe(false);
    }
    expect(checkbox("Georgia paragraph for Georgia").disabled).toBe(false);
    expect(button("Save state settings").disabled).toBe(true);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("shows a current read-only table to non-admins without editable controls or any Save button", async () => {
    await render({ canEdit: false });
    await open();
    expect(el.querySelectorAll("tbody tr")).toHaveLength(9);
    expect(el.textContent).toContain("Only administrators can edit");
    expect(el.querySelector("input, select, textarea")).toBeNull();
    expect(el.querySelectorAll("button")).toHaveLength(1);
    const updated = freshRules();
    updated[0].witness = true;
    await render({ rules: updated });
    expect(el.querySelector("tbody tr")?.textContent).toContain("On");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("does not expose an old admin draft when edit permission is removed", async () => {
    await render();
    await open();
    await click(checkbox("Witness default for Maryland"));
    await render({ canEdit: false });
    const cells = el.querySelector("tbody tr")!.querySelectorAll("td");
    expect(cells[3].textContent).toBe("Off");
    expect(el.querySelector("input, select")).toBeNull();
    expect(el.textContent).not.toContain("Unsaved changes");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("validates malformed settings locally instead of sending them to persistence", async () => {
    const invalid = freshRules();
    invalid[0].name = "Not Maryland";
    await render({ rules: invalid });
    await open();
    await click(checkbox("Witness default for Not Maryland"));
    await click(button("Save state settings"));
    expect(onSave).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      "Check the state settings before saving"
    );
    expect(checkbox("Witness default for Not Maryland").checked).toBe(true);
  });

  it("contains wide table content and provides readable names, focusable scrolling and 44px action targets at narrow widths", async () => {
    await render();
    await open();
    const section = el.querySelector("section")!;
    const scroll = el.querySelector<HTMLElement>('[role="region"]')!;
    const table = el.querySelector("table")!;
    // happy-dom has no layout engine. These assertions test the containment
    // contract rather than pretending to measure a browser's rendered geometry.
    for (const width of [320, 390]) {
      el.style.width = `${width}px`;
      expect(Number.parseFloat(section.style.minWidth)).toBe(0);
      expect(section.style.maxWidth).toBe("100%");
      expect(section.style.overflow).toBe("hidden");
      expect(scroll.style.maxWidth).toBe("100%");
      expect(scroll.style.overflowX).toBe("auto");
      expect(table.style.minWidth).toBe("820px");
    }
    expect(scroll.tabIndex).toBe(0);
    scroll.focus();
    expect(document.activeElement).toBe(scroll);
    for (const target of Array.from(
      el.querySelectorAll<HTMLElement>("button, select, label")
    )) {
      expect(Number.parseInt(target.style.minHeight)).toBeGreaterThanOrEqual(
        44
      );
    }
    for (const row of Array.from(el.querySelectorAll("tbody tr"))) {
      const name = row.querySelector<HTMLElement>("td")!;
      expect(name.style.whiteSpace).toBe("normal");
      expect(name.style.minWidth).toBe("128px");
    }
    expect(el.textContent).toContain("Massachusetts");
    expect(el.querySelector("img")).toBeNull();
  });
});

describe("save retention and lifecycle", () => {
  it.each(["reject", "throw"])(
    "retains all edits and shows a safe retryable error after a save %s",
    async mode => {
      const rawError = new Error(
        "ER_ACCESS_DENIED mysql://private-host/password table release_state_settings"
      );
      if (mode === "reject") onSave.mockRejectedValueOnce(rawError);
      else
        onSave.mockImplementationOnce(() => {
          throw rawError;
        });
      await render();
      await open();
      await select("Maryland", "Commonwealth");
      await click(checkbox("Witness default for Maryland"));
      await click(checkbox("Attorney default for Maryland"));
      await click(button("Save state settings"));
      expect(designation("Maryland").value).toBe("Commonwealth");
      expect(checkbox("Witness default for Maryland").checked).toBe(true);
      expect(checkbox("Attorney default for Maryland").checked).toBe(true);
      expect(el.querySelector('[role="alert"]')?.textContent).toContain(
        "Your edits are still here"
      );
      expect(el.textContent).not.toMatch(
        /ER_ACCESS_DENIED|private-host|password|release_state_settings/
      );
      expect(button("Save state settings").disabled).toBe(false);
      await click(button("Save state settings"));
      expect(onSave).toHaveBeenCalledTimes(2);
      expect(onSave.mock.calls[0][0]).toEqual(onSave.mock.calls[1][0]);
      expect(el.querySelector('[role="alert"]')).toBeNull();
      expect(el.querySelector('[role="status"]')?.textContent).toBe("Saved.");
    }
  );

  it("uses a same-tick single-flight guard and disables save and fields until the outstanding callback completes", async () => {
    const pending = deferred();
    onSave.mockReturnValue(pending.promise);
    await render();
    await open();
    await click(checkbox("Witness default for Maryland"));
    const save = button("Save state settings");
    await act(async () => {
      save.click();
      save.click();
      save.click();
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(button("Saving…").disabled).toBe(true);
    expect(designation("Maryland").disabled).toBe(true);
    expect(checkbox("Witness default for Maryland").disabled).toBe(true);
    expect(el.querySelector("table")?.getAttribute("aria-busy")).toBe("true");
    await click(button("Saving…"));
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve());
    expect(el.querySelector('[role="status"]')?.textContent).toBe("Saved.");
    expect(designation("Maryland").disabled).toBe(false);
    expect(button("Save state settings").disabled).toBe(true);
  });

  it.each(["resolve", "reject"])(
    "ignores a late %s after unmount, without cancelling persistence or changing a new instance",
    async outcome => {
      const pending = deferred();
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      onSave.mockReturnValueOnce(pending.promise);
      await render();
      await open();
      await click(checkbox("Witness default for Maryland"));
      await click(button("Save state settings"));
      await unmount();
      expect(onSave).toHaveBeenCalledTimes(1);
      root = createRoot(el);
      mounted = true;
      await render();
      await open();
      await act(async () => {
        if (outcome === "resolve") pending.resolve();
        else pending.reject(new Error("late driver detail"));
      });
      expect(el.querySelector('[role="alert"]')).toBeNull();
      expect(el.querySelector('[role="status"]')?.textContent).toBe("");
      expect(checkbox("Witness default for Maryland").checked).toBe(false);
      expect(button("Save state settings").disabled).toBe(true);
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(errors).not.toHaveBeenCalled();
    }
  );
});

describe("canonical refreshes and explicit conflicts", () => {
  it("loads canonical changes automatically while clean, including after a saved version", async () => {
    await render();
    await open();
    const updated = freshRules();
    updated[0].designation = "Commonwealth";
    updated[0].attorney = true;
    await render({ rules: updated });
    expect(designation("Maryland").value).toBe("Commonwealth");
    expect(checkbox("Attorney default for Maryland").checked).toBe(true);
    expect(button("Save state settings").disabled).toBe(true);
    await click(checkbox("Witness default for Maryland"));
    await click(button("Save state settings"));
    expect(el.querySelector('[role="status"]')?.textContent).toBe("Saved.");
    const next = freshRules();
    next[2].witness = true;
    await render({ rules: next });
    expect(checkbox("Witness default for Maryland").checked).toBe(false);
    expect(checkbox("Witness default for Florida").checked).toBe(true);
    expect(el.querySelector('[role="status"]')?.textContent).toBe("");
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it("keeps dirty edits on a semantically identical refetch, including reordered rows, without a false conflict", async () => {
    await render();
    await open();
    await click(checkbox("Witness default for Maryland"));
    await render({ rules: freshRules().reverse() });
    expect(checkbox("Witness default for Maryland").checked).toBe(true);
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(button("Save state settings").disabled).toBe(false);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("preserves dirty edits on a changed refetch and reloads only on explicit discard", async () => {
    await render();
    await open();
    await click(checkbox("Witness default for Maryland"));
    const canonical = freshRules();
    canonical[0].attorney = true;
    await render({ rules: canonical });
    expect(checkbox("Witness default for Maryland").checked).toBe(true);
    expect(checkbox("Attorney default for Maryland").checked).toBe(false);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      "Settings changed while you were editing"
    );
    expect(button("Save state settings").disabled).toBe(true);
    await click(button("Save state settings"));
    expect(onSave).not.toHaveBeenCalled();
    await click(button("Reload latest settings"));
    expect(checkbox("Witness default for Maryland").checked).toBe(false);
    expect(checkbox("Attorney default for Maryland").checked).toBe(true);
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(button("Save state settings").disabled).toBe(true);
  });

  it("requires explicit keep-my-edits before overwriting refreshed settings and does not auto-save", async () => {
    await render();
    await open();
    await click(checkbox("Witness default for Maryland"));
    const canonical = freshRules();
    canonical[2].attorney = true;
    await render({ rules: canonical });
    await click(button("Keep my edits"));
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(checkbox("Witness default for Maryland").checked).toBe(true);
    expect(checkbox("Attorney default for Florida").checked).toBe(false);
    expect(button("Save state settings").disabled).toBe(false);
    expect(onSave).not.toHaveBeenCalled();
    await click(button("Save state settings"));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0][0].witness).toBe(true);
    expect(onSave.mock.calls[0][0][2].attorney).toBe(false);
  });

  it("adopts refreshed canonical settings if the user reverts their last unsaved edit", async () => {
    await render();
    await open();
    await click(checkbox("Witness default for Maryland"));
    const canonical = freshRules();
    canonical[0].attorney = true;
    await render({ rules: canonical });
    await click(checkbox("Witness default for Maryland"));
    expect(checkbox("Witness default for Maryland").checked).toBe(false);
    expect(checkbox("Attorney default for Maryland").checked).toBe(true);
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(button("Save state settings").disabled).toBe(true);
  });

  it("never marks a different concurrent canonical version as Saved when a pending save resolves", async () => {
    const pending = deferred();
    onSave.mockReturnValue(pending.promise);
    await render();
    await open();
    await click(checkbox("Witness default for Maryland"));
    await click(button("Save state settings"));
    const concurrent = freshRules();
    concurrent[2].attorney = true;
    await render({ rules: concurrent });
    expect(button("Reload latest settings").disabled).toBe(true);
    expect(button("Keep my edits").disabled).toBe(true);
    await act(async () => pending.resolve());
    expect(el.querySelector('[role="status"]')?.textContent).toBe(
      "Unsaved changes."
    );
    expect(el.textContent).not.toContain("Saved.");
    expect(checkbox("Witness default for Maryland").checked).toBe(true);
    expect(checkbox("Attorney default for Florida").checked).toBe(false);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      "Settings changed while you were editing"
    );
    expect(button("Reload latest settings").disabled).toBe(false);
    expect(button("Save state settings").disabled).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("accepts the parent's canonical saved snapshot during the outstanding callback", async () => {
    const pending = deferred();
    onSave.mockReturnValue(pending.promise);
    await render();
    await open();
    await click(checkbox("Witness default for Maryland"));
    await click(button("Save state settings"));
    await render({ rules: onSave.mock.calls[0][0].map(row => ({ ...row })) });
    await act(async () => pending.resolve());
    expect(checkbox("Witness default for Maryland").checked).toBe(true);
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector('[role="status"]')?.textContent).toBe("Saved.");
    expect(button("Save state settings").disabled).toBe(true);
  });
});

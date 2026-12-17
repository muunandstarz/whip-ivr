import { TRPCError } from "@trpc/server";
import { like } from "drizzle-orm";
import { mailSettings } from "../drizzle/schema";
import {
  DEFAULT_RELEASE_STATE_RULES,
  releaseStateRulesSchema,
  type ReleaseStateRule,
} from "../shared/standardRelease";
import { getDb } from "./db";

export type StandardReleaseSettingsActor = { id: number; role: string };
type SettingEntry = { key: string; value: string };
export type StandardReleaseSettingsDependencies = {
  settings: () => Promise<SettingEntry[]>;
  /** Persist the complete batch atomically, or reject without partial writes. */
  writeSettings: (entries: SettingEntry[]) => Promise<void>;
};
export type StandardReleaseSettings = { rules: ReleaseStateRule[]; canEdit: boolean };

const SETTING_PREFIX = "docgen.release.state.";
const UNREADABLE_MESSAGE = "The saved release settings could not be read. Ask a Claims administrator to review them.";
const UNAVAILABLE_MESSAGE = "Shared release settings are temporarily unavailable. Please try again.";

// This adapter uses generic settings storage only. It does not invoke Mailroom
// feature controls, reconciliation, heartbeat, or any activation operation.
const defaultDependencies: StandardReleaseSettingsDependencies = {
  async settings() {
    const db = await getDb();
    if (!db) throw new Error("Release settings storage unavailable");
    return db.select().from(mailSettings).where(like(mailSettings.key, `${SETTING_PREFIX}%`));
  },
  async writeSettings(entries) {
    const db = await getDb();
    if (!db) throw new Error("Release settings storage unavailable");
    await db.transaction(async tx => {
      for (const entry of entries) {
        await tx.insert(mailSettings).values(entry).onDuplicateKeyUpdate({ set: { value: entry.value } });
      }
    });
  },
};

function requireActor(actor: StandardReleaseSettingsActor): void {
  // The protected Claims router supplies the native user. Do not infer a Claims
  // role from project permissions, organization titles, or a client-provided flag.
  if (!actor || !Number.isSafeInteger(actor.id) || actor.id <= 0 || typeof actor.role !== "string" || !actor.role.trim()) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in to Claims to view shared release settings." });
  }
}

function unreadable(): TRPCError {
  return new TRPCError({ code: "PRECONDITION_FAILED", message: UNREADABLE_MESSAGE });
}

/** Read all nine state rules; only genuinely missing rows receive shipped defaults. */
export async function getStandardReleaseSettings(
  actor: StandardReleaseSettingsActor,
  deps: StandardReleaseSettingsDependencies = defaultDependencies,
): Promise<StandardReleaseSettings> {
  requireActor(actor);
  let rows: SettingEntry[];
  try {
    rows = await deps.settings();
  } catch {
    // Never leak a SQL/driver error or fabricate availability by returning defaults.
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: UNAVAILABLE_MESSAGE });
  }
  if (!Array.isArray(rows)) throw unreadable();

  const states = new Set<string>(DEFAULT_RELEASE_STATE_RULES.map(rule => rule.state));
  const saved = new Map<string, unknown>();
  for (const row of rows) {
    if (!row || typeof row.key !== "string") throw unreadable();
    if (!row.key.startsWith(SETTING_PREFIX)) continue;
    const state = row.key.slice(SETTING_PREFIX.length);
    if (!states.has(state) || saved.has(state) || row.key.length > 64 || typeof row.value !== "string" || row.value.length > 255) {
      throw unreadable();
    }
    try {
      const value: unknown = JSON.parse(row.value);
      if (!value || typeof value !== "object" || !("state" in value) || value.state !== state) throw unreadable();
      saved.set(state, value);
    } catch {
      throw unreadable();
    }
  }

  const parsed = releaseStateRulesSchema.safeParse(DEFAULT_RELEASE_STATE_RULES.map(rule => saved.has(rule.state) ? saved.get(rule.state) : { ...rule }));
  if (!parsed.success) throw unreadable();
  return { rules: parsed.data, canEdit: actor.role === "admin" };
}

/** Validate the complete table before a single atomic, nine-row write. */
export async function saveStandardReleaseSettings(
  actor: StandardReleaseSettingsActor,
  rules: unknown,
  deps: StandardReleaseSettingsDependencies = defaultDependencies,
): Promise<StandardReleaseSettings> {
  requireActor(actor);
  if (actor.role !== "admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Only a Claims administrator can save shared release settings." });
  }
  const parsed = releaseStateRulesSchema.safeParse(rules);
  if (!parsed.success) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Provide all nine states with canonical names, valid State/Commonwealth designations, and Georgia wording only for Georgia." });
  }
  // Preserve canonical display/key order even if a valid request is reordered.
  const ordered = DEFAULT_RELEASE_STATE_RULES.map(rule => parsed.data.find(candidate => candidate.state === rule.state)!);
  const entries = ordered.map(rule => ({ key: SETTING_PREFIX + rule.state, value: JSON.stringify(rule) }));
  if (entries.length !== 9 || entries.some(entry => entry.key.length > 64 || entry.value.length > 255)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "The release settings exceed the supported storage limits." });
  }
  try {
    await deps.writeSettings(entries);
  } catch {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The release settings could not be confirmed saved. Please reload and try again." });
  }
  return { rules: ordered, canEdit: true };
}

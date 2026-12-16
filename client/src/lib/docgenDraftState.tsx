import React, { createContext, useContext, useLayoutEffect, useRef, useState } from "react";

export type DraftScalar = string | boolean | number;
type ScalarRecord = Record<string, DraftScalar>;
export type DraftCodec<T> = (value: unknown, fallback: T) => T;
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));

/** The form's explicitly declared defaults are its allowlist, never the incoming keys. */
export function restoreScalarRecord<T extends { [K in keyof T]: DraftScalar }>(value: unknown, fallback: T): T {
  const restored = { ...fallback };
  if (!isRecord(value)) return restored;
  for (const key of Object.keys(fallback) as Array<keyof T>) {
    const incoming = value[key as string];
    if (typeof incoming === typeof fallback[key] && (typeof incoming !== "number" || Number.isFinite(incoming))) restored[key] = incoming as T[keyof T];
  }
  return restored;
}
export function scalarRows<T extends { [K in keyof T]: DraftScalar }>(rowDefaults: () => T): DraftCodec<T[]> {
  return (value, fallback) => Array.isArray(value)
    ? value.filter(isRecord).map(row => restoreScalarRecord(row, rowDefaults()))
    : fallback;
}
export const stringList: DraftCodec<string[]> = (value, fallback) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : fallback;
export function scalarChoice<T extends string>(choices: readonly T[]): DraftCodec<T> {
  return (value, fallback) => typeof value === "string" && choices.includes(value as T) ? value as T : fallback;
}
export function scalarValue<T extends DraftScalar>(value: unknown, fallback: T): T {
  return typeof value === typeof fallback && (typeof value !== "number" || Number.isFinite(value)) ? value as T : fallback;
}

type DraftContext = { initial: Record<string, unknown>; publish: (key: string, value: unknown) => void };
const Context = createContext<DraftContext | null>(null);
export function ScalarDraftProvider({ initialDraft, onDraftChange, children }: {
  initialDraft: Record<string, unknown>;
  onDraftChange: (draft: Record<string, unknown>) => void;
  children: React.ReactNode;
}) {
  // Each keyed workspace owns an immutable restoration snapshot. Only registered,
  // sanitized fields enter the output; unknown/transient input keys are discarded.
  const callback = useRef(onDraftChange);
  callback.current = onDraftChange;
  const context = useRef<DraftContext | null>(null);
  if (!context.current) {
    const output: Record<string, unknown> = { scalarDraftVersion: 1 };
    context.current = { initial: initialDraft, publish(key, value) {
      output[key] = value;
      callback.current({ ...output });
    } };
  }
  return <Context.Provider value={context.current}>{children}</Context.Provider>;
}
export function useScalarDraftState<T>(key: string, defaults: T | (() => T), codec: DraftCodec<T>): [T, React.Dispatch<React.SetStateAction<T>>] {
  const context = useContext(Context);
  const fallback = useRef<{ value: T; codec: DraftCodec<T> } | null>(null);
  if (!fallback.current) fallback.current = { value: typeof defaults === "function" ? (defaults as () => T)() : defaults, codec };
  const [state, setState] = useState<T>(() => fallback.current!.codec(context?.initial[key] ?? (key === "form" ? context?.initial : undefined), fallback.current!.value));
  useLayoutEffect(() => {
    context?.publish(key, fallback.current!.codec(state, fallback.current!.value));
  }, [context, key, state]);
  return [state, setState];
}
export function useHasScalarDraft(): boolean {
  const context = useContext(Context);
  return Boolean(context && Object.keys(context.initial).length);
}

export type GenericDraftIdentity = { tabKey: string; id: number };
export function draftIdForTab(identity: GenericDraftIdentity | undefined, tabKey: string): number | undefined {
  return identity?.tabKey === tabKey ? identity.id : undefined;
}
export function saveContextIsCurrent(start: { context: number; tab: string }, current: { context: number; tab: string; mounted: boolean }): boolean {
  return current.mounted && start.context === current.context && start.tab === current.tab;
}

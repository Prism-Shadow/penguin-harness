/**
 * Shared runtime validators for RSI wire objects shared between the public `/api/rsi/v1` routes
 * and the Project admin `/api/projects/:projectId/rsi` routes.
 */
import {
  CONNECTION_MODES,
  DOMAIN_NAMES,
  DOMAIN_STATES,
  type ConnectionMode,
  type DomainState,
  type HarnessCapabilities,
  type VisibilityMap,
} from "@prismshadow/rsi-protocol";

export type Obj = Record<string, unknown>;

export const isObject = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A source that has declared no extra capabilities can push traces and nothing else. */
export const DEFAULT_CAPABILITIES: HarnessCapabilities = {
  traces: { list: false, pull: false, push: true, source_replay: false },
  skills: {
    pull: false,
    push: false,
    rollback: false,
    needs_manual_approval: false,
    scopes: [],
    writable: false,
  },
  hooks: { install: false, events: [] },
  eval: { run: false },
};

function requireBooleans(
  obj: unknown,
  keys: readonly string[],
  where: string,
  fail: (message: string) => Error,
): Record<string, boolean> {
  if (!isObject(obj)) throw fail(`${where} must be an object.`);
  const out: Record<string, boolean> = {};
  for (const key of keys) {
    if (typeof obj[key] !== "boolean") throw fail(`${where}.${key} must be a boolean.`);
    out[key] = obj[key];
  }
  return out;
}

export function parseShortStrings(
  v: unknown,
  where: string,
  fail: (message: string) => Error,
): string[] {
  if (!Array.isArray(v) || !v.every((s) => typeof s === "string" && s !== "" && s.length <= 128)) {
    throw fail(`${where} must be an array of non-empty strings.`);
  }
  return v as string[];
}

export function parseCapabilities(
  v: unknown,
  where: string,
  fail: (message: string) => Error,
): HarnessCapabilities {
  if (!isObject(v)) throw fail(`${where} must be an object.`);
  const traces = requireBooleans(
    v.traces,
    ["list", "pull", "push", "source_replay"],
    `${where}.traces`,
    fail,
  );
  const skills = requireBooleans(
    v.skills,
    ["pull", "push", "rollback", "needs_manual_approval", "writable"],
    `${where}.skills`,
    fail,
  );
  const hooks = requireBooleans(v.hooks, ["install"], `${where}.hooks`, fail);
  const evaluation = requireBooleans(v.eval, ["run"], `${where}.eval`, fail);
  const rawSkills = v.skills as Obj;
  const rawHooks = v.hooks as Obj;
  return {
    traces: {
      list: traces.list!,
      pull: traces.pull!,
      push: traces.push!,
      source_replay: traces.source_replay!,
    },
    skills: {
      pull: skills.pull!,
      push: skills.push!,
      rollback: skills.rollback!,
      needs_manual_approval: skills.needs_manual_approval!,
      scopes: parseShortStrings(rawSkills.scopes, `${where}.skills.scopes`, fail),
      writable: skills.writable!,
    },
    hooks: {
      install: hooks.install!,
      events: parseShortStrings(rawHooks.events, `${where}.hooks.events`, fail),
    },
    eval: { run: evaluation.run! },
  };
}

export function parseVisibility(
  v: unknown,
  where: string,
  fail: (message: string) => Error,
): VisibilityMap {
  if (!isObject(v)) throw fail(`${where} must be an object.`);
  const map = {} as VisibilityMap;
  for (const domain of DOMAIN_NAMES) {
    const state = v[domain];
    if (typeof state !== "string" || !DOMAIN_STATES.includes(state as DomainState)) {
      throw fail(`${where}.${domain} must be one of ${DOMAIN_STATES.join(", ")}.`);
    }
    map[domain] = state as DomainState;
  }
  return map;
}

export function parseConnectionModes(
  v: unknown,
  where: string,
  fail: (message: string) => Error,
): ConnectionMode[] {
  const modes = parseShortStrings(v, where, fail);
  if (modes.length === 0 || !modes.every((m) => CONNECTION_MODES.includes(m as ConnectionMode))) {
    throw fail(`${where} must list push and/or pull.`);
  }
  return [...new Set(modes)] as ConnectionMode[];
}

/**
 * Whether `next` enables any operational privilege that `current` did not grant.
 * Used when an ingest token sends a `connection` summary so it can never self-elevate.
 */
export function capabilitiesWiden(
  current: HarnessCapabilities,
  next: HarnessCapabilities,
): boolean {
  return (
    (next.traces.list && !current.traces.list) ||
    (next.traces.pull && !current.traces.pull) ||
    (next.traces.push && !current.traces.push) ||
    (next.traces.source_replay && !current.traces.source_replay) ||
    (next.skills.pull && !current.skills.pull) ||
    (next.skills.push && !current.skills.push) ||
    (next.skills.rollback && !current.skills.rollback) ||
    (next.skills.writable && !current.skills.writable) ||
    (!next.skills.needs_manual_approval && current.skills.needs_manual_approval) ||
    (next.hooks.install && !current.hooks.install) ||
    (next.eval.run && !current.eval.run)
  );
}

const VISIBILITY_RANK: Record<DomainState, number> = {
  unavailable: 0,
  unknown: 0,
  partial: 1,
  available: 2,
};

/** Whether `next` exposes any telemetry domain more broadly than `current`. */
export function visibilityWidens(current: VisibilityMap, next: VisibilityMap): boolean {
  return DOMAIN_NAMES.some((d) => VISIBILITY_RANK[next[d]] > VISIBILITY_RANK[current[d]]);
}

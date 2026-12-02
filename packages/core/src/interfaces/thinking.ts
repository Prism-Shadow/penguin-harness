/**
 * Thinking-level capabilities, canonical normalization, and single-pass clamping.
 *
 * Pure, dependency-free functions shared across Core, the domain libraries, the server, the CLI,
 * and the Web App (`@prismshadow/penguin-core/interfaces`). Core carries no model or provider
 * tables; supported capability sets arrive from `.project_config.toml` or a host assembly hook.
 */
import type { ThinkingLevelName } from "./shared.js";
import { THINKING_LEVEL_NAMES } from "./environment.js";

/** Positive reasoning effort tiers in ascending order (`"none"` is a distinct off/minimal mode, never an adjacent rung below `"low"`). */
export const POSITIVE_THINKING_LEVELS = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const satisfies readonly ThinkingLevelName[];

/** Runtime type guard for `ThinkingLevelName`. */
export function isThinkingLevelName(value: unknown): value is ThinkingLevelName {
  return typeof value === "string" && (THINKING_LEVEL_NAMES as readonly string[]).includes(value);
}

/**
 * Deduplicates, filters to valid `ThinkingLevelName` values, and sorts in canonical
 * `["none", "low", "medium", "high", "xhigh", "max"]` order.
 */
export function normalizeThinkingLevels(levels: readonly unknown[]): ThinkingLevelName[] {
  const present = new Set<ThinkingLevelName>();
  for (const item of levels) {
    if (isThinkingLevelName(item)) present.add(item);
  }
  return THINKING_LEVEL_NAMES.filter((level) => present.has(level));
}

/**
 * Parses an untrusted array into a canonically ordered `ThinkingLevelName[]` (`[]` preserved as
 * explicit non-thinking), or `undefined` when the input is not an array.
 */
export function parseThinkingLevels(value: unknown): ThinkingLevelName[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return normalizeThinkingLevels(value);
}

/** Whether two capability lists represent the same canonical level set. */
export function sameThinkingLevels(
  a: readonly ThinkingLevelName[] | undefined,
  b: readonly ThinkingLevelName[] | undefined,
): boolean {
  if (a === undefined || b === undefined) return a === b;
  const na = normalizeThinkingLevels(a);
  const nb = normalizeThinkingLevels(b);
  return na.length === nb.length && na.every((level, i) => level === nb[i]);
}

/**
 * Clamps a single requested thinking preference against a model's supported `thinkingLevels`:
 *
 * - `supported === undefined` (raw SDK caller without capability metadata): returns `requested` unchanged.
 * - `requested === undefined` or `supported.length === 0`: returns `undefined` (omit on wire).
 * - `requested === "none"`: returns `"none"` when `"none"` is in `supported`, else `undefined`
 *   (mandatory-thinking models run at their upstream default rather than silently forcing `"low"`).
 * - positive `requested`: considers only positive tiers in `supported` (never clamping down to
 *   `"none"`), returning `requested` on an exact match or the closest positive tier by index
 *   distance with ties broken toward the higher effort tier.
 */
export function clampThinkingLevel(
  requested: ThinkingLevelName | undefined,
  supported: readonly ThinkingLevelName[] | undefined,
): ThinkingLevelName | undefined {
  if (supported === undefined) return requested;
  if (requested === undefined || supported.length === 0) return undefined;
  if (requested === "none") {
    return supported.includes("none") ? "none" : undefined;
  }
  const positiveSupported = POSITIVE_THINKING_LEVELS.filter((tier) => supported.includes(tier));
  if (positiveSupported.length === 0) return undefined;
  if ((positiveSupported as readonly ThinkingLevelName[]).includes(requested)) return requested;
  const requestedIndex = (POSITIVE_THINKING_LEVELS as readonly ThinkingLevelName[]).indexOf(
    requested,
  );
  return positiveSupported.reduce((best, candidate) => {
    const bestIndex = POSITIVE_THINKING_LEVELS.indexOf(best);
    const candidateIndex = POSITIVE_THINKING_LEVELS.indexOf(candidate);
    const bestDistance = Math.abs(bestIndex - requestedIndex);
    const candidateDistance = Math.abs(candidateIndex - requestedIndex);
    if (candidateDistance !== bestDistance) {
      return candidateDistance < bestDistance ? candidate : best;
    }
    return candidateIndex > bestIndex ? candidate : best;
  });
}

/**
 * Single-pass 3-tier preference resolution (`Session pin -> Agent model.thinking_level -> Project [default_chat].thinking_level`),
 * clamped once against the active model's `supported` levels without falling back to lower tiers
 * when clamping returns `undefined`. `sessionPin === null` explicitly suppresses Agent/Project
 * fallback (subagent Sessions whose spawn resolved to no thinking level).
 */
export function resolveThinkingPreference(opts: {
  sessionPin?: ThinkingLevelName | null | undefined;
  agentLevel?: ThinkingLevelName | undefined;
  projectLevel?: ThinkingLevelName | undefined;
  supported?: readonly ThinkingLevelName[] | undefined;
}): ThinkingLevelName | undefined {
  if (opts.sessionPin === null) return undefined;
  const winning =
    opts.sessionPin !== undefined ? opts.sessionPin : (opts.agentLevel ?? opts.projectLevel);
  return clampThinkingLevel(winning, opts.supported);
}

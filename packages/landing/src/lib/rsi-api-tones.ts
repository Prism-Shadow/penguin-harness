/**
 * Color tokens for the `/rsi-api` page, aligned with `amsp-tones.ts` and the site's light/dark
 * palettes: discovery and extension in neutral gray, hooks in amber, traces in brand blue, skills
 * in emerald, models in gray/brand, errors in red, and explicit 4-state visibility badges.
 *
 * Kept free of border-on-tint pairings, hover transforms, and literal font sizes so every rule in
 * `test/deslop.test.ts` stays clean.
 */
import type { RsiDomainFamily, RsiMethodId, VisibilityState } from "./rsi-api-protocol";

export interface FamilyTone {
  ink: string;
  soft: string;
  ground: string;
  fill: string;
}

export const RSI_FAMILY_TONES: Record<RsiDomainFamily, FamilyTone> = {
  discovery: {
    ink: "text-gray-900 dark:text-gray-100",
    soft: "text-gray-600 dark:text-gray-300",
    ground: "bg-gray-100 dark:bg-gray-800",
    fill: "bg-gray-200 dark:bg-gray-700",
  },
  hooks: {
    ink: "text-amber-700 dark:text-amber-300",
    soft: "text-amber-600 dark:text-amber-400",
    ground: "bg-amber-50 dark:bg-amber-400/[0.07]",
    fill: "bg-amber-100 dark:bg-amber-400/15",
  },
  traces: {
    ink: "text-brand-700 dark:text-brand-300",
    soft: "text-brand-500 dark:text-brand-400",
    ground: "bg-brand-50 dark:bg-brand-400/10",
    fill: "bg-brand-100 dark:bg-brand-400/25",
  },
  skills: {
    ink: "text-emerald-700 dark:text-emerald-300",
    soft: "text-emerald-600 dark:text-emerald-400",
    ground: "bg-emerald-50 dark:bg-emerald-400/10",
    fill: "bg-emerald-100 dark:bg-emerald-400/20",
  },
  extension: {
    ink: "text-gray-700 dark:text-gray-200",
    soft: "text-gray-500 dark:text-gray-400",
    ground: "bg-gray-100 dark:bg-gray-800",
    fill: "bg-gray-200 dark:bg-gray-700",
  },
  model: {
    ink: "text-brand-700 dark:text-brand-300",
    soft: "text-gray-600 dark:text-gray-300",
    ground: "bg-gray-100 dark:bg-gray-800",
    fill: "bg-brand-100 dark:bg-brand-400/20",
  },
};

export const RSI_ERROR_TONE: FamilyTone = {
  ink: "text-red-700 dark:text-red-300",
  soft: "text-red-600 dark:text-red-400",
  ground: "bg-red-50 dark:bg-red-400/10",
  fill: "bg-red-100 dark:bg-red-400/20",
};

export const VISIBILITY_TONES: Record<VisibilityState, FamilyTone> = {
  available: {
    ink: "text-emerald-700 dark:text-emerald-300",
    soft: "text-emerald-600 dark:text-emerald-400",
    ground: "bg-emerald-50 dark:bg-emerald-400/10",
    fill: "bg-emerald-100 dark:bg-emerald-400/20",
  },
  partial: {
    ink: "text-amber-700 dark:text-amber-300",
    soft: "text-amber-600 dark:text-amber-400",
    ground: "bg-amber-50 dark:bg-amber-400/[0.07]",
    fill: "bg-amber-100 dark:bg-amber-400/15",
  },
  unavailable: {
    ink: "text-red-700 dark:text-red-300",
    soft: "text-red-600 dark:text-red-400",
    ground: "bg-red-50 dark:bg-red-400/10",
    fill: "bg-red-100 dark:bg-red-400/20",
  },
  unknown: {
    ink: "text-gray-700 dark:text-gray-300",
    soft: "text-gray-500 dark:text-gray-400",
    ground: "bg-gray-100 dark:bg-gray-800",
    fill: "bg-gray-200 dark:bg-gray-700",
  },
};

const METHOD_FAMILY: Record<RsiMethodId, RsiDomainFamily> = {
  "harness.info": "discovery",
  "hooks.install": "hooks",
  "hooks.status": "hooks",
  "hooks.uninstall": "hooks",
  "traces.list": "traces",
  "traces.pull": "traces",
  "traces.push": "traces",
  "skills.pull": "skills",
  "skills.push": "skills",
  "skills.rollback": "skills",
  "eval.run": "extension",
};

export function familyOfMethod(method: RsiMethodId): RsiDomainFamily {
  return METHOD_FAMILY[method];
}

export function toneForFamily(family: RsiDomainFamily | "error"): FamilyTone {
  return family === "error" ? RSI_ERROR_TONE : RSI_FAMILY_TONES[family];
}

/**
 * The guide as an account keeps it, under one key of its ui_prefs: how it is shown, the steps it
 * skipped, and the steps once seen done. A step seen done stays done, so deleting the app or the
 * conversation later takes nothing back, and its fact is never read again.
 */
import type { UiPrefsStore } from "@prismshadow/penguin-server/plugin";
import type { EvolveOutcome, GuideStepId, GuideView } from "../types.js";

export const PREF_KEY = "gettingStarted";

export const STEP_IDS: readonly GuideStepId[] = [
  "model",
  "message",
  "evolve",
  "app",
  "customise",
  "messaging",
];
export const VIEWS: readonly GuideView[] = ["open", "folded", "closed", "finished"];
const OUTCOMES: readonly EvolveOutcome[] = ["improved", "kept", "rolled_back"];

export interface GuideState {
  view: GuideView;
  skipped: GuideStepId[];
  /** Each step seen done, and when. */
  done: Partial<Record<GuideStepId, string>>;
  outcome?: EvolveOutcome;
}

type Prefs = Pick<UiPrefsStore, "get" | "set">;

const isStep = (value: unknown): value is GuideStepId => STEP_IDS.includes(value as GuideStepId);

/** The outcome a run's record names, or null for one this version does not know. */
export function outcomeOf(value: unknown): EvolveOutcome | null {
  return OUTCOMES.includes(value as EvolveOutcome) ? (value as EvolveOutcome) : null;
}

function readAll(prefs: Prefs, userId: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(prefs.get(userId) ?? "{}");
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** The account's guide; null for an account that never asked for it. */
export function readState(prefs: Prefs, userId: string): GuideState | null {
  const raw = readAll(prefs, userId)[PREF_KEY];
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { view, skipped, done, outcome } = raw as Record<string, unknown>;
  const doneSteps: GuideState["done"] = {};
  for (const [id, at] of Object.entries(done !== null && typeof done === "object" ? done : {})) {
    if (isStep(id) && typeof at === "string") doneSteps[id] = at;
  }
  const known = outcomeOf(outcome);
  return {
    // A view this version does not know is put away rather than opened on the user.
    view: VIEWS.includes(view as GuideView) ? (view as GuideView) : "closed",
    skipped: Array.isArray(skipped) ? skipped.filter(isStep) : [],
    done: doneSteps,
    ...(known !== null ? { outcome: known } : {}),
  };
}

/** Writes the account's guide, leaving its other preferences as they are. */
export function writeState(prefs: Prefs, userId: string, state: GuideState): void {
  prefs.set(userId, JSON.stringify({ ...readAll(prefs, userId), [PREF_KEY]: state }));
}

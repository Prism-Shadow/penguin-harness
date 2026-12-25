/**
 * What the guide's routes answer, shared by the server half, the web half and the component
 * gallery's mock. Types only.
 */

/** The guide's steps, in the order they are listed. */
export type GuideStepId = "model" | "message" | "evolve" | "app" | "customise" | "messaging";

/**
 * How the account keeps the guide: `open` (the panel), `folded` (its pill), `closed` (put away by
 * the user, or never opened on an account that knew the product already) and `finished` (its
 * closing line was shown; it does not come back by itself).
 */
export type GuideView = "open" | "folded" | "closed" | "finished";

/** `running`: started, at work in the background; the other steps can be taken meanwhile. */
export type GuideStepState = "todo" | "running" | "done" | "skipped";

/** How a self-evolution run ended; null when its record names an outcome this version does not know. */
export type EvolveOutcome = "improved" | "kept" | "rolled_back";

/** A message ready for the composer, in both languages. */
export interface GuidePrompt {
  text: string;
  textZh: string;
}

/** What a step's button needs to land where the action is, chosen by the server for one Project. */
export interface GuideTarget {
  /** The Agent the new conversation opens on; absent leaves it to the reader's current one. */
  agentId?: string;
  /** The conversation that opens: the one a run is in, or the one a messaging app is bound to. */
  sessionId?: string;
  /** The market plugin whose page opens. */
  plugin?: string;
  prompt?: GuidePrompt;
  skills?: string[];
  /** The plugins whose composer mode the conversation starts with. */
  composerModes?: string[];
  /** The app the prompt is about, by its App Center name. */
  app?: { title: string; titleZh?: string };
}

/** `admin`: an administrator of the server; `owner`: the owner of the Project on screen. */
export type GuideNeed = "admin" | "owner";

export interface GuideStep {
  id: GuideStepId;
  state: GuideStepState;
  /** On a finished self-evolution step: how the run ended. */
  outcome?: EvolveOutcome | null;
  target?: GuideTarget;
  /** Set on an open step someone else has to act for: whose it is. Such a step has no `target`. */
  needs?: GuideNeed;
}

export interface GuideResponse {
  view: GuideView;
  /** The guide's steps; empty while the guide is put away, unless asked for. */
  steps: GuideStep[];
}

/** One change to the guide. There is none that marks a step done: only facts do. */
export type GuidePatch = { view: GuideView } | { skip: GuideStepId };

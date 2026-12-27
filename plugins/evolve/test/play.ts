/**
 * What the tests of Self-Evolution Mode share: the usual task and scripts, and how a report is read.
 * A cast plays the subagents (stage.ts), so each test says only how good the answers are.
 */
import { afterEach, beforeEach } from "vitest";
import { type Chat, type Script, Stage } from "./stage";

export const TASK = "A customer sends three items back. What do we refund?";
export const SKILL = "skills/refund-dates/SKILL.md";
/** The first result is worth 67 points, the first round makes it 83, and the lesson helps. */
export const BETTER: Script = { first: 8, rounds: [12], with: 12 };
/** Nothing comes of any round. */
export const STUCK: Script = { first: 8, rounds: [8] };

// A run is some hundred short processes, which a busy machine starts slowly and Windows slower still.
export const SLOW = { testTimeout: process.platform === "win32" ? 300_000 : 90_000 };

export let stage: Stage;
/** Gives every test of a file an Agent of its own; see `Stage` for what `scored` means. */
export function onStage({ scored = false } = {}) {
  beforeEach(() => void (stage = new Stage(scored)));
  afterEach(() => stage.dispose());
}

/** Another Agent on another machine, for a case that compares two runs. */
export function elsewhere<T>(play: (chat: Chat) => T): T {
  const other = new Stage(stage.scored);
  try {
    return play(other.session());
  } finally {
    other.dispose();
  }
}

/** One attribute of the card, as the page that draws it reads it; the newest where there are two. */
export const prop = (report: string, name: string) => {
  const found = [...report.matchAll(new RegExp(`^  ${name}=(.*)$`, "gm"))].at(-1)?.[1];
  if (found === undefined) return undefined;
  return JSON.parse(found.startsWith("{") ? found.slice(1, -1) : found);
};
/** The report's buttons by the label a reader of that language sees, with what each one sends. */
export const buttonsOf = (report: string, lang: "en" | "zh"): Record<string, string> =>
  Object.fromEntries(
    [...report.matchAll(/^<Button label=\{(.*?)\} send="([^"]+)"/gm)].map(([, label, send]) => [
      JSON.parse(label!)[lang],
      send,
    ]),
  );
export const buttons = (report: string) => Object.keys(buttonsOf(report, "en"));
export const sends = (report: string, label: string, lang: "en" | "zh" = "en") =>
  buttonsOf(report, lang)[label]!;
export const row = (report: string, name: string) =>
  prop(report, "scores").find((r: { name: string }) => r.name === name);
/** How many situations each version of the card handles, and of how many. */
export const situations = (report: string): { passed: (number | null)[]; total: number } =>
  prop(report, "situations");
export const total = (report: string): number[] => row(report, "Total").values;
/** What each row of the card's chart says its points come from. */
export const marks = (report: string) =>
  Object.fromEntries(
    prop(report, "scores").map((r: Record<string, unknown>) => [
      r.name,
      ["measured", "judged"].filter((mark) => r[mark] === true).join(),
    ]),
  );

/** What the report says in front of its card, and what it folds away behind it. */
export const above = (report: string): string =>
  report.slice(0, report.indexOf("<Evolution")).split("\n\n").slice(-2, -1).join().trim();
export const details = (report: string): string =>
  /<Details title=[^\n]*>\n([^]*?)<\/Details>/.exec(report)?.[1] ?? "";

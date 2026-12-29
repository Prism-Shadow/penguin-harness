/**
 * The round navigator's label for one Trace round: the line the user opened it with.
 *
 * The first non-empty line of the starting user text, after the harness's marker blocks
 * (`[use_skills]`, `[handoff_from]`, …) are stripped and attachment marker lines skipped,
 * whitespace collapsed, cut at {@link PROMPT_LABEL_MAX} characters. The view truncates it again
 * to its row; the cap only bounds what the analysis response carries per round.
 *
 * The default prompts have an Agent open a subagent's prompt with `Caller agent: <id>`. That says
 * who asked, not what, so the label starts behind it.
 *
 * Not the Session title fallback (`fallbackTitle`): that one cuts to a title's length and strips
 * punctuation a title should not lead with, while a navigator row wants the line as typed.
 */
import {
  matchAttachedFileLine,
  matchAttachedImageLine,
  stripConversationMarkers,
} from "@prismshadow/amsp/markers";

/** Characters kept, counted by code point so a surrogate pair is never split. */
const PROMPT_LABEL_MAX = 120;

const CALLER = /^caller agent:\s*[`<]?[\w-]+[`>]?[\s.,;:。，；：]*/i;

/**
 * The lines a round's label is read from, in order: marker blocks stripped, attachment lines and
 * the caller of a subagent's prompt skipped, whitespace collapsed, empty lines dropped.
 */
function promptLines(text: string): string[] {
  const lines: string[] = [];
  let first = true;
  for (const raw of stripConversationMarkers(text).split("\n")) {
    const line = raw.trim();
    if (line.length === 0) continue;
    if (matchAttachedImageLine(line) !== null || matchAttachedFileLine(line) !== null) continue;
    const own = first ? line.replace(CALLER, "") : line;
    first = false;
    if (own.length > 0) lines.push(own.replace(/\s+/g, " "));
  }
  return lines;
}

/** `text` cut at {@link PROMPT_LABEL_MAX} code points. */
const capped = (text: string): string => Array.from(text).slice(0, PROMPT_LABEL_MAX).join("");

/** The label for a round whose starting user text is `text`; null when no line is left. */
export function promptLabel(text: string): string | null {
  const first = promptLines(text)[0];
  return first === undefined ? null : capped(first);
}

/**
 * The labels for a file's rounds, one per starting user text (null for a round with none), told
 * apart: rounds whose labels would be equal (an optimizer's evaluator requests, which share
 * their opening sentence and differ in a `case_id:` line under it) each lead with the first line
 * where their prompts differ, then ` · ` and the shared line. Prompts equal line for line keep
 * the shared label: there is nothing to tell them apart by.
 */
export function distinctPromptLabels(texts: readonly (string | null)[]): (string | null)[] {
  const lines = texts.map((t) => (t === null ? [] : promptLines(t)));
  const labels = lines.map((l) => (l[0] === undefined ? null : capped(l[0])));
  const groups = new Map<string, number[]>();
  labels.forEach((label, i) => {
    if (label === null) return;
    const group = groups.get(label);
    if (group === undefined) groups.set(label, [i]);
    else group.push(i);
  });
  for (const [label, members] of groups) {
    if (members.length < 2) continue;
    const longest = Math.max(...members.map((i) => lines[i]!.length));
    let k = 1;
    while (k < longest && new Set(members.map((i) => lines[i]![k] ?? "")).size === 1) k++;
    if (k >= longest) continue;
    for (const i of members) {
      const own = lines[i]![k];
      if (own !== undefined) labels[i] = capped(`${own} · ${label}`);
    }
  }
  return labels;
}

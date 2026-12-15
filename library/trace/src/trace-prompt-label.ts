/**
 * The round navigator's label for one Trace round: the line the user opened it with.
 *
 * The first non-empty line of the starting user text, after the harness's marker blocks
 * (`[use_skills]`, `[handoff_from]`, …) are stripped and attachment marker lines skipped,
 * whitespace collapsed, cut at {@link PROMPT_LABEL_MAX} characters. The view truncates it again
 * to its row; the cap only bounds what the analysis response carries per round.
 *
 * A subagent's prompt opens with the caller's id (`Caller agent: <id>`, as the default
 * configuration asks a delegating agent to write it); that line names who asked, not what, so it is
 * skipped and the delegated task labels the round.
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

/**
 * The caller line a subagent's prompt opens with (`Caller agent: default_agent`), and whatever
 * follows the id on the same line.
 */
const CALLER_LINE = /^caller agent:\s*\S+?[.,;:]?(?:\s+(.*))?$/i;

/**
 * A line with its inline Markdown read as text: code spans keep their content and lose their
 * backticks, emphasis and strike markers go, a link or image keeps its text, and a heading or
 * quote marker at the start goes. Inside a code span nothing else is touched (`**kwargs` stays).
 */
export function stripInlineMarkdown(line: string): string {
  const prose = (part: string): string =>
    part
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
      .replace(/(^|[^\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])/g, "$1$2")
      .replace(/(^|[^\w])_(?=\S)([^_]+?)(?<=\S)_(?!\w)/g, "$1$2")
      .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "$1");
  let out = "";
  let rest = line.replace(/^(?:#{1,6}|>)\s+/, "");
  for (;;) {
    const code = /(`+)(.+?)\1/.exec(rest);
    if (code === null) return out + prose(rest);
    out += prose(rest.slice(0, code.index)) + code[2]!.trim();
    rest = rest.slice(code.index + code[0].length);
  }
}

/**
 * The lines a round's label is read from, in order: marker blocks stripped, attachment lines and
 * a subagent's caller line (or its id, when the task follows it) skipped, inline Markdown read
 * as text, whitespace collapsed, empty lines dropped.
 */
function promptLines(text: string): string[] {
  const lines: string[] = [];
  let first = true;
  for (const raw of stripConversationMarkers(text).split("\n")) {
    const line = raw.trim();
    if (line.length === 0) continue;
    if (matchAttachedImageLine(line) !== null || matchAttachedFileLine(line) !== null) continue;
    const caller = first ? CALLER_LINE.exec(line) : null;
    const rest = caller === null ? line : (caller[1] ?? "").trim();
    if (rest.length === 0) continue;
    const plain = stripInlineMarkdown(rest).replace(/\s+/g, " ").trim();
    if (plain.length === 0) continue;
    lines.push(plain);
    first = false;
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

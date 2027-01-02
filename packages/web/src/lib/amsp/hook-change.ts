/**
 * What a stop hook says its background agent changed in the way the Agent works, read off the
 * answer's `output`: `hooks_changed`, what each hook it wrote does (one a line), and
 * `every_rounds` with `every_rounds_before`, how often it looks at the conversation. The words
 * around them are the page's, in the user's language.
 */
export interface HookChange {
  /** What each changed hook does, as its author put it, without the closing full stop. */
  hooks: string[];
  /** After how many messages of the user it looks, 0 = only after a compaction. */
  every?: { now: number; before: number };
}

/** Each line of a text a hook gave, without the closing full stop. */
const linesOf = (text: unknown): string[] =>
  typeof text === "string"
    ? text
        .split("\n")
        .map((line) => line.trim().replace(/[.。]$/, ""))
        .filter(Boolean)
    : [];

/** What a background agent put into the Agent's Memory: `remembered`, one a line. */
export interface Remembered {
  remembered: string[];
}

export function rememberedOf(output: Record<string, unknown> | undefined): Remembered | null {
  const remembered = linesOf(output?.remembered);
  return remembered.length > 0 ? { remembered } : null;
}

export function hookChangeOf(output: Record<string, unknown> | undefined): HookChange | null {
  const { hooks_changed: hooks, every_rounds: now, every_rounds_before: before } = output ?? {};
  const change: HookChange = {
    hooks: linesOf(hooks),
    ...(typeof now === "number" && typeof before === "number" ? { every: { now, before } } : {}),
  };
  return change.hooks.length > 0 || change.every ? change : null;
}

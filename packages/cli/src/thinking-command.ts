/**
 * Thinking-level control (pure logic, shared by chat's `/thinking`, the `--thinking`
 * startup flag on run/chat, and unit tests).
 *
 * The accepted levels are core's DEFAULT_CHAT_THINKING_LEVELS, all six ("none" included). A
 * model distinguishes only some of them: bare `/thinking` lists the conversation's model's own
 * levels where the server reports them, and a level the model does not list is accepted as it
 * is (the request carries it unchanged) with a line naming the level it applies as there.
 *
 * Semantics (aligned with the web active-session picker; the thinking level is the
 * SOFT-limited runtime parameter):
 * - `--thinking <level>` pins the Session (a PATCH on it, so spawned subagent sessions
 *   follow it too). Core applies the pin from the Session's next LLM request, and every
 *   context opened from then on defaults to it.
 * - `/thinking <level>` re-pins the Session the same way; the reply advises `/compact`
 *   first, because a mid-context change invalidates the provider's cached context. It
 *   never writes back to the Agent config.
 * - `/thinking` bare shows the Session's pinned level, else the Agent's configured level.
 */
import { DEFAULT_CHAT_THINKING_LEVELS } from "@prismshadow/penguin-core";
import type { DefaultChatThinkingLevel, ThinkingLevelName } from "@prismshadow/penguin-core";
import type { Messages } from "@prismshadow/penguin-server/cli";

/** Parses one level token (trimmed, case-insensitive); null when it is not a selectable level. */
export function parseThinkingLevel(text: string): DefaultChatThinkingLevel | null {
  const v = text.trim().toLowerCase();
  return (DEFAULT_CHAT_THINKING_LEVELS as readonly string[]).includes(v)
    ? (v as DefaultChatThinkingLevel)
    : null;
}

export type ThinkingCommandResult =
  /** `level` null = bare `/thinking`: show the current level. */
  { ok: true; level: DefaultChatThinkingLevel | null } | { ok: false; value: string };

/** Parses a full `/thinking…` chat line (the caller has already matched the `/thinking` prefix). */
export function parseThinkingCommand(line: string): ThinkingCommandResult {
  const rest = line.trim().slice("/thinking".length).trim();
  if (rest === "") return { ok: true, level: null };
  const level = parseThinkingLevel(rest);
  if (level === null) return { ok: false, value: rest };
  return { ok: true, level };
}

/**
 * Resolve the `--thinking` startup flag: absent -> undefined (follow the config chain);
 * print a message and exit if the value is invalid (same contract as resolveApprovalMode).
 */
export function resolveThinkingLevel(
  thinking: string | undefined,
  t: Messages,
): DefaultChatThinkingLevel | undefined {
  if (thinking === undefined) return undefined;
  const level = parseThinkingLevel(thinking);
  if (level !== null) return level;
  process.stderr.write(`${t.thinkingInvalid(thinking)}\n`);
  process.exit(1);
}

/** A model row's thinking levels as GET models reports them (`ModelInfo.thinking`, a structural subset). */
export interface ModelThinkingFacts {
  levels: readonly string[];
  appliesAs: Readonly<Partial<Record<string, string>>>;
  /** `none` is the model's least effort, not thinking off. */
  noneIsMinimal?: boolean;
}

/** Whether `level` on this model is a `none` that does not turn thinking off. */
export function minimalNone(thinking: ModelThinkingFacts | undefined, level: string): boolean {
  return (
    thinking?.noneIsMinimal === true &&
    (thinking.appliesAs[level] ?? level) === "none" &&
    thinking.levels.includes("none")
  );
}

/** The levels `/thinking` offers on a model: its own where it has two or more, else undefined (every level). */
export function thinkingChoices(
  thinking: ModelThinkingFacts | undefined,
): readonly string[] | undefined {
  return thinking !== undefined && thinking.levels.length >= 2 ? thinking.levels : undefined;
}

/** The level `level` applies as on a model that does not list it; undefined where it lists it, or says nothing. */
export function appliedOnModel(
  thinking: ModelThinkingFacts | undefined,
  level: string,
): string | undefined {
  if (thinking === undefined || thinking.levels.includes(level)) return undefined;
  const applied = thinking.appliesAs[level];
  return applied !== undefined && applied !== level ? applied : undefined;
}

/** The slices of Agent the fallback chain reads (structurally satisfied by core's Agent; keeps test doubles small). */
export interface ThinkingConfigSource {
  state: { systemConfig: { model?: { thinking_level?: ThinkingLevelName } } };
  projectConfig: { default_chat?: { thinking_level?: DefaultChatThinkingLevel } };
}

/**
 * The level a Session created without an explicit `thinkingLevel` runs at — the SAME chain
 * core resolves at Session creation (core/src/agent.ts `configuredThinkingLevel`, the single
 * rule; the web draft picker mirrors it too in the model-picker feature's thinking-level.ts — keep the
 * sites in sync): the Agent's explicit `model.thinking_level` > the Project's
 * `default_chat.thinking_level` > the model's own default, which core reads from MMSP (left to
 * it: undefined here). Every Agent is written with a level, so the last rung answers only for a
 * config edited by hand. Used only for DISPLAY (`/thinking` with no argument); runs without an
 * override simply omit the parameter so core's own resolution, which pins the level on the
 * Session it creates, stays authoritative.
 */
export function configuredThinkingLevel(
  agent: ThinkingConfigSource,
): ThinkingLevelName | undefined {
  return (
    agent.state.systemConfig.model?.thinking_level ??
    agent.projectConfig.default_chat?.thinking_level
  );
}

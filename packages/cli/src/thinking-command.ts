/**
 * Thinking-level control (pure logic, shared by chat's `/thinking`, the `--thinking`
 * startup flag on run/chat, and unit tests).
 *
 * All canonical `THINKING_LEVEL_NAMES` (`none`, `low`, `medium`, `high`, `xhigh`, `max`) are
 * syntactically valid tokens; per-model availability is enforced against the active model's
 * `thinkingLevels` capability list, and `/thinking default` (or `/thinking unset`) clears a
 * Session pin back to unpinned inheritance.
 */
import { THINKING_LEVEL_NAMES, clampThinkingLevel, updatedModel } from "@prismshadow/penguin-core";
import type {
  AmspRecord,
  DefaultChatThinkingLevel,
  ThinkingLevelName,
} from "@prismshadow/penguin-core";
import type { Messages } from "@prismshadow/penguin-server/cli";

const UNSET_TOKENS = new Set(["default", "unset"]);

/** Parses one concrete level token (trimmed, case-insensitive); null when not in `THINKING_LEVEL_NAMES`. */
export function parseThinkingLevel(text: string): ThinkingLevelName | null {
  const v = text.trim().toLowerCase();
  return (THINKING_LEVEL_NAMES as readonly string[]).includes(v) ? (v as ThinkingLevelName) : null;
}

export type ThinkingCommandResult =
  /** `level` null = bare `/thinking`; `"default"` = `/thinking default` or `/thinking unset`; else a concrete tier. */
  { ok: true; level: ThinkingLevelName | "default" | null } | { ok: false; value: string };

/** Parses a full `/thinking…` chat line (the caller has already matched the `/thinking` prefix). */
export function parseThinkingCommand(line: string): ThinkingCommandResult {
  const rest = line.trim().slice("/thinking".length).trim();
  if (rest === "") return { ok: true, level: null };
  const lower = rest.toLowerCase();
  if (UNSET_TOKENS.has(lower)) return { ok: true, level: "default" };
  const level = parseThinkingLevel(rest);
  if (level === null) return { ok: false, value: rest };
  return { ok: true, level };
}

/**
 * Resolve the `--thinking` startup flag: absent -> undefined (follow the config chain);
 * print a message and exit if the value is not a canonical thinking level.
 */
export function resolveThinkingLevel(
  thinking: string | undefined,
  t: Messages,
): ThinkingLevelName | undefined {
  if (thinking === undefined) return undefined;
  const level = parseThinkingLevel(thinking);
  if (level !== null) return level;
  process.stderr.write(`${t.thinkingInvalid(thinking)}\n`);
  process.exit(1);
}

/** The slices of Agent the fallback chain reads (structurally satisfied by core's Agent; keeps test doubles small). */
export interface ThinkingConfigSource {
  state: { systemConfig: { model?: { thinking_level?: ThinkingLevelName } } };
  projectConfig: { default_chat?: { thinking_level?: DefaultChatThinkingLevel } };
}

/**
 * Single-pass unpinned config resolution (`Agent model.thinking_level -> Project [default_chat].thinking_level`),
 * optionally clamped once against `supported`. Returns `undefined` when neither tier sets a level or
 * clamping yields `undefined` (never synthesizing a `"medium"` fallback).
 */
export function configuredThinkingLevel(
  agent: ThinkingConfigSource,
  supported?: readonly ThinkingLevelName[],
): ThinkingLevelName | undefined {
  const configured =
    agent.state.systemConfig.model?.thinking_level ??
    agent.projectConfig.default_chat?.thinking_level;
  return clampThinkingLevel(configured, supported);
}

/**
 * Whether the open main-session context holds prior model requests or uncompacted turns whose
 * upstream prefix cache would diverge on a mid-context thinking change. Resets after a completed
 * compaction or closing model switch (`compaction_end` / `session_update`).
 */
export function contextHasPriorHistory(messages: readonly AmspRecord[]): boolean {
  let hasHistory = false;
  for (const record of messages) {
    if (record.origin && record.origin.length > 0) continue;
    if (updatedModel(record) !== undefined) {
      hasHistory = false;
      continue;
    }
    const payload = record.payload as { type?: string; status?: string; role?: string };
    if (record.type === "event_msg" && payload.type === "compaction_end") {
      if (payload.status === "completed") hasHistory = false;
      continue;
    }
    if (record.type === "event_msg" && payload.type === "request_begin") {
      hasHistory = true;
      continue;
    }
    if (
      record.type === "model_msg" &&
      ((payload.type === "text" && payload.role !== "user") ||
        payload.type === "thinking" ||
        payload.type === "tool_call")
    ) {
      hasHistory = true;
    }
  }
  return hasHistory;
}

/**
 * UI-neutral slash command parsing, `/thinking` model-detail formatting, and plugin composer-mode
 * resolution for interactive chats.
 *
 * Reuses the existing single-command parsers (`goal-command.ts`, `thinking-command.ts`,
 * `switch-model-command.ts`, `composer-mode-command.ts`) so every interactive frontend shares
 * identical command syntax and semantics.
 */
import type { Messages, ServerClient } from "@prismshadow/penguin-server/cli";
import { composerModeCommand } from "../composer-mode-command.js";
import { parseGoalCommand, type GoalCommandResult } from "../goal-command.js";
import { parseSwitchModelCommand, type SwitchModelCommandResult } from "../switch-model-command.js";
import {
  appliedOnModel,
  parseThinkingCommand,
  thinkingChoices,
  type ModelThinkingFacts,
  type ThinkingCommandResult,
} from "../thinking-command.js";
import type { ThinkingModelDetails, ThinkingOutcome } from "./types.js";

export type ParsedSlashCommand =
  | { kind: "exit" }
  | { kind: "thinking"; result: ThinkingCommandResult }
  | { kind: "switch-model"; result: SwitchModelCommandResult }
  | { kind: "verbose" }
  | { kind: "compact" }
  | { kind: "clear" }
  | { kind: "goal"; result: GoalCommandResult };

/** Whether a trimmed input line requests exiting the interactive session. */
export function isExitCommand(text: string): boolean {
  return text === "/exit" || text === "/quit";
}

/**
 * Classifies a trimmed interactive input line as one of the built-in slash commands, or null
 * when it is an ordinary message (or a candidate plugin composer-mode command).
 */
export function parseSlashCommand(text: string): ParsedSlashCommand | null {
  if (isExitCommand(text)) return { kind: "exit" };
  if (text === "/thinking" || text.startsWith("/thinking ")) {
    return { kind: "thinking", result: parseThinkingCommand(text) };
  }
  if (text === "/switch-model" || text.startsWith("/switch-model ")) {
    return { kind: "switch-model", result: parseSwitchModelCommand(text) };
  }
  if (text === "/verbose") return { kind: "verbose" };
  if (text === "/compact") return { kind: "compact" };
  if (text === "/clear") return { kind: "clear" };
  if (text === "/goal" || text.startsWith("/goal:") || text.startsWith("/goal ")) {
    return { kind: "goal", result: parseGoalCommand(text) };
  }
  return null;
}

/**
 * The control a line names, as typed (`/compact`, `/goal`), or null for text meant for the model:
 * a path, an unknown command, an ordinary message. A client carries a control out or refuses it,
 * and never sends it as steering.
 */
export function controlName(text: string): string | null {
  if (parseSlashCommand(text) === null) return null;
  return /^\/[a-z-]+/.exec(text)?.[0] ?? null;
}

export type ComposerModeResolution =
  | { matched: false }
  | { matched: true; name: string; command: string; enabled: boolean; body: string };

/**
 * Resolves an installed plugin composer mode command against the server and updates
 * `activeModes` in place: a bare `/<mode>` toggles the mode; `/<mode> <body>` enables it and
 * hands `body` back to be sent with the active prompt hooks.
 */
export async function resolveComposerMode(
  client: ServerClient,
  projectId: string,
  agentId: string,
  text: string,
  activeModes: Set<string>,
): Promise<ComposerModeResolution> {
  const mode = await composerModeCommand(client, projectId, agentId, text);
  if (!mode) return { matched: false };
  const enabled = mode.body.length > 0 || !activeModes.has(mode.name);
  if (enabled) activeModes.add(mode.name);
  else activeModes.delete(mode.name);
  return { matched: true, name: mode.name, command: mode.command, enabled, body: mode.body };
}

/**
 * Derives optional model-specific `/thinking` metadata (distinct choices and localized applied-as
 * note) from the model's reported thinking facts, omitting absent keys.
 */
export function resolveThinkingModelDetails(
  thinking: ModelThinkingFacts | undefined,
  level: string,
  t: Messages,
): ThinkingModelDetails {
  const choices = thinkingChoices(thinking);
  const appliedAs = appliedOnModel(thinking, level);
  return {
    ...(choices !== undefined ? { choices } : {}),
    ...(appliedAs !== undefined ? { appliedNote: t.thinkingApplied(level, appliedAs) } : {}),
  };
}

/**
 * Formats a `ThinkingOutcome` into localized display lines (without trailing newlines),
 * preserving model-specific choices, default-choices fallback, and applied-as notes across
 * `current`, `held`, and `pinned` paths.
 */
export function formatThinkingOutcome(outcome: ThinkingOutcome, t: Messages): string[] {
  let line: string;
  switch (outcome.kind) {
    case "invalid":
      return [t.error(t.thinkingInvalid(outcome.value))];
    case "error":
      return [t.error(outcome.message)];
    case "current":
      line =
        outcome.choices !== undefined
          ? t.thinkingCurrent(outcome.label, outcome.choices)
          : t.thinkingCurrent(outcome.label);
      break;
    case "held":
      line = t.thinkingHeld(outcome.level);
      break;
    case "pinned":
      line = t.thinkingSet(outcome.level);
      break;
  }
  return outcome.appliedNote !== undefined ? [line, outcome.appliedNote] : [line];
}

/**
 * TUI slash command parsing and autocomplete descriptors.
 *
 * Extends the shared UI-neutral `parseSlashCommand` (`../interactive/slash-commands.ts`) with
 * TUI picker commands (`/model`, `/agent`, `/resume`, `/help`) while preserving exact semantics
 * for every shared command (`/thinking`, `/switch-model`, `/compact`, `/clear`, `/verbose`,
 * `/goal`, `/exit`, `/quit`, and dynamically discovered plugin composer modes).
 */
import { DEFAULT_CHAT_THINKING_LEVELS } from "@prismshadow/penguin-core";
import { parseSlashCommand, type ParsedSlashCommand } from "../interactive/slash-commands.js";
import { parseSwitchModelCommand, type SwitchModelCommandResult } from "../switch-model-command.js";
import type { TuiCopy } from "./copy.js";
import type { CompletionOption, ModelChoice, ScreenSlashCommand } from "./screen/types.js";

export type TuiSlashCommand =
  | ParsedSlashCommand
  | { readonly kind: "model"; readonly result: SwitchModelCommandResult }
  | { readonly kind: "agent"; readonly agentId: string | null }
  | { readonly kind: "resume"; readonly sessionRef: string | null }
  | { readonly kind: "help" };

/**
 * Classifies trimmed user input into a TUI or shared slash command, or null when it should be
 * treated as a plugin composer-mode candidate or ordinary message.
 */
export function parseTuiSlashCommand(text: string): TuiSlashCommand | null {
  const shared = parseSlashCommand(text);
  if (shared !== null) return shared;

  if (text === "/model" || text.startsWith("/model ")) {
    const rest = text.slice("/model".length).trim();
    if (rest.length === 0) return { kind: "model", result: { ok: true, target: null } };
    return { kind: "model", result: parseSwitchModelCommand(`/switch-model ${rest}`) };
  }
  if (text === "/agent" || text.startsWith("/agent ")) {
    const arg = text.slice("/agent".length).trim();
    return { kind: "agent", agentId: arg.length > 0 ? arg : null };
  }
  if (text === "/resume" || text.startsWith("/resume ")) {
    const arg = text.slice("/resume".length).trim();
    return { kind: "resume", sessionRef: arg.length > 0 ? arg : null };
  }
  if (text === "/help") {
    return { kind: "help" };
  }
  return null;
}

/** Installed plugin composer mode surfaced in `/` completion. */
export interface PluginModeDescriptor {
  readonly name: string;
  readonly command: string;
  readonly description?: string;
}

export interface BuildTuiCommandsOptions {
  readonly copy: TuiCopy;
  readonly getModels: () => readonly ModelChoice[];
  readonly pluginModes?: readonly PluginModeDescriptor[];
}

function modelArgumentCompletions(
  models: readonly ModelChoice[],
  prefix: string,
): CompletionOption[] | null {
  if (models.length === 0) return null;
  const query = prefix.trim().toLowerCase();
  const matched = models
    .filter((m) => m.available !== false)
    .filter((m) => {
      if (!query) return true;
      return (
        m.provider.toLowerCase().includes(query) ||
        m.modelId.toLowerCase().includes(query) ||
        `${m.provider} ${m.modelId}`.toLowerCase().includes(query)
      );
    });
  if (matched.length === 0) return null;
  return matched.map((m) => ({
    value: `${m.provider} ${m.modelId}`,
    label: `${m.provider} ${m.modelId}`,
    ...(m.current ? { description: "current" } : {}),
  }));
}

/** Builds the `/` autocomplete catalog for `PenguinTuiScreen`. */
export function buildTuiSlashCommands(opts: BuildTuiCommandsOptions): ScreenSlashCommand[] {
  const { copy, getModels, pluginModes = [] } = opts;

  const modelCompletions = (prefix: string): CompletionOption[] | null =>
    modelArgumentCompletions(getModels(), prefix);

  const thinkingCompletions = (prefix: string): CompletionOption[] | null => {
    const query = prefix.trim().toLowerCase();
    const matched = DEFAULT_CHAT_THINKING_LEVELS.filter((level) =>
      query ? level.startsWith(query) : true,
    );
    return matched.length > 0 ? matched.map((level) => ({ value: level, label: level })) : null;
  };

  const builtins: ScreenSlashCommand[] = [
    {
      name: "model",
      description: copy.commands.modelDesc,
      argumentHint: "[provider model_id]",
      getArgumentCompletions: modelCompletions,
    },
    {
      name: "switch-model",
      description: copy.commands.switchModelDesc,
      argumentHint: "<provider> <model_id>",
      getArgumentCompletions: modelCompletions,
    },
    {
      name: "thinking",
      description: copy.commands.thinkingDesc,
      argumentHint: `[${DEFAULT_CHAT_THINKING_LEVELS.join("|")}]`,
      getArgumentCompletions: thinkingCompletions,
    },
    {
      name: "agent",
      description: copy.commands.agentDesc,
      argumentHint: "[agent_id]",
    },
    {
      name: "resume",
      description: copy.commands.resumeDesc,
      argumentHint: "[session_id]",
    },
    {
      name: "compact",
      description: copy.commands.compactDesc,
    },
    {
      name: "clear",
      description: copy.commands.clearDesc,
    },
    {
      name: "verbose",
      description: copy.commands.verboseDesc,
    },
    {
      name: "goal",
      description: copy.commands.goalDesc,
      argumentHint: "[:budget] <objective>",
    },
    {
      name: "help",
      description: copy.commands.helpDesc,
    },
    {
      name: "exit",
      description: copy.commands.exitDesc,
    },
    {
      name: "quit",
      description: copy.commands.exitDesc,
    },
  ];

  const seen = new Set(builtins.map((c) => c.name));
  for (const mode of pluginModes) {
    if (seen.has(mode.command)) continue;
    seen.add(mode.command);
    builtins.push({
      name: mode.command,
      description: mode.description || copy.commands.pluginModeDesc,
    });
  }

  return builtins;
}

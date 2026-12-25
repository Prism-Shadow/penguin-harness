/**
 * TUI slash command parsing and autocomplete descriptors.
 *
 * Extends the shared UI-neutral `parseSlashCommand` (`../interactive/slash-commands.ts`) with
 * TUI picker and management commands (`/model`, `/login`, `/logout`, `/default`, `/settings`,
 * `/session`, `/agent`, `/resume`, `/new`, `/help`, `/hotkeys`) while preserving exact semantics
 * for every shared command (`/thinking`, `/switch-model`, `/compact`, `/clear`, `/verbose`,
 * `/goal`, `/exit`, `/quit`, and dynamically discovered plugin composer modes).
 */
import { fuzzyFilter } from "@earendil-works/pi-tui";
import {
  DEFAULT_CHAT_THINKING_LEVELS,
  type DefaultChatThinkingLevel,
} from "@prismshadow/penguin-core";
import {
  parseSlashCommand,
  type ParsedSlashCommand,
} from "@prismshadow/penguin-cli-runtime/interactive/slash-commands";
import type { SwitchModelCommandResult } from "@prismshadow/penguin-cli-runtime/switch-model-command";
import type { TuiCopy } from "./copy.js";
import {
  APPROVAL_MODES,
  parsePermissionsCommand,
  type PermissionsCommandResult,
} from "./permissions.js";
import {
  parseLoginCommand,
  parseReloadCommand,
  parseSessionActionCommand,
  type LoginCommandResult,
  type ParsedSessionActionCommand,
} from "./pi-commands.js";
import type { CompletionOption, ModelChoice, ScreenSlashCommand } from "./screen/types.js";
import { parseTasksCommand } from "./tasks.js";

export type TuiSlashCommand =
  | ParsedSlashCommand
  | ParsedSessionActionCommand
  | { readonly kind: "model"; readonly result: SwitchModelCommandResult }
  | { readonly kind: "scoped-models"; readonly action: "open" | "reset" | "invalid" }
  | { readonly kind: "login"; readonly result: LoginCommandResult }
  | { readonly kind: "logout" }
  | { readonly kind: "default"; readonly result: SwitchModelCommandResult }
  | { readonly kind: "settings" }
  | { readonly kind: "permissions"; readonly result: PermissionsCommandResult }
  | { readonly kind: "tasks" }
  | { readonly kind: "session" }
  | { readonly kind: "reload" }
  | { readonly kind: "agent"; readonly agentId: string | null }
  | { readonly kind: "resume"; readonly sessionRef: string | null }
  | { readonly kind: "help" };

const SCOPED_MODELS_RESET_ARGS: readonly string[] = ["reset", "clear", "all"];

/**
 * Parses model target arguments accepted by TUI commands (`/model`, `/login`, `/default`):
 * - empty -> `{ ok: true, target: null }`
 * - `<provider> <model_id>` (two whitespace-separated tokens, matching `/switch-model`)
 * - `<provider>/<model_id>` (single token split on the first `/`, preserving gateway ids such as
 *   `openrouter/anthropic/claude-opus-5`)
 */
export function parseModelTargetArgs(rest: string): SwitchModelCommandResult {
  const trimmed = rest.trim();
  if (trimmed.length === 0) return { ok: true, target: null };
  const tokens = trimmed.split(/\s+/);
  if (tokens.length === 2) {
    return { ok: true, target: { provider: tokens[0]!, modelId: tokens[1]! } };
  }
  if (tokens.length === 1) {
    const token = tokens[0]!;
    const slash = token.indexOf("/");
    if (slash > 0 && slash < token.length - 1) {
      return {
        ok: true,
        target: { provider: token.slice(0, slash), modelId: token.slice(slash + 1) },
      };
    }
  }
  return { ok: false };
}

/**
 * Classifies trimmed user input into a TUI or shared slash command, or null when it should be
 * treated as a plugin composer-mode candidate or ordinary message.
 */
export function parseTuiSlashCommand(text: string): TuiSlashCommand | null {
  const trimmed = text.trim();
  const shared = parseSlashCommand(trimmed);
  if (shared !== null) return shared;

  if (trimmed === "/model" || (trimmed.startsWith("/model") && /^\s/.test(trimmed.slice(6)))) {
    return { kind: "model", result: parseModelTargetArgs(trimmed.slice("/model".length)) };
  }
  if (trimmed === "/scoped-models" || trimmed.startsWith("/scoped-models ")) {
    const arg = trimmed.slice("/scoped-models".length).trim().toLowerCase();
    if (arg.length === 0) return { kind: "scoped-models", action: "open" };
    if (SCOPED_MODELS_RESET_ARGS.includes(arg)) {
      return { kind: "scoped-models", action: "reset" };
    }
    return { kind: "scoped-models", action: "invalid" };
  }
  const login = parseLoginCommand(trimmed);
  if (login !== null) return login;
  if (trimmed === "/logout") {
    return { kind: "logout" };
  }
  if (trimmed === "/default" || trimmed.startsWith("/default ")) {
    return { kind: "default", result: parseModelTargetArgs(trimmed.slice("/default".length)) };
  }
  if (trimmed === "/settings") {
    return { kind: "settings" };
  }
  const permissions = parsePermissionsCommand(trimmed);
  if (permissions !== null) return permissions;
  const tasks = parseTasksCommand(trimmed);
  if (tasks !== null) return tasks;
  if (trimmed === "/session") {
    return { kind: "session" };
  }
  const reload = parseReloadCommand(trimmed);
  if (reload !== null) return reload;
  const sessionAction = parseSessionActionCommand(trimmed);
  if (sessionAction !== null) return sessionAction;
  if (trimmed === "/agent" || trimmed.startsWith("/agent ")) {
    const arg = trimmed.slice("/agent".length).trim();
    return { kind: "agent", agentId: arg.length > 0 ? arg : null };
  }
  if (trimmed === "/resume" || trimmed.startsWith("/resume ")) {
    const arg = trimmed.slice("/resume".length).trim();
    return { kind: "resume", sessionRef: arg.length > 0 ? arg : null };
  }
  if (trimmed === "/new") {
    return { kind: "clear" };
  }
  if (trimmed === "/help" || trimmed === "/hotkeys") {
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
  readonly getThinkingLevels?: () => readonly DefaultChatThinkingLevel[];
  readonly pluginModes?: readonly PluginModeDescriptor[];
}

function rankModelChoices(models: readonly ModelChoice[], query: string): readonly ModelChoice[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return models;

  const normalized = trimmed.replace(/\s+/g, "/");
  const exactTarget: ModelChoice[] = [];
  const exactId: ModelChoice[] = [];
  const prefixMatches: ModelChoice[] = [];
  const rest: ModelChoice[] = [];

  for (const model of models) {
    const id = model.modelId.toLowerCase();
    const target = `${model.provider.toLowerCase()}/${id}`;
    if (target === normalized) exactTarget.push(model);
    else if (id === trimmed) exactId.push(model);
    else if (target.startsWith(normalized) || id.startsWith(trimmed)) prefixMatches.push(model);
    else rest.push(model);
  }

  const fuzzy =
    rest.length > 0 && /[^\s/]/.test(trimmed)
      ? fuzzyFilter(rest, trimmed, (m) =>
          m.label ? `${m.provider} ${m.modelId} ${m.label}` : `${m.provider} ${m.modelId}`,
        )
      : [];
  return [...exactTarget, ...exactId, ...prefixMatches, ...fuzzy];
}

function modelArgumentCompletions(
  models: readonly ModelChoice[],
  prefix: string,
  opts: {
    readonly separator: "/" | " ";
    readonly includeUnavailable?: boolean;
    readonly unavailableLabel?: string;
  },
): CompletionOption[] | null {
  if (models.length === 0) return null;
  const eligible = models.filter((m) => opts.includeUnavailable === true || m.available !== false);
  if (eligible.length === 0) return null;
  const matched = rankModelChoices(eligible, prefix);
  if (matched.length === 0) return null;
  return matched.map((m) => {
    const formatted = `${m.provider}${opts.separator}${m.modelId}`;
    const description =
      m.available === false
        ? (opts.unavailableLabel ?? "unavailable")
        : m.current
          ? "current"
          : undefined;
    return {
      value: formatted,
      label: formatted,
      ...(description !== undefined ? { description } : {}),
    };
  });
}

/** Builds the `/` autocomplete catalog for `PenguinTuiScreen`. */
export function buildTuiSlashCommands(opts: BuildTuiCommandsOptions): ScreenSlashCommand[] {
  const { copy, getModels, pluginModes = [] } = opts;

  const modelSlashCompletions = (prefix: string): CompletionOption[] | null =>
    modelArgumentCompletions(getModels(), prefix, { separator: "/" });

  const allModelsSlashCompletions = (prefix: string): CompletionOption[] | null =>
    modelArgumentCompletions(getModels(), prefix, {
      separator: "/",
      includeUnavailable: true,
      unavailableLabel: copy.pickers.modelUnavailableBadge,
    });

  const switchModelCompletions = (prefix: string): CompletionOption[] | null =>
    modelArgumentCompletions(getModels(), prefix, { separator: " " });

  const scopedModelsCompletions = (prefix: string): CompletionOption[] | null => {
    const query = prefix.trim().toLowerCase();
    const matched = SCOPED_MODELS_RESET_ARGS.filter((arg) =>
      query ? arg.startsWith(query) : arg === "reset",
    );
    return matched.length > 0
      ? matched.map((arg) => ({
          value: arg,
          label: arg,
          description: copy.pickers.scopedResetLabel,
        }))
      : null;
  };

  const getThinkingLevels = opts.getThinkingLevels ?? (() => DEFAULT_CHAT_THINKING_LEVELS);
  const thinkingCompletions = (prefix: string): CompletionOption[] | null => {
    const query = prefix.trim().toLowerCase();
    const matched = getThinkingLevels().filter((level) => (query ? level.startsWith(query) : true));
    return matched.length > 0 ? matched.map((level) => ({ value: level, label: level })) : null;
  };

  const permissionsCompletions = (prefix: string): CompletionOption[] | null => {
    const trimmed = prefix.trim();
    const query = trimmed.toLowerCase();
    const matched = APPROVAL_MODES.filter((mode) => (query ? mode.startsWith(query) : true));
    if (matched.length === 0) return null;
    if (matched.length === 1 && matched[0] === trimmed) return null;
    return matched.map((mode) => ({ value: mode, label: mode }));
  };

  const builtins: ScreenSlashCommand[] = [
    {
      name: "model",
      description: copy.commands.modelDesc,
      argumentHint: "[provider/model_id]",
      getArgumentCompletions: modelSlashCompletions,
    },
    {
      name: "scoped-models",
      description: copy.commands.scopedModelsDesc,
      argumentHint: "[reset]",
      getArgumentCompletions: scopedModelsCompletions,
    },
    {
      name: "login",
      description: copy.commands.loginDesc,
      argumentHint: "[provider/model_id]",
      getArgumentCompletions: allModelsSlashCompletions,
    },
    {
      name: "logout",
      description: copy.commands.logoutDesc,
    },
    {
      name: "default",
      description: copy.commands.defaultDesc,
      argumentHint: "[provider/model_id]",
      getArgumentCompletions: allModelsSlashCompletions,
    },
    {
      name: "settings",
      description: copy.commands.settingsDesc,
    },
    {
      name: "permissions",
      description: copy.commands.permissionsDesc,
      argumentHint: `[${APPROVAL_MODES.join("|")}]`,
      getArgumentCompletions: permissionsCompletions,
    },
    {
      name: "tasks",
      description: copy.commands.tasksDesc,
    },
    {
      name: "session",
      description: copy.commands.sessionDesc,
    },
    {
      name: "switch-model",
      description: copy.commands.switchModelDesc,
      argumentHint: "<provider> <model_id>",
      getArgumentCompletions: switchModelCompletions,
    },
    {
      name: "thinking",
      description: copy.commands.thinkingDesc,
      argumentHint: `[${getThinkingLevels().join("|")}]`,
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
      name: "fork",
      description: copy.commands.forkDesc,
    },
    {
      name: "clone",
      description: copy.commands.cloneDesc,
    },
    {
      name: "tree",
      description: copy.commands.treeDesc,
    },
    {
      name: "copy",
      description: copy.commands.copyDesc,
    },
    {
      name: "name",
      description: copy.commands.nameDesc,
      argumentHint: "[text]",
    },
    {
      name: "export",
      description: copy.commands.exportDesc,
      argumentHint: "[path]",
    },
    {
      name: "reload",
      description: copy.commands.reloadDesc,
    },
    {
      name: "compact",
      description: copy.commands.compactDesc,
    },
    {
      name: "new",
      description: copy.commands.newDesc,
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
      name: "hotkeys",
      description: copy.commands.hotkeysDesc,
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

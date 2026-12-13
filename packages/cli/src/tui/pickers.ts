/**
 * Server data loaders and declarative `PickerOptions` builders for TUI overlays:
 * - model selector (`Ctrl+L` / `/model`)
 * - Agent selector (`/agent`)
 * - Session selector (`/resume`)
 * - Thinking-level selector (`/thinking`)
 * - Installed plugin composer modes for `/` autocomplete
 */
import {
  DEFAULT_CHAT_THINKING_LEVELS,
  type DefaultChatThinkingLevel,
} from "@prismshadow/penguin-core";
import type {
  AgentPluginsInstallResponse,
  PluginLibraryResponse,
} from "@prismshadow/penguin-library-plugin/types";
import {
  shortSessionId,
  type AgentSummary,
  type ModelsResponse,
  type ServerClient,
  type SessionInfo,
} from "@prismshadow/penguin-server/cli";
import { modelReadiness } from "../model-readiness.js";
import type { ModelTarget } from "../switch-model-command.js";
import type { PluginModeDescriptor } from "./commands.js";
import type { TuiCopy } from "./copy.js";
import type { ModelChoice, PickerItem, PickerOptions } from "./screen/types.js";

const enc = encodeURIComponent;

/**
 * Converts a Project's `ModelsResponse` into `ModelChoice[]` for the screen model picker and
 * slash-command completions, marking the active model and any unconfigured-credential models.
 */
export function buildModelChoices(
  models: ModelsResponse | undefined,
  current: ModelTarget | undefined,
  copy: TuiCopy,
): ModelChoice[] {
  if (!models || models.models.length === 0) return [];
  return models.models.map((row) => {
    const target: ModelTarget = { provider: row.provider, modelId: row.modelId };
    const readiness = modelReadiness(models, target);
    const available = readiness.kind === "ready";
    const isCurrent =
      current !== undefined && current.provider === row.provider && current.modelId === row.modelId;
    const reason =
      readiness.kind === "no_key"
        ? readiness.envKey
          ? `${copy.pickers.modelUnavailableNoKey} (${readiness.envKey})`
          : copy.pickers.modelUnavailableNoKey
        : undefined;
    return {
      provider: row.provider,
      modelId: row.modelId,
      label: row.modelId,
      current: isCurrent,
      available,
      ...(reason !== undefined ? { reason } : {}),
    };
  });
}

/** Builds picker options for `/agent`. */
export function buildAgentPickerOptions(
  agents: readonly AgentSummary[],
  currentAgentId: string,
  copy: TuiCopy,
): PickerOptions<AgentSummary> {
  const items: PickerItem<AgentSummary>[] = agents.map((agent) => {
    const trimmedName = agent.name?.trim() ?? "";
    const hasDistinctName = trimmedName.length > 0 && trimmedName !== agent.agentId;
    const label = hasDistinctName ? trimmedName : agent.agentId;
    const description = hasDistinctName ? agent.agentId : undefined;
    const detail = agent.description?.trim() || undefined;
    return {
      id: agent.agentId,
      label,
      value: agent,
      current: agent.agentId === currentAgentId,
      ...(description !== undefined ? { description } : {}),
      ...(detail !== undefined ? { detail } : {}),
      keywords: [agent.agentId, agent.name ?? "", agent.description ?? ""],
    };
  });

  return {
    title: copy.pickers.agentTitle,
    subtitle: copy.pickers.agentSubtitle,
    emptyMessage: copy.pickers.agentEmpty,
    items,
    initialSelectedId: currentAgentId,
    searchable: true,
  };
}

/** Builds picker options for `/resume`. */
export function buildResumePickerOptions(
  sessions: readonly SessionInfo[],
  currentSessionId: string | null,
  agentId: string,
  copy: TuiCopy,
): PickerOptions<SessionInfo> {
  const items: PickerItem<SessionInfo>[] = sessions.map((session) => {
    const shortId = shortSessionId(session.sessionId);
    const title = session.title?.trim() || copy.pickers.sessionUntitled;
    const badge =
      session.status === "running"
        ? copy.pickers.sessionRunningBadge
        : session.status === "compacting"
          ? copy.pickers.sessionCompactingBadge
          : session.archived
            ? copy.pickers.sessionArchivedBadge
            : undefined;
    const description = `${shortId}  ${session.modelId}`;
    const detail = `${session.sessionId}  ${session.workspace}`;
    return {
      id: session.sessionId,
      label: title,
      value: session,
      description,
      detail,
      ...(badge !== undefined ? { badge } : {}),
      current: currentSessionId !== null && session.sessionId === currentSessionId,
      keywords: [
        session.sessionId,
        shortId,
        session.title ?? "",
        session.modelId,
        session.provider,
        session.workspace,
      ],
    };
  });

  return {
    title: copy.pickers.resumeTitle,
    subtitle: copy.pickers.resumeSubtitle(agentId),
    emptyMessage: copy.pickers.resumeEmpty,
    items,
    ...(currentSessionId !== null ? { initialSelectedId: currentSessionId } : {}),
    searchable: true,
  };
}

/** Builds picker options for selecting a thinking level. */
export function buildThinkingPickerOptions(
  currentLevel: string | undefined,
  copy: TuiCopy,
): PickerOptions<DefaultChatThinkingLevel> {
  const items: PickerItem<DefaultChatThinkingLevel>[] = DEFAULT_CHAT_THINKING_LEVELS.map(
    (level) => ({
      id: level,
      label: level,
      value: level,
      current: currentLevel === level,
    }),
  );

  return {
    title: copy.pickers.thinkingTitle,
    subtitle: copy.pickers.thinkingSubtitle,
    items,
    ...(currentLevel !== undefined ? { initialSelectedId: currentLevel } : {}),
    searchable: false,
  };
}

/**
 * Best-effort discovery of installed plugin composer modes for `/` completion on the active
 * Project and Agent. Returns an empty list if the server does not expose plugin routes.
 */
export async function loadPluginComposerModes(
  client: ServerClient,
  projectId: string,
  agentId: string,
): Promise<PluginModeDescriptor[]> {
  try {
    const [library, installed] = await Promise.all([
      client.request<PluginLibraryResponse>("GET", "/api/plugins"),
      client.request<AgentPluginsInstallResponse>(
        "GET",
        `/api/projects/${enc(projectId)}/agents/${enc(agentId)}/plugins`,
      ),
    ]);
    const skillNames = new Set(installed.skills.map((s) => s.name));
    const hookNames = new Set(installed.hooks.map((h) => h.name));
    const modes: PluginModeDescriptor[] = [];
    for (const group of library.groups) {
      for (const plugin of group.plugins) {
        if (
          plugin.composerMode &&
          plugin.composerCommand &&
          hookNames.has(plugin.name) &&
          !skillNames.has(plugin.composerCommand)
        ) {
          modes.push({
            name: plugin.name,
            command: plugin.composerCommand,
            ...(plugin.description ? { description: plugin.description } : {}),
          });
        }
      }
    }
    return modes;
  } catch {
    return [];
  }
}

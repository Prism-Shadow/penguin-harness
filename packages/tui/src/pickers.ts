/**
 * Server data loaders and declarative `PickerOptions` builders for TUI overlays:
 * - model selector (`Ctrl+L` / `/model`, ready chat models only + always-visible Add/connect)
 * - Pi-like settings menu (`/settings`)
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
import { modelReadiness } from "@prismshadow/penguin-cli-runtime/model-readiness";
import type { ModelTarget } from "@prismshadow/penguin-cli-runtime/switch-model-command";
import type { PluginModeDescriptor } from "./commands.js";
import type { TuiCopy } from "./copy.js";
import {
  isProjectDefaultModel,
  isReadyChatModel,
  readyChatModels,
  sameModelTarget,
} from "./scoped-models.js";
import type { ModelChoice, PickerItem, PickerOptions } from "./screen/types.js";

const enc = encodeURIComponent;
const MODEL_ADD_ITEM_ID = "__add_model__";

/** Outcome chosen from the interactive `/model` (`Ctrl+L`) picker. */
export type ModelPickerAction =
  { readonly kind: "switch"; readonly target: ModelTarget } | { readonly kind: "add" };

/** Action chosen from the Pi-like `/settings` menu. */
export type SettingsMenuAction =
  | "model"
  | "setup"
  | "default"
  | "logout"
  | "thinking"
  | "toggle-tools"
  | "toggle-thinking"
  | "sessions";

/** Live values displayed beside each row in `/settings`. */
export interface SettingsMenuSnapshot {
  readonly modelLabel: string;
  readonly setupStatus: "missing" | "unavailable" | "ready";
  readonly defaultModelLabel: string | undefined;
  readonly thinkingLabel: string;
  readonly toolsExpanded: boolean;
  readonly thinkingVisible: boolean;
  readonly sessionLabel: string | undefined;
}

/**
 * Converts a Project's `ModelsResponse` into chat-eligible `ModelChoice[]` for the screen model
 * cache and slash-command completions, marking the active model and credential readiness.
 */
export function buildModelChoices(
  models: ModelsResponse | undefined,
  current: ModelTarget | undefined,
  copy: TuiCopy,
): ModelChoice[] {
  if (!models || models.models.length === 0) return [];
  return models.models
    .filter((row) => row.chatEligible !== false)
    .map((row) => {
      const target: ModelTarget = { provider: row.provider, modelId: row.modelId };
      const readiness = modelReadiness(models, target);
      const available = isReadyChatModel(models, row, current);
      const isCurrent = sameModelTarget(current, target);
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

/**
 * Builds interactive `/model` (`Ctrl+L`) picker options:
 * - Shows ONLY chat-eligible, ready rows (never unready or non-chat preset rows).
 * - Marks the active model (`current`) distinctly from focus and badges the Project default.
 * - Always appends one "Add or connect model" row (focused automatically when no ready rows exist).
 * - Includes the localized `Ctrl+S` save-project-default hint whenever ready rows exist.
 */
export function buildModelPickerOptions(
  models: ModelsResponse | undefined,
  current: ModelTarget | undefined,
  copy: TuiCopy,
): PickerOptions<ModelPickerAction> {
  const readyRows = readyChatModels(models, current);
  const items: PickerItem<ModelPickerAction>[] = readyRows.map((row) => {
    const target: ModelTarget = { provider: row.provider, modelId: row.modelId };
    const isCurrent = sameModelTarget(current, target);
    const isDefault = isProjectDefaultModel(models, target);
    const id = `${row.provider}/${row.modelId}`;
    return {
      id,
      label: row.modelId,
      description: row.provider,
      current: isCurrent,
      ...(isDefault ? { badge: copy.pickers.modelDefaultBadge } : {}),
      value: { kind: "switch", target },
      keywords: [
        row.provider,
        row.modelId,
        id,
        ...(isDefault ? ["default", "project default", "默认", "项目默认"] : []),
      ],
    };
  });

  items.push({
    id: MODEL_ADD_ITEM_ID,
    label: copy.pickers.modelAddLabel,
    description: copy.pickers.modelAddDescription,
    detail: copy.pickers.modelAddDetail,
    value: { kind: "add" },
    keywords: [
      "add",
      "connect",
      "login",
      "setup",
      "provider",
      "key",
      "api",
      "添加",
      "连接",
      "配置",
      "密钥",
    ],
  });

  const hasReady = readyRows.length > 0;
  const currentId = items.find((item) => item.current)?.id;
  const defaultId = items.find(
    (item) => item.value.kind === "switch" && isProjectDefaultModel(models, item.value.target),
  )?.id;
  return {
    title: copy.pickers.modelTitle,
    subtitle: hasReady ? copy.pickers.modelSubtitle : copy.pickers.modelEmptySubtitle,
    items,
    initialSelectedId: hasReady ? (currentId ?? defaultId ?? items[0]!.id) : MODEL_ADD_ITEM_ID,
    searchable: true,
    ...(hasReady ? { saveHint: copy.pickers.modelSaveDefaultHint } : {}),
  };
}

/** Builds picker options for the Pi-like `/settings` quick menu. */
export function buildSettingsPickerOptions(
  snapshot: SettingsMenuSnapshot,
  copy: TuiCopy,
): PickerOptions<SettingsMenuAction> {
  const setupBadge =
    snapshot.setupStatus === "ready"
      ? copy.pickers.settingsSetupReady
      : snapshot.setupStatus === "unavailable"
        ? copy.pickers.settingsSetupUnavailable
        : copy.pickers.settingsSetupMissing;

  const items: PickerItem<SettingsMenuAction>[] = [
    {
      id: "model",
      label: copy.pickers.settingsModelLabel,
      description: snapshot.modelLabel,
      detail: copy.pickers.settingsModelDetail,
      value: "model",
      keywords: ["model", "switch", "provider", "模型", "切换"],
    },
    {
      id: "setup",
      label: copy.pickers.settingsSetupLabel,
      description: "/login",
      badge: setupBadge,
      detail: copy.pickers.settingsSetupDetail,
      value: "setup",
      keywords: ["login", "setup", "connect", "add", "key", "api", "登录", "配置", "连接"],
    },
    {
      id: "default",
      label: copy.pickers.settingsDefaultLabel,
      description: snapshot.defaultModelLabel ?? copy.pickers.settingsDefaultNone,
      detail: copy.pickers.settingsDefaultDetail,
      value: "default",
      keywords: ["default", "project", "默认"],
    },
    {
      id: "logout",
      label: copy.pickers.settingsLogoutLabel,
      description: "/logout",
      detail: copy.pickers.settingsLogoutDetail,
      value: "logout",
      keywords: ["logout", "remove", "clear", "key", "credential", "退出", "移除", "密钥"],
    },
    {
      id: "thinking",
      label: copy.pickers.settingsThinkingLabel,
      description: snapshot.thinkingLabel,
      detail: copy.pickers.settingsThinkingDetail,
      value: "thinking",
      keywords: ["thinking", "effort", "level", "思考", "等级"],
    },
    {
      id: "toggle-tools",
      label: copy.pickers.settingsToolsLabel,
      badge: snapshot.toolsExpanded
        ? copy.pickers.settingsToolsExpanded
        : copy.pickers.settingsToolsCollapsed,
      detail: copy.pickers.settingsToolsDetail,
      value: "toggle-tools",
      keywords: [
        "tool",
        "tools",
        "verbose",
        "output",
        "expand",
        "collapse",
        "工具",
        "展开",
        "折叠",
      ],
    },
    {
      id: "toggle-thinking",
      label: copy.pickers.settingsReasoningLabel,
      badge: snapshot.thinkingVisible
        ? copy.pickers.settingsReasoningShown
        : copy.pickers.settingsReasoningHidden,
      detail: copy.pickers.settingsReasoningDetail,
      value: "toggle-thinking",
      keywords: ["reasoning", "thinking", "visibility", "show", "hide", "思考过程", "显示", "隐藏"],
    },
    {
      id: "sessions",
      label: copy.pickers.settingsSessionsLabel,
      description: snapshot.sessionLabel ?? copy.pickers.settingsSessionLazy,
      detail: copy.pickers.settingsSessionsDetail,
      value: "sessions",
      keywords: ["session", "sessions", "resume", "history", "会话", "恢复"],
    },
  ];

  return {
    title: copy.pickers.settingsTitle,
    subtitle: copy.pickers.settingsSubtitle,
    items,
    initialSelectedId: "model",
    searchable: true,
  };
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

/** Builds picker options for selecting a thinking level, constrained to `levels` when >= 2. */
export function buildThinkingPickerOptions(
  currentLevel: string | undefined,
  copy: TuiCopy,
  levels: readonly DefaultChatThinkingLevel[] = DEFAULT_CHAT_THINKING_LEVELS,
): PickerOptions<DefaultChatThinkingLevel> {
  const selectable = levels.length >= 2 ? levels : DEFAULT_CHAT_THINKING_LEVELS;
  const items: PickerItem<DefaultChatThinkingLevel>[] = selectable.map((level) => ({
    id: level,
    label: level,
    value: level,
    current: currentLevel === level,
  }));
  const initialSelectedId =
    currentLevel !== undefined && selectable.includes(currentLevel as DefaultChatThinkingLevel)
      ? currentLevel
      : undefined;

  return {
    title: copy.pickers.thinkingTitle,
    subtitle: copy.pickers.thinkingSubtitle,
    items,
    ...(initialSelectedId !== undefined ? { initialSelectedId } : {}),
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

import type { DocumentRef, MapNodeInput, Reader, Text } from "../src/types";

/**
 * What each capability consists of: the code written for it, how a person and an Agent use it, and
 * what is written about it for whom. Which commands, Skills and data are its own is said by `wires`
 * and `code` in `capabilities.ts`.
 */

type Written = Extract<MapNodeInput, { source?: undefined }>;
type Footprint = Required<Pick<Written, "owns" | "usage" | "principle" | "guides" | "documents">>;

const t = (zh: string, en: string): Text => ({ zh, en });

const under = (folder: string, ...names: string[]): string[] =>
  names.map((name) => `${folder}/${name}`);

const DEV = ".agents/skills/penguin-harness-dev/reference/components";
const USE = "plugins/agent-development/skills/penguin-orchestration/reference";

/** The reference for the coding agents that change it, and what an Agent reads to use it. */
const guides = (component: string, agent: DocumentRef = `${USE}/${component}.md`) => ({
  developer: `${DEV}/${component}.md`,
  agent,
});
/** What else is written, by who reads it. */
const documents = (
  person: DocumentRef[],
  agent: DocumentRef[],
  developer: DocumentRef[],
): Record<Reader, DocumentRef[]> => ({ person, agent, developer });

const CLI = "packages/cli/src";
const CORE = "packages/core/src";
const DESKTOP = "packages/desktop/src";
const SERVER = "packages/server/src";
const UI = "packages/ui/src/components";
const WEB = "packages/web/src";
const SESSION = "library/session/src";
const CHAT = "library/session/src/web/chat";
const DOCK = "library/session/src/web/dock";
const PROJECT = "library/project/src";
const DIALOGS = "library/project/src/web/projects/project-dialogs";
const SETTING = "library/setting/src";
const WORKSPACE = "library/workspace/src";

const AGENT = "library/agent/src";
const AGENTS_PAGE = "library/agent/src/web/agents";

const CONFIG = "plugins/agent-development/skills/penguin-config/SKILL.md";
const PLUGIN = "plugins/agent-development/skills/penguin-plugin/SKILL.md";
const INITIALIZATION = "plugins/agent-development/skills/agent-initialization/SKILL.md";
const SDK = "plugins/agent-development/skills/penguin-sdk";
const LAYOUT = ".agents/skills/penguin-harness-frontend/reference/product-layout.md";
const company = (role: string) => `plugins/agent-company/skills/company-${role}/SKILL.md`;

export const footprints: Record<string, Footprint> = {
  chat: {
    usage: {
      person: t("新建对话 → 写一句话 → 发送", "New chat → write a message → Send"),
      agent: t("penguin run，或工具 run_subagent", "penguin run, or the tool run_subagent"),
    },
    owns: [
      CHAT,
      ...under(
        `${SESSION}/runtime`,
        "approvals.ts",
        "goal-events.ts",
        "goal-plugin.ts",
        "input-echo.ts",
        "live-tail.ts",
        "prompt-hooks.ts",
        "referable-image.ts",
        "stream-images.ts",
      ),
      ...under(
        `${SESSION}/cli`,
        "approval.ts",
        "chat.messages.ts",
        "input.messages.ts",
        "run.messages.ts",
      ),
      ...under(WORKSPACE, "draft-shortcuts.ts", "drafts.ts", "user-drafts.ts"),
      "library/messaging/src/upload-staging.ts",
      ...under("plugins", "goal", "plan"),
      ...under(DIALOGS, "chat-defaults-section.tsx", "dictation-polish-settings.tsx"),
      ...under(SETTING, "attachment-limits.ts", "web/uploads-section.tsx"),
      ...under(
        CORE,
        "engine/steering.ts",
        "environment/tools/input-subagent.ts",
        "environment/tools/run-subagent.ts",
        "environment/tools/subagent",
        "internal/audio-input.ts",
        "internal/subagent-reuse-hint.ts",
      ),
      ...under(`${SERVER}/http/routes`, "chat-defaults.ts", "sessions.ts", "uploads.ts"),
      ...under(
        `${WEB}/lib`,
        "amsp/pending-steering.ts",
        "amsp/stream-controller.ts",
        "amsp/stream-model.ts",
        "amsp/task-stats.ts",
        "attachment-tray",
        "attachments.ts",
        "chat-session.ts",
        "context.ts",
        "draft-uploads.ts",
        "file-drop.ts",
        "long-paste.ts",
        "paste-files.ts",
        "permission-level.ts",
        "reply-link.ts",
        "selection-menu.ts",
        "tool-alias.ts",
        "upload-limits.ts",
      ),
      ...under(
        CLI,
        "commands/chat.ts",
        "commands/input.ts",
        "commands/run.ts",
        "commands/subagents.ts",
        "composer-mode-command.ts",
        "goal-command.ts",
        "session-view.ts",
      ),
      `${UI}/chat`,
    ],
    principle: t("每个对话同一时间只执行一个任务", "One chat runs one task at a time"),
    guides: guides("chat"),
    documents: documents(
      ["chat", "goal-mode", "cli#penguin chat", "cli#penguin run"],
      [],
      [
        `${LAYOUT}#Replying while the answer is still arriving`,
        "packages/ui/README.md#Chat Markdown",
      ],
    ),
  },

  a2ui: {
    usage: {
      person: t("在回答里点选、填表 → 发送", "Pick or fill in inside a reply → Send"),
      agent: t("Skill a2ui：在回答里写 a2ui 块", "Skill a2ui: a2ui blocks in the reply"),
    },
    owns: [
      "packages/a2ui",
      `${UI}/content/a2ui`,
      ...under(CHAT, "a2ui-answered.ts", "a2ui-reply.ts"),
      `${WEB}/lib/a2ui-drafts.ts`,
      `${CLI}/a2ui-stream.ts`,
    ],
    principle: t(
      "点选只填入输入框，由用户发送",
      "A click fills the message box; the person presses Send",
    ),
    guides: guides("a2ui", "skill:a2ui/a2ui"),
    documents: documents(
      ["chat#Rich output blocks"],
      [],
      ["packages/a2ui/README.md", "packages/ui/README.md#A2UI in a reply"],
    ),
  },

  machines: {
    usage: {
      person: t("应用中心 → 机器管理 → 添加机器", "App Center → Machines → Add machine"),
      agent: null,
    },
    owns: [
      "library/machine",
      ...under(SERVER, "machine-status.ts", "machines"),
      ...under(
        CHAT,
        "history-machine-retry.tsx",
        "machine-away.ts",
        "machine-cover.tsx",
        "machine-reach.ts",
        "machine-restart-notice.tsx",
        "offline-session-history.tsx",
        "route-offline-notice.tsx",
        "route-refused-notice.tsx",
      ),
      ...under(
        WEB,
        "api/machine-icons.ts",
        "lib/machine-agent-lists.ts",
        "lib/machine-cache.ts",
        "lib/machine-catalogs.ts",
        "lib/machine-link.ts",
        "lib/machine-models.ts",
        "lib/session-machines.ts",
        "lib/session-merge.ts",
        "lib/workspace-machines.ts",
        "state/machines-return.ts",
        "state/machines.tsx",
      ),
      ...under(UI, "feedback/away-cover", "machines"),
    ],
    principle: t(
      "对话在所属机器上运行，断开后继续",
      "A chat stays on its machine and runs on while you are away",
    ),
    guides: guides("machines"),
    documents: documents(
      [
        "security#Manage remote machines over ssh",
        "updates#Update remote machines",
        "agents#Agents on machines",
      ],
      [],
      [],
    ),
  },

  project: {
    usage: {
      person: t("侧边栏顶部的 Project 名 → 新建 Project", "Project name, top left → New Project"),
      agent: t(
        "penguin project ls；公司模式 penguin org",
        "penguin project ls; companies: penguin org",
      ),
    },
    owns: [
      "library/organization",
      "library/project",
      "plugins/agent-company",
      ...under(
        SERVER,
        "http/routes/organizations.ts",
        "http/routes/projects.ts",
        "organization",
        "runtime/organization",
        "services/project-config-service.ts",
        "services/project-events.ts",
        "services/project-service.ts",
      ),
      ...under(
        CORE,
        "internal/command-policy-pattern.ts",
        "internal/command-policy.ts",
        "state/command-policy-defaults.ts",
        "state/project-config.ts",
      ),
      ...under(
        WEB,
        "components/ui/no-project-state.tsx",
        "lib/agent-employment.ts",
        "lib/company-context.tsx",
        "lib/company-nav.ts",
        "lib/empty-project-reread.ts",
        "lib/project-create-location.ts",
        "lib/project-settings-location.ts",
        "lib/work-mode.ts",
        "state/project.tsx",
      ),
      ...under(CHAT, "org-trigger-banner.tsx", "org-trigger.ts"),
      ...under(`${SETTING}/web`, "company-mode-write.ts", "company-section.tsx"),
      `${UI}/chat/channel-bubble`,
    ],
    principle: t(
      "对非成员不暴露 Project 的存在",
      "To anyone who is not a member, a Project does not exist",
    ),
    guides: guides("project"),
    documents: documents(
      [
        "web-app#Projects and members",
        "configuration#Project config",
        "configuration#Command policy",
        "company-mode",
        "cli#penguin project",
        "cli#penguin org",
      ],
      ["setup", "ceo", "employee", "hr", "finance", "research", "mirror"].map(company),
      [],
    ),
  },

  agent: {
    usage: {
      person: t("侧边栏 → 智能体 → 创建 Agent", "Sidebar → Agents → Create agent"),
      agent: t("penguin agent create", "penguin agent create"),
    },
    owns: [
      "library/agent",
      "plugins/agent-development",
      `${PROJECT}/repos/agents.ts`,
      `${SESSION}/system-agent.ts`,
      ...under(
        CORE,
        "state/agent-state.ts",
        "state/builtin-agents.ts",
        "state/default-config.ts",
        "state/kernel-history.ts",
        "state/kernel-update.ts",
      ),
      ...under(
        SERVER,
        "services/agent-config-service.ts",
        "services/agent-routes.ts",
        "services/agent-service.ts",
        "services/agent-tasks.ts",
        "services/snapshot-service.ts",
      ),
      ...under(
        `${WEB}/lib`,
        "agent-avatar.ts",
        "agent-deletion-progress.ts",
        "builtin-agents.ts",
        "default-agent.ts",
      ),
    ],
    principle: t(
      "更新只替换未经修改的默认配置",
      "An update replaces only the defaults nobody changed",
    ),
    guides: guides("agent"),
    documents: documents(
      [
        "agents",
        "tools",
        "configuration#Agent config",
        "self-improvement",
        "self-evolution-workbench",
        "cli#penguin agent",
      ],
      [
        INITIALIZATION,
        "skill:skill-porting/agent-porting",
        "skill:rsi-workbench/benchmark-design",
        "skill:rsi-workbench/agent-evaluation",
        "skill:default-rsi-toolkit/agent-optimization",
      ],
      ["rfcs/PRFC-0019-rsi-toolkits.md"],
    ),
  },

  workspace: {
    usage: {
      person: t("新建对话 → 输入框上方的文件夹按钮", "New chat → folder button above the box"),
      agent: t("penguin run --workspace <path>", "penguin run --workspace <path>"),
    },
    owns: [
      ...under(
        WORKSPACE,
        "dir-places.ts",
        "dirs-routes.ts",
        "index.ts",
        "ports.ts",
        "web/workspace-finder-model.ts",
        "web/workspace-finder.tsx",
        "web/workspace-select.tsx",
        "workspace-group.ts",
        "workspace-guard.ts",
      ),
      ...under(SERVER, "http/routes/preview.ts", "mechanisms/workspace.ts"),
      "library/platform/src/preview-token.ts",
      `${DESKTOP}/folder-access.ts`,
    ],
    principle: t(
      "指定的文件夹必须已存在，不自动创建",
      "A folder someone names must exist; none is made for it",
    ),
    guides: guides("workspace"),
    documents: documents(["concepts#Workspace", "configuration#Workspace preview origin"], [], []),
  },

  session: {
    usage: {
      person: t("侧边栏的对话列表 → 点一条", "The chats in the sidebar → select one"),
      agent: t("penguin session ls、log、input", "penguin session ls, log, input"),
    },
    owns: [
      "library/trace",
      "plugins/trace-lookup",
      ...under(
        SESSION,
        "archived-sessions-service.ts",
        "cli/log.messages.ts",
        "cli/ls.messages.ts",
        "cli/session.messages.ts",
        "listing.ts",
        "paging.ts",
        "repos/sessions.ts",
        "runtime/fallback-title.ts",
        "runtime/listing-view.ts",
        "runtime/session-sources.ts",
        "runtime/title-generator.ts",
        "session-deletion.ts",
        "session-id.ts",
        "session-service.ts",
        "session-title.ts",
        "trace-file-path.ts",
        "web/session-list",
      ),
      ...under(
        CHAT,
        "archived-session-stub.tsx",
        "compaction-banner.tsx",
        "compaction-degraded-hint.ts",
        "compaction-handover.tsx",
      ),
      ...under(
        `${SETTING}/web`,
        "archived-sessions-paging.ts",
        "archived-sessions-section.tsx",
        "archived-sessions-state.ts",
        "trace-import-row.tsx",
      ),
      ...under(
        CORE,
        "engine/compaction-carry.ts",
        "engine/compaction-rules.ts",
        "interfaces/history-elision.ts",
        "internal/compaction-tool-gate.ts",
        "internal/session-title.ts",
        "trace",
      ),
      ...under(
        SERVER,
        "http/routes/archived-sessions.ts",
        "http/routes/history-lines.ts",
        "http/routes/history.ts",
        "services/trace-index.ts",
        "services/trace-service.ts",
      ),
      ...under(
        WEB,
        "components/ui/group-list.tsx",
        "components/ui/session-row-menu.tsx",
        "lib/amsp/compaction-summary.ts",
        "lib/amsp/context-opening.ts",
        "lib/history",
        "lib/session-activity.ts",
        "lib/session-grouping.ts",
        "lib/session-order.ts",
        "lib/session-row-contributions.ts",
        "lib/session-seen.ts",
        "lib/session-source-mark.ts",
        "state/sessions.tsx",
      ),
      ...under(`${CLI}/commands`, "log.ts", "ls.ts", "session.ts"),
      ...under(UI, "charts/token-donut", "icons/activity-icon", "shell/session-row"),
    ],
    principle: t("对话记录只追加，不改写", "The record is only added to, never rewritten"),
    guides: guides("session"),
    documents: documents(
      [
        "chat#Organize the conversation list",
        "chat#Fork a conversation",
        "chat#Manage the context",
        "web-app#Trajectories",
        "settings#Archived chats",
        "sessions-and-traces",
        "cli#penguin session",
      ],
      ["plugins/trace-lookup/skills/trace-lookup/SKILL.md"],
      ["packages/docs/decisions/issue-293-session-fork.md", "rfcs/PRFC-0015-agent-state.md"],
    ),
  },

  model: {
    usage: {
      person: t("应用中心 → 模型库 → 设置密钥", "App Center → Models → set a key"),
      agent: t("penguin config model add", "penguin config model add"),
    },
    owns: [
      "library/model",
      ...under(
        PROJECT,
        "audio-detect.ts",
        "cli/config-format.ts",
        "cli/config-group.ts",
        "cli/config-model.ts",
        "connect-default-offer.ts",
        "image-input-migration.ts",
        "max-output-tokens-migration.ts",
        "model-requests.ts",
        "penguin-go-off-peak-migration.ts",
        "protocol-detect.ts",
        "vision-detect.ts",
      ),
      `${DIALOGS}/multimodal-models-section.tsx`,
      ...under(
        CORE,
        "llm/entry-thinking-level.ts",
        "llm/list-models.ts",
        "llm/project-model-request.ts",
        "llm/thinking-registry.ts",
        "state/client-type.ts",
        "state/model-connection.ts",
      ),
      ...under(
        SERVER,
        "model-catalog",
        "services/model-oauth-service.ts",
        "services/modelscope-auth-service.ts",
        "services/platform-auth-service.ts",
        "services/thinking-level-migration.ts",
        "services/tool-model-bindings.ts",
      ),
      ...under(
        WEB,
        "lib/default-models-request.ts",
        "lib/model-catalog-sync.ts",
        "lib/model-group-order.ts",
        "lib/model-grouping.ts",
        "lib/model-onboarding.ts",
        "lib/model-peak-windows.ts",
        "lib/model-tags.ts",
        "lib/peak-windows.ts",
        "lib/protocol-client-types.ts",
        "state/use-tool-bindings.ts",
      ),
      ...under(CLI, "model-readiness.ts", "switch-model-command.ts", "thinking-command.ts"),
      ...under(UI, "chat/model-select", "models"),
    ],
    principle: t(
      "请求以配置文件为准，不依赖内置目录",
      "Requests follow the settings file, not the built-in list",
    ),
    guides: guides("model", CONFIG),
    documents: documents(
      [
        "models",
        "chat#Switch the model",
        "chat#Change the thinking level",
        "configuration#Model entries",
        "configuration#Group connections",
        "cli#model add",
      ],
      [
        `${CONFIG}#Models`,
        `${CONFIG}#Group connection`,
        "plugins/model-development/skills/ollama/SKILL.md#Register with PenguinHarness",
        "plugins/model-development/skills/vllm/SKILL.md#Register with PenguinHarness",
      ],
      [
        ".agents/skills/penguin-harness-dev/reference/model-catalog.md",
        ".agents/skills/penguin-harness-dev/SKILL.md#Core never special-cases a model, provider or gateway",
      ],
    ),
  },

  search: {
    usage: {
      person: t("在对话里说「搜一下…」", "Ask in a chat: search for …"),
      agent: t("penguin tools search", "penguin tools search"),
    },
    // One plugin does both, in the same files: they are counted once, with `multimodal`.
    owns: [],
    principle: t(
      "来源只取自搜索结果，没有则留空",
      "Sources are what the search returned, or the list is empty",
    ),
    guides: guides("search", "plugins/multimodal-tools/skills/multimodal-tools/SKILL.md"),
    documents: documents(
      // No page tells a person how to search with it; choosing its model is all there is.
      [],
      ["plugins/multimodal-tools/skills/deep-research/SKILL.md"],
      [],
    ),
  },

  multimodal: {
    usage: {
      person: t("应用中心 → 图像工作室", "App Center → Image Studio"),
      agent: t("penguin tools t2i", "penguin tools t2i"),
    },
    owns: ["plugins/multimodal-tools"],
    principle: t(
      "无法完成的请求，在计费前拒绝",
      "What cannot work is refused before it costs money",
    ),
    guides: guides("multimodal", "plugins/multimodal-tools/skills/multimodal-tools/SKILL.md"),
    documents: documents(
      // No page tells a person what it can do; choosing its models is all there is.
      [],
      [],
      ["plugins/multimodal-tools/README.md"],
    ),
  },

  plugins: {
    usage: {
      person: t("应用中心 → 插件市场 → 安装", "App Center → Plugins → Install"),
      agent: t("penguin agent plugin add", "penguin agent plugin add"),
    },
    owns: [
      "library/plugin",
      "library/toolchain",
      "packages/web-plugin",
      "plugins/penguin-testing-electron",
      ...under(CORE, "penguin-kit", "plugin", "state/plugin-tables.ts"),
      ...under(
        SERVER,
        "http/routes/admin-plugins.ts",
        "http/routes/plugin-market.ts",
        "http/routes/plugins-installed.ts",
        "http/routes/plugins.ts",
        "plugin",
        "services/plugin-modules.ts",
        "services/preinstall-once.ts",
      ),
      ...under(
        WEB,
        "lib/agent-plugin-install.ts",
        "lib/plugin-config-event.ts",
        "lib/plugin-modules.ts",
        "web-app/runtime-plugins.tsx",
      ),
      ...under(
        CLI,
        "cli-modules.ts",
        "commands/exec.ts",
        "commands/plugin-install-cancel.ts",
        "commands/plugin.ts",
        "plugin-cli-commands.ts",
      ),
      `${SESSION}/cli/exec.messages.ts`,
      ...under(
        SETTING,
        "plugin-module-preinstalls.ts",
        "plugin-module-requests.ts",
        "repos/plugin-module-preinstalls.ts",
        "repos/plugin-module-requests.ts",
        "web/lib/plugin-pages.ts",
        "web/module-requests-page.tsx",
        "web/plugin-config-card.tsx",
        "web/plugin-config-draft.ts",
        "web/plugin-config-enum-cell.tsx",
        "web/plugin-config-field-cell.tsx",
        "web/plugin-config-field.tsx",
        "web/plugin-config-groups.ts",
        "web/plugin-config-heading.tsx",
        "web/plugin-config-list-editor.tsx",
        "web/plugin-config-live.ts",
        "web/plugin-config-row-menu.tsx",
        "web/plugin-config-table-cells.tsx",
        "web/plugin-config-table.tsx",
        "web/plugin-group-page.tsx",
        "web/plugin-module-requests.tsx",
        "web/plugin-page.tsx",
        "web/plugin-pages-index.ts",
        "web/plugins-section.tsx",
      ),
      "library/http/src/plugin-ports.ts",
    ],
    principle: t(
      "安装要么完整成功，要么全部回滚",
      "An install finishes whole or leaves nothing behind",
    ),
    guides: guides("plugins"),
    documents: documents(
      ["skills", "agents#Plugins tab", "plugins", "configuration#Plugins", "cli#penguin plugin"],
      [
        `${PLUGIN}#Design a plugin`,
        `${PLUGIN}#Test a plugin`,
        `${PLUGIN}#Sharing a plugin`,
        "skill:skill-porting/plugin-porting",
      ],
      [
        "plugins/README.md",
        "rfcs/PRFC-0003-plugin.md",
        "rfcs/PRFC-0005-plugin-versioning.md",
        "rfcs/PRFC-0006-plugin-distribution.md",
      ],
    ),
  },

  "app-center": {
    usage: {
      person: t("侧边栏 → 应用中心 → 点图标", "Sidebar → App Center → select an icon"),
      agent: t("Skill penguin-plugin：做一个应用", "Skill penguin-plugin: builds an app"),
    },
    owns: [
      "library/workbench",
      ...under("plugins", "agent-state-gitcl", "agent-state-gix"),
      ...under(SERVER, "services/app-seeds.ts", "workbenches"),
      ...under(
        CORE,
        "plugin/agent-state.ts",
        "plugin/git.ts",
        "state/plugin-workbenches.ts",
        "state/workbench-owner-renames.ts",
      ),
      ...under(
        "library/plugin/src",
        "app-seeds.ts",
        "system-app-modules.ts",
        "system-app-relist.ts",
      ),
      ...under(
        "library/agent/src/web",
        "agents/agent-workbenches.tsx",
        "agents/workbench-import.ts",
        "agents/workbench-row.tsx",
        "ai-create/workbench-repair.tsx",
      ),
      ...under(SETTING, "app-data.ts", "web/agent-state-engine-row.tsx"),
      ...under("library/http/src", "data-dirs.ts", "page-audio.ts"),
      `${CHAT}/use-project-apps.ts`,
      ...under(DOCK, "session-workbench-body.tsx", "session-workbench-page.tsx"),
      ...under(
        `${WEB}/lib`,
        "app-audio.ts",
        "app-center-path.ts",
        "app-marks.ts",
        "app-window-address.ts",
        "frame-address.ts",
        "running-apps.ts",
        "session-app-dock.tsx",
        "session-workbenches.ts",
        "system-app-notes.ts",
        "system-apps.ts",
        "workbench-actions.tsx",
        "workbench-load-failure.ts",
        "workbench-shortcut.ts",
        "workbench-tabs.ts",
        "workbench-theme.ts",
      ),
      ...under(UI, "icons/app-tile-icon", "shell/app-row", "shell/app-window"),
    ],
    principle: t(
      "新版本加载失败时，继续运行旧版本",
      "A version that will not load leaves the last one running",
    ),
    guides: guides("app-center"),
    documents: documents(
      ["web-app#The App Center", "agents#Workbenches", "skills#Workbench plugins"],
      [`${PLUGIN}#Build an app: a plugin package with a workbench`, `${PLUGIN}#The App Center`],
      [
        `${LAYOUT}#Finding an app beside a conversation`,
        `${LAYOUT}#Inside a Workbench frame`,
        "rfcs/PRFC-0020-agent-workbench.md",
        "plugins/agent-state-gitcl/README.md",
        "plugins/agent-state-gix/README.md",
      ],
    ),
  },

  cost: {
    usage: {
      person: t("应用中心 → 成本中心", "App Center → Cost Center"),
      agent: t("penguin cost", "penguin cost"),
    },
    owns: [
      "library/observability",
      "library/trace/src/cost.ts",
      ...under(CORE, "state/pricing-table.ts", "state/usage-cost.ts"),
      ...under(PROJECT, "platform-price-guard.ts", "seeded-price-migration.ts"),
      `${SERVER}/services/usage-service.ts`,
      `${WEB}/lib/usage-controls.ts`,
    ],
    principle: t(
      "只存储用量，费用在查看时计算",
      "Tokens are stored; money is worked out when you look",
    ),
    guides: guides("cost"),
    documents: documents(["usage", "cli#penguin cost"], [], []),
  },

  resources: {
    usage: {
      person: t("应用中心 → 任务管理器", "App Center → Task Manager"),
      agent: t("Skill task-manager；penguin storage", "Skill task-manager; penguin storage"),
    },
    owns: under("plugins", "storage", "task-manager"),
    principle: t("每一项在删除前重新核验", "Each item is checked again right before it is removed"),
    guides: guides("resources", "plugins/task-manager/skills/task-manager/SKILL.md"),
    documents: documents(
      // The Task Manager has no page, and `settings#Storage` is about the other plugin only.
      [],
      ["plugins/storage/skills/storage/SKILL.md"],
      [],
    ),
  },

  backup: {
    usage: {
      person: t("设置 → 备份与迁移", "Settings → Backup & move"),
      agent: null,
    },
    owns: ["plugins/backup"],
    principle: t(
      "备份不含密钥；恢复默认保留已有内容",
      "No backup holds a key; a restore keeps what is already here",
    ),
    guides: guides("backup"),
    documents: documents(["cli#penguin backup"], [], ["server-api#Backup & move (admin only)"]),
  },

  "file-browser": {
    usage: {
      person: t("右侧栏 → 文件浏览", "Side panel → Files"),
      agent: t("在回答里写文件链接，点开就在这里", "Links a file in its reply; it opens here"),
    },
    owns: [
      ...under(
        WORKSPACE,
        "byte-range.ts",
        "contract.ts",
        "types.ts",
        "web/dir-browser.tsx",
        "web/index.ts",
        "web/main-dock-panel.tsx",
        "web/module.ts",
        "web/workspace-browser.tsx",
        "web/workspace-links.tsx",
        "web/workspace-panel.tsx",
        "web/workspace-tree-view.tsx",
        "workspace-archive.ts",
        "workspace-files-routes.ts",
        "workspace-files-service.ts",
      ),
      `${SERVER}/services/reveal-path.ts`,
      `${DOCK}/browse-files.ts`,
      ...under(WEB, "api/workspace-files.ts", "lib/text-preview.ts", "lib/workspace-tree.ts"),
      ...under(UI, "content/workspace-file-editor", "files"),
    ],
    principle: t(
      "保存时不覆盖打开后的外部修改",
      "A save never overwrites what changed since you opened it",
    ),
    guides: guides("file-browser"),
    documents: documents(["files"], [], []),
  },

  terminal: {
    usage: {
      person: t("右侧栏 → 命令行终端", "Side panel → Command-line terminal"),
      agent: null,
    },
    owns: [
      "library/terminal",
      `${SERVER}/terminal`,
      `${DESKTOP}/pty-payload.ts`,
      ...under(DOCK, "dock-terminal.ts", "legacy-terminal-tabs.ts"),
      ...under(
        `${WEB}/lib`,
        "shortcuts/terminal-clipboard.ts",
        "shortcuts/terminal-keys.ts",
        "terminal-failure.ts",
        "terminal-http.ts",
        "terminal-machines.ts",
      ),
    ],
    principle: t(
      "用户的终端，Agent 与他人均不可访问",
      "A person's shell is closed to Agents and to other people",
    ),
    guides: guides("terminal"),
    documents: documents(["chat#Use a terminal"], [], []),
  },

  mcp: {
    usage: {
      person: t(
        "智能体 → 设置 → 工具 → 添加 MCP Server",
        "Agents → Settings → Tools → Add MCP Server",
      ),
      agent: t("改 system_config.yaml 的 mcpServers", "mcpServers in system_config.yaml"),
    },
    owns: [
      "library/mcp",
      `${CORE}/environment/mcp`,
      `${CORE}/interfaces/mcp-gateway.ts`,
      `${SERVER}/http/routes/mcp-oauth.ts`,
      `${SERVER}/services/mcp-oauth-service.ts`,
      `${AGENT}/cli/agent-mcp.ts`,
      ...under(
        AGENTS_PAGE,
        "mcp-server-dialog.tsx",
        "mcp-servers-form.ts",
        "mcp-servers-section.tsx",
        "mcp-sign-in.tsx",
      ),
      `${CHAT}/mcp-connect-banner.tsx`,
      "library/plugin/src/web/plugin-mcp.tsx",
    ],
    principle: t(
      "连接失败只作提示，不中断对话",
      "A server that fails is reported and never stops the chat",
    ),
    guides: guides("mcp"),
    documents: documents(
      [
        "agents#Add an MCP server",
        "agents#Test MCP servers",
        "agents#Sign in to an MCP server",
        "tools#MCP Servers",
        "skills#MCP servers in a plugin",
        "cli#penguin agent mcp",
      ],
      [],
      ["library/mcp/README.md"],
    ),
  },

  skill: {
    usage: {
      person: t("在输入框输入「/」→ 选择技能", "Type / in the message box → pick a Skill"),
      agent: t("自动：按简介选用，读取 SKILL.md", "By itself: reads the SKILL.md that fits"),
    },
    owns: [
      "packages/skills",
      ...under(`${CORE}/plugin`, "legacy-skill-frontmatter.ts", "skill-frontmatter.ts"),
      ...under(AGENT, "agent-skills.ts", "web/skills"),
      ...under(AGENTS_PAGE, "agent-skills.tsx", "skill-import-source.ts"),
      "library/plugin/src/routes/skills.ts",
      ...under(WORKSPACE, "directory-skills-routes.ts", "directory-skills.ts"),
      ...under(CHAT, "skill-use.ts", "skills-banner.tsx", "use-agent-skills.ts"),
      `${SERVER}/services/agent-skills.ts`,
      `${WEB}/lib/skill-use.ts`,
    ],
    principle: t(
      "提示词中每个 Skill 占一行，正文按需读取",
      "The prompt holds one line per Skill; its text is read on use",
    ),
    guides: guides("skill", `${INITIALIZATION}#Skills`),
    documents: documents(
      [
        "skills#Use a Skill in a chat",
        "skills#Manage an agent's Skills",
        "skills#Write a Skill",
        "skills#Skill file format",
        "skills#Progressive loading",
      ],
      ["skill:skill-porting/skill-porting"],
      [],
    ),
  },

  sandbox: {
    usage: {
      person: t("设置 → Agent 运行沙箱 → 启用", "Settings → Agent Sandbox → Enable"),
      agent: null,
    },
    owns: [
      "library/sandbox",
      ...under("plugins", "sandbox-bwrap", "sandbox-dsh", "sandbox-seatbelt", "sandbox-wsl"),
      ...under(CORE, "environment/tools/fs-worker.ts", "plugin/sandbox.ts"),
      `${SERVER}/sandbox`,
      `${SESSION}/sandbox-ceiling.ts`,
      ...under(`${SETTING}/web`, "lib/sandbox-backend-prompt.ts", "sandbox-backend-prompt.tsx"),
    ],
    principle: t(
      "沙箱开启时，无法隔离的命令不执行",
      "With the sandbox on, what it cannot confine does not run",
    ),
    guides: guides("sandbox", `${USE}/workspace.md#When a command or a write is refused`),
    documents: documents(
      ["settings#Sandbox", "quickstart-cli#Sandbox on Ubuntu"],
      [],
      [
        "rfcs/PRFC-0009-sandbox.md",
        "plugins/sandbox-bwrap/README.md",
        "plugins/sandbox-dsh/README.md",
        "plugins/sandbox-seatbelt/README.md",
        "plugins/sandbox-wsl/README.md",
      ],
    ),
  },

  memory: {
    usage: {
      person: t("在对话里写「记住：…」", 'Write "Remember: …" in a chat'),
      agent: t("自动：读写 agent_state/memory", "By itself: files in agent_state/memory"),
    },
    owns: [
      ...under(CORE, "state/memory.ts", "state/worktree-memory-merge.ts"),
      ...under(
        AGENT,
        "memory-archive.ts",
        "memory-service.ts",
        "memory-transfer-document.ts",
        "routes/memory.ts",
      ),
      ...under(AGENTS_PAGE, "memory-chat-prompts.ts", "memory-tab.tsx", "memory-transfer.ts"),
      ...under(
        CHAT,
        "main-memory-panel.tsx",
        "memory-changes-card.tsx",
        "memory-nav.ts",
        "memory-view.tsx",
        "use-memory-listing.ts",
      ),
      `${SERVER}/services/memory-service.ts`,
      `${WEB}/lib/amsp/memory-changes.ts`,
    ],
    principle: t(
      "只有索引进入上下文，内容按需读取",
      "Only the index enters a chat; a memory is read when needed",
    ),
    guides: guides("memory"),
    documents: documents(["agents#Memory tab", "configuration#Memory"], [], []),
  },

  vault: {
    usage: {
      person: t(
        "智能体 → 设置 → 密钥保险柜 → 手动创建",
        "Agents → Settings → Vault → Create manually",
      ),
      agent: t("penguin config vault set", "penguin config vault set"),
    },
    owns: [
      `${CORE}/state/agent-vault.ts`,
      `${PROJECT}/vault-routes.ts`,
      ...under(AGENTS_PAGE, "vault-add-dialog.tsx", "vault-tab.tsx"),
    ],
    principle: t(
      "提示词只含密钥的名称，不含值",
      "A prompt names the keys and never carries a value",
    ),
    guides: guides("vault", `${CONFIG}#Vault (per-agent secrets)`),
    documents: documents(
      ["agents#Vault tab", "configuration#Vault", "tools#Vault references", "cli#vault"],
      [],
      [],
    ),
  },

  "agent-api": {
    usage: {
      person: t(
        "智能体 → 设置 → API → 开启 API 访问",
        "Agents → Settings → API → Enable API access",
      ),
      agent: t("penguin agent api status（只能查看）", "penguin agent api status (read only)"),
    },
    owns: [
      "library/agent-api",
      `${SERVER}/amsp`,
      ...under(AGENT, "routes/agent-api-thinking.ts", "routes/agent-api.ts"),
      ...under(
        AGENTS_PAGE,
        "api-session-settings.tsx",
        "api-tab.tsx",
        "api-try-log.ts",
        "api-try-panel.tsx",
        "api-try-transport.ts",
      ),
      `${SETTING}/web/agent-api-section.tsx`,
    ],
    principle: t(
      "对外开放与密钥，只能由登录的用户设置",
      "Only a signed-in person opens an Agent or makes a key",
    ),
    guides: guides("agent-api", `${SDK}/reference/agent-api.md`),
    documents: documents(
      ["agent-api", "settings#Agent API", "cli#penguin agent api"],
      [`${SDK}/SKILL.md#The API path`],
      ["rfcs/PRFC-0018-amsp.md"],
    ),
  },

  trigger: {
    usage: {
      person: t("右侧栏 → 定时任务 → 用 AI 创建", "Side panel → Scheduled tasks → Create"),
      agent: t("penguin schedule add", "penguin schedule add"),
    },
    owns: [
      "library/platform/src/scheduler.ts",
      ...under(
        SESSION,
        "cli/schedule.messages.ts",
        "cli/schedule.ts",
        "repos/schedules.ts",
        "schedule-file.ts",
        "schedule-store.ts",
        "schedules-status.ts",
        "schedules.ts",
        "web/schedules",
      ),
      `${CHAT}/scheduled-banner.tsx`,
      "library/agent/src/web/agents/schedules-tab.tsx",
      `${SERVER}/http/routes/schedules.ts`,
    ],
    principle: t(
      "停机期间错过的执行不补跑",
      "A run missed while the server was off is not made up",
    ),
    guides: guides("trigger"),
    documents: documents(
      ["schedules", "agents#Schedules tab", "configuration#Schedules", "cli#penguin schedule"],
      [],
      [],
    ),
  },

  browser: {
    usage: {
      person: t("右侧栏 → 浏览器", "Side panel → Browser"),
      agent: t("penguin browser open", "penguin browser open"),
    },
    owns: [
      "plugins/browser-automation",
      "packages/browser-extension",
      "library/machine/src/builtin-browser-vocab.ts",
      `${SERVER}/hmr/legacy-browser.ts`,
      ...under(DESKTOP, "builtin-browser-rules.ts", "builtin-browser.ts"),
      ...under(`${UI}/feedback`, "agent-cursor", "driving-shield"),
    ],
    principle: t(
      "用户接管后，Agent 立即停止操作",
      "The moment you take over, the Agent's input stops",
    ),
    guides: guides("browser", "plugins/browser-automation/skills/browser-automation/SKILL.md"),
    documents: documents(["builtin-browser", "cli#penguin browser"], [], []),
  },

  world: {
    usage: {
      person: t("右键点一个对话 → 远程控制", "Right-click a chat → Remote control"),
      agent: null,
    },
    owns: ["library/messaging", `${SERVER}/runtime/messaging`],
    principle: t(
      "部分内容发送失败时说明，其余照发",
      "A part that fails is reported; the rest still goes through",
    ),
    guides: guides("world"),
    documents: documents(["remote-control"], [], []),
  },
};

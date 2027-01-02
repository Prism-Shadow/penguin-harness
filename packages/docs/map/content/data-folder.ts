import type { CodeRef, MapNodeInput, Text } from "../src/types";

/**
 * The data folder, one place per file or folder. Which paths there are, and the code that makes
 * each, is read from the code; a path no function of `paths.ts` gives names its own `code`.
 */

const t = (zh: string, en: string): Text => ({ zh, en });

type Rest = Pick<Extract<MapNodeInput, { source: string }>, "base" | "more" | "code" | "weight">;

/** `path` ends with "/" for a folder. */
const at = (id: string, path: string, line: Text, rest: Rest = {}): MapNodeInput => {
  const name = path.replace(/\/$/, "").split("/").at(-1)! + (path.endsWith("/") ? "/" : "");
  return {
    id: `engine/disk/${id}`,
    parent: "engine/disk",
    source: `file:${path.replace(/\/$/, "")}`,
    title: t(name, name),
    line,
    weight: 2,
    ...rest,
  };
};

/** Read and written by the server for itself, whatever you use. */
const own = (id: string, path: string, line: Text): MapNodeInput =>
  at(id, path, line, { weight: 3, base: true });

const made = (path: string, symbol?: string): Rest => ({
  code: [
    { path, ...(symbol && { symbol }), role: t("决定它的位置", "Decides where it is") } as CodeRef,
  ],
});

const PROJECT = "projects/<project>";
const ORG = `${PROJECT}/organizations/<org>`;
const AGENT = `${PROJECT}/agents/<agent>`;
const STATE = `${AGENT}/agent_state`;

export const dataFolder: MapNodeInput[] = [
  at("web-db", "web.db", t("账号、索引和用量。", "Accounts, indexes and usage."), {
    base: true,
    more: t(
      "Agent 登录 MCP Server 的凭据也在这里，因此只有服务器自己的账户能读这个文件。对话正文不在这里，在各个 Agent 的 `traces/` 里。",
      "The Agents' sign-ins to MCP servers are here too, so only the server's own account can read the file. The conversations are not in here; they are in the `traces/` of each Agent.",
    ),
    code: [{ path: "library/db/src", role: t("表结构与升级", "The tables and their upgrades") }],
  }),
  at("plugins", "plugins/", t("服务器上装的插件。", "Plugins installed on the server.")),
  at("shared-app-data", "app/", t("同一应用的各份共用的数据。", "What copies of one app share.")),
  at(
    "run",
    "run/<project>/<agent>/<app>/",
    t("应用运行时的连接文件。", "Sockets of running apps."),
  ),
  at(
    "plugin-cache",
    ".cache/",
    t("插件市场的图片和插件页面。", "Market pictures and plugin pages."),
  ),
  at("machines", "machines/", t("远程机器的安装包和缓存。", "Installers and caches for machines.")),
  at("uploads", "uploads/", t("发送前先传上来的附件。", "Attachments waiting to be sent.")),
  at(
    "builtin-browser",
    "builtin-browser/",
    t("浏览器的设置和历史。", "Browser settings and history."),
  ),
  at(
    "shell-startup",
    "shell-startup/",
    t("让终端里的 penguin 指向本服务。", "Points a terminal at this server."),
  ),
  at(
    "computer-use",
    "computer-use/",
    t("操作桌面应用时的临时状态。", "State kept while using desktop apps."),
  ),
  at("themes", "themes/", t("你添加的主题包。", "Theme packs you added.")),

  own(
    "project-link",
    "<project>",
    t("指向 projects/ 的链接，给旧版本用。", "A link, for older versions."),
  ),
  own(
    "desktop-window",
    "desktop-window.json",
    t("桌面端窗口的位置和大小。", "Where the desktop window was."),
  ),
  own("plugins-lock", "plugins.lock", t("下次启动要加载的插件。", "Plugins the next start loads.")),
  own("hmr", "hmr/", t("当前和以前的程序版本。", "This build and earlier ones.")),
  own("docs", "docs/", t("给 Agent 离线查的文档。", "The docs, for Agents to read offline.")),
  own("bin", "bin/", t("Agent 和终端用的 penguin 命令。", "penguin, for Agents and terminals.")),
  own("logs", "logs/", t("自动启动的服务的日志。", "Logs of a server started by the CLI.")),
  own("cache", "cache/", t("插件下载的程序。", "Programs that plugins downloaded.")),
  own("server-lock", "server.lock", t("正在运行的服务地址。", "Where the running server answers.")),
  own("server-owner", "server.owner", t("保证只有一个服务在运行。", "Keeps a second server out.")),
  own("server-id", "server-id", t("这台服务器的编号。", "The id of this server.")),
  own(
    "install-id",
    "install-id",
    t("让浏览器认出换了数据目录。", "Tells browsers the folder is new."),
  ),
  own(
    "api-token",
    "api-token",
    t("本机 CLI 的凭据，只有本人可读。", "The local CLI's key; owner only."),
  ),
  own("cli-session", "cli-session.json", t("CLI 的登录状态。", "The CLI's sign-in.")),
  own(
    "harness-history",
    "harness-history/",
    t("启动过的每个版本。", "Every build that has started."),
  ),
  own(
    "layout-migration",
    ".layout-migration.json",
    t("旧目录搬迁的进度。", "Progress of moving an old layout."),
  ),
  own(
    "layout-migration-lock",
    ".layout-migration.lock",
    t("防止同时搬迁两次。", "Keeps out a second move."),
  ),
  own(
    "layout-conflicts",
    ".layout-conflicts/",
    t("搬迁时重名的旧文件。", "Old files that were in the way."),
  ),

  at("project", `${PROJECT}/`, t("每个 Project 一个文件夹。", "One folder per Project.")),
  at(
    "project-config",
    `${PROJECT}/.project_config.toml`,
    t("模型、密钥和插件，只有本人可读。", "Models, keys, plugins; owner only."),
  ),
  at("organization", `${ORG}/`, t("公司模式的一个组织。", "One organization of Company mode."), {
    ...made("library/organization/src/paths.ts", "organizationsDir"),
    more: t(
      "员工、日程、工单和频道都是文件，人和 Agent 都能改。对话仍在各个 Agent 自己的文件夹里。",
      "Employees, calendar, tickets and channels are files that people and Agents can both edit. The conversations stay in the folder of each Agent.",
    ),
  }),
  at(
    "organization-config",
    `${ORG}/org_config.toml`,
    t("名称、使命和模型。", "Name, mission and model."),
    made("library/organization/src/paths.ts", "orgConfigPath"),
  ),
  at(
    "organization-chart",
    `${ORG}/org_chart.yaml`,
    t("员工、汇报线和预算。", "Employees, reporting lines, budgets."),
    made("library/organization/src/paths.ts", "orgChartPath"),
  ),
  at(
    "organization-desks",
    `${ORG}/desks.toml`,
    t("每个员工正在用的对话。", "The conversation of each employee."),
    made("library/organization/src/paths.ts", "desksPath"),
  ),
  at(
    "organization-handbook",
    `${ORG}/handbook/`,
    t("员工每轮先读的手册。", "What every employee reads first."),
    made("library/organization/src/paths.ts", "handbookDir"),
  ),
  at(
    "organization-calendar",
    `${ORG}/calendar/`,
    t("每个员工的日程。", "When each employee works."),
    made("library/organization/src/paths.ts", "calendarDir"),
  ),
  at(
    "organization-tickets",
    `${ORG}/tickets/`,
    t("工单，按月份和状态存放。", "Tickets, by month and state."),
    made("library/organization/src/paths.ts", "ticketsDir"),
  ),
  at(
    "organization-channels",
    `${ORG}/channels/`,
    t("频道里的消息，每天一个文件。", "Messages, one file per day."),
    made("library/organization/src/paths.ts", "channelsDir"),
  ),
  at(
    "organization-workspace",
    `${ORG}/workspace/`,
    t("员工共用的工作文件夹。", "The folder employees share."),
    made("library/organization/src/paths.ts", "workspaceDir"),
  ),
  at("agent", `${AGENT}/`, t("每个 Agent 一个文件夹。", "One folder per Agent.")),
  at("agent-state", `${STATE}/`, t("决定 Agent 怎样做事。", "Decides how the Agent works."), {
    more: t(
      "要求、设置、Skill、钩子、记忆、定时任务和工作台都在这里。导出 Agent 时带走的主要就是它，密钥除外。",
      "Instructions, settings, Skills, hooks, memory, schedules and workbenches. An exported Agent is mostly this folder, without its secrets.",
    ),
  }),
  at("agents-md", `${STATE}/AGENTS.md`, t("你对 Agent 的要求。", "What you ask of the Agent.")),
  at(
    "system-config",
    `${STATE}/system_config.yaml`,
    t("工具、模型参数和压缩设置。", "Tools, model settings, compaction."),
  ),
  at(
    "skills",
    `${STATE}/skills/`,
    t("插件和你装上的 Skill。", "Skills, from plugins or your own."),
  ),
  at("hooks", `${STATE}/hooks/`, t("插件带来的钩子脚本。", "Hook scripts that plugins bring.")),
  at("memory", `${STATE}/memory/<scope>/`, t("跨对话的记忆。", "What it remembers between chats.")),
  at(
    "schedule",
    `${STATE}/schedule/`,
    t("定时任务，每个一个文件。", "Scheduled tasks, one file each."),
  ),
  at("workbenches", `${STATE}/workbenches/`, t("应用的源码。", "The source of its apps.")),
  at(
    "tools",
    `${STATE}/tools/`,
    t("留给自定义工具，目前为空。", "Kept for custom tools, empty today."),
  ),
  at(
    "vault",
    `${STATE}/.vault.toml`,
    t("命令用的密钥，只有本人可读。", "Secrets for commands; owner only."),
  ),
  at(
    "agent-state-history",
    `${AGENT}/agent_state.git/`,
    t("应用的版本历史。", "The version history of its apps."),
    made("library/workbench/src/repo.ts"),
  ),
  at("app-data", `${AGENT}/app/`, t("应用的数据，更新代码不会动它。", "What its apps save.")),
  at(
    "app-data/data",
    `${AGENT}/app/data/<app>/`,
    t("每个应用一份，会随导出带走。", "One per app, exported with it."),
  ),
  at(
    "app-data/cache",
    `${AGENT}/app/cache/<app>/`,
    t("可以重新生成的文件。", "Files that can be made again."),
  ),
  at(
    "traces",
    `${AGENT}/traces/`,
    t("每段对话的完整记录，按日期。", "Every conversation in full, by date."),
  ),
  at(
    "multimodal-results",
    `${PROJECT}/.multimodal-tools/`,
    t("生成的图片、视频和语音。", "Images, video and speech it made."),
    made("plugins/multimodal-tools/src/store.ts", "DIR"),
  ),
  at(
    "snapshots",
    `${AGENT}/snapshots/`,
    t("agent_state 的旧版本。", "Earlier versions of agent_state."),
  ),
  at(
    "scratchpad",
    `${AGENT}/scratchpad/<session>/`,
    t("附件和草稿，随对话删除。", "Attachments and drafts of one chat."),
  ),
  at(
    "workspaces",
    `${AGENT}/workspaces/`,
    t("没选文件夹时的临时 Workspace。", "Workspaces of chats without a folder."),
  ),
  at(
    "shared-env",
    `${AGENT}/shared_env/`,
    t("它装过的工具环境，下次再用。", "Tool environments it can reuse."),
  ),
];

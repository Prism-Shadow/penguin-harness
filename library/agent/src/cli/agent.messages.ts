/**
 * The messages of the agent command, split out of the CLI's message table (hosted whole by the server
package). Field names and shapes are unchanged; the host's table spreads this file in.
 */
import type { CliHostMessages } from "@prismshadow/penguin-library-cli/messages";
import type { SessionRuntimeText } from "@prismshadow/penguin-library-session/cli";

export interface AgentText {
  /** `penguin agent`: agent listing and creation. */
  agent: {
    desc: string;
    lsDesc: string;
    createDesc: string;
    createId: string;
    createName: string;
    createDescription: string;
    /** --author: who is creating the agent (user, agent or company); defaults to agent inside a Session. */
    createAuthor: string;
    /** --author named none of the three. */
    createAuthorInvalid(value: string): string;
    /** --plugins: comma-separated library plugin names to seed the new agent with. */
    createPlugins: string;
    /** --default-plugins: also install the library's defaults. */
    createDefaultPlugins: string;
    /** --no-default-plugins: deprecated explicit opt-out alias (now the default). */
    createNoDefaultPlugins: string;
    created(agentId: string, projectId: string): string;
    colId(): string;
    colName(): string;
    colSessions(): string;
    colDescription(): string;
    /** `penguin agent api …`: an agent's public API (this server's switches, approval mode and keys). */
    apiDesc: string;
    apiStatusDesc: string;
    apiEnableDesc: string;
    apiDisableDesc: string;
    apiSetDesc: string;
    /** --open / --no-open: keyless access on or off. */
    apiOpen: string;
    apiNoOpen: string;
    /** --approve on enable/set: the mode API conversations are created with. */
    apiApprove: string;
    /** `set` given nothing to change. */
    apiNothingToSet(): string;
    apiKeysDesc: string;
    apiKeysLsDesc: string;
    apiKeysCreateDesc: string;
    apiKeysRmDesc: string;
    /** --name of `keys create`. */
    apiKeyName: string;
    apiServerDesc: string;
    /** `server <state>` given something other than on/off. */
    apiServerStateInvalid(value: string): string;
    /** The status block: its heading, then one labelled line per fact. */
    apiStatusTitle(agentRef: string): string;
    apiFieldEnabled(): string;
    apiFieldOpen(): string;
    apiFieldApproval(): string;
    apiFieldBaseUrl(): string;
    apiFieldAgentId(): string;
    apiFieldKeys(): string;
    apiFieldServer(): string;
    apiYes(): string;
    apiNo(): string;
    apiServerOn(): string;
    apiServerOff(): string;
    /** `keys ls` columns, and the line for an agent with none. */
    apiColKeyId(): string;
    apiColKeyName(): string;
    apiColPrefix(): string;
    apiColCreated(): string;
    apiColLastUsed(): string;
    apiKeyNever(): string;
    apiKeysEmpty(agentRef: string): string;
    /** stderr beside the bare secret on stdout. */
    apiKeyCreated(name: string, prefix: string, agentRef: string): string;
    apiKeyDeleted(keyId: string, agentRef: string): string;
    /** After `server on|off`. */
    apiServerSet(on: boolean): string;
    /** A write refused 403 human_required: it carried the local API token, and no stored sign-in stood in. */
    apiSignInRequired(): string;
    /** On stderr after `--open` switched keyless access on. */
    apiOpenWarning(): string;
    /** `penguin agent plugin add|rm`: library plugins on one agent. */
    pluginDesc: string;
    pluginAddDesc: string;
    pluginRmDesc: string;
    /** After `plugin add`: the plugins as named, on which agent. */
    pluginAdded(names: readonly string[], agentRef: string): string;
    /** After `plugin add`: a plugin whose server module now waits for an administrator. */
    pluginModuleRequested(plugin: string): string;
    /** After `plugin add`: a plugin whose server module an administrator stopped. */
    pluginModuleBlocked(plugin: string): string;
    /** After `plugin add`: a plugin whose server module did not start. */
    pluginModuleFailed(plugin: string, reason: string): string;
    /** After `plugin rm`. */
    pluginRemoved(name: string, agentRef: string): string;
    /** After `plugin rm`: one part the server could not take off. */
    pluginRemoveFailed(kind: string, name: string, error: string): string;
    /** `plugin rm --delete-data`. */
    pluginDeleteDataOpt: string;
    /** After `plugin rm`: a workbench's data folder left in place. */
    pluginDataKept(workbench: string, path: string): string;
    /** `penguin agent mcp ls|login|logout`: an agent's sign-ins to MCP servers. */
    mcpDesc: string;
    mcpLsDesc: string;
    mcpLoginDesc: string;
    mcpLogoutDesc: string;
    /** `login --paste`. */
    mcpPasteOpt: string;
    mcpEmpty(agentRef: string): string;
    mcpColState(): string;
    mcpColApprovedOn(): string;
    mcpColSignedInBy(): string;
    /** The states the server answers (McpSignInState), as a column shows them. */
    mcpStates: Record<string, string>;
    /** In place of the state: calls were refused for these permissions. */
    mcpWantsMore(scopes: readonly string[]): string;
    /** Before the page's address: which host asks for the approval, for which server, for what. */
    mcpApproveOn(host: string, serverHost: string, scopes: readonly string[]): string;
    mcpWaiting(): string;
    mcpPasteAddress(): string;
    /** stdin ended before an address came. */
    mcpNoAddress(): string;
    mcpSignedIn(server: string, agentRef: string): string;
    mcpSignedOut(server: string, agentRef: string): string;
    mcpWasNotSignedIn(server: string): string;
    /** 403 human_required on login or logout. */
    mcpPersonRequired(): string;
    /** Why a sign-in ended without success (McpSignInErrorCode). */
    mcpErrors: Record<string, string>;
    /** `penguin agent export|import`: an Agent as a zip of its directory. */
    exportDesc: string;
    exportOut: string;
    exportNoSkills: string;
    exportNoHooks: string;
    exportNoMemory: string;
    exportNoWorkbenches: string;
    exportNoWorkbenchData: string;
    exportSchedules: string;
    exportTraces: string;
    exported(agentId: string, file: string): string;
    importDesc: string;
    importAgentId: string;
    importOverwrite: string;
    imported(
      mode: "created" | "overwritten",
      agentId: string,
      projectId: string,
      version: number,
      sessions: number,
    ): string;
    importBackup(file: string): string;
    importSkipped(sessionIds: readonly string[]): string;
    /** After a 409 `agent_exists`. */
    importOverwriteHint(): string;
    importUnreadable(file: string): string;
    importTooLarge(dir: string): string;
  };
}

/**
 * The bundle the agent command reads: the host's guaranteed groups (the CLI face's client
 * words, the session-runtime group its `--approve` validation words its error with) plus this
 * command's own group and the host slices it mentions. A host whose table carries these
 * satisfies it — the CLI's full `Messages` does.
 */
export type AgentMessages = CliHostMessages &
  SessionRuntimeText &
  AgentText & {
    common: {
      projectId: string;
      agentId: string;
      json: string;
      server: string;
    };
    error(message: string): string;
  };

/** The English half of this contribution's messages. */
export const agentEn: AgentText = {
  agent: {
    desc: "Manage the project's agents",
    lsDesc: "List the project's agents",
    createDesc: "Create an agent",
    createId: "Agent id (directory name; letters, digits, underscores)",
    createName: "Display name (defaults to the id)",
    createDescription: "Description",
    createAuthor:
      "Who is creating the agent: user, agent or company (default: agent inside a session, otherwise user)",
    createAuthorInvalid: (value) => `Unknown --author "${value}": use user, agent or company.`,
    createPlugins:
      "Library plugins to preinstall, comma-separated (e.g. software-development,goal)",
    createDefaultPlugins: "Also install the library's default-install plugins",
    createNoDefaultPlugins:
      "Leave out the library's default-install plugins (default; deprecated alias)",
    created: (agentId, projectId) => `Agent ${agentId} created in project ${projectId}.`,
    colId: () => "ID",
    colName: () => "NAME",
    colSessions: () => "SESSIONS",
    colDescription: () => "DESCRIPTION",
    apiDesc: "Manage an agent's public API: the switch, keyless access, approval mode and keys",
    apiStatusDesc: "Show the agent's API settings, its address and the server-wide switch",
    apiEnableDesc: "Turn the agent's API on",
    apiDisableDesc: "Turn the agent's API off (settings and keys are kept)",
    apiSetDesc: "Change keyless access or the approval mode without turning the API on or off",
    apiOpen: "Allow keyless access: anything that can reach the server can talk to the agent",
    apiNoOpen: "Require a key",
    apiApprove:
      "Approval mode new API conversations start with: allow-all, deny-all, read-only or always-ask (asks go to the caller)",
    apiNothingToSet: () => "Nothing to change: pass --open, --no-open or --approve <mode>.",
    apiKeysDesc: "Manage the agent's API keys",
    apiKeysLsDesc: "List the agent's API keys",
    apiKeysCreateDesc: "Create an API key; the key is printed once, alone on stdout",
    apiKeysRmDesc: "Delete an API key; programs using it are refused from then on",
    apiKeyName: "Name of the key (1-64 characters)",
    apiServerDesc: "Turn the Agent API on or off for the whole server (admins only)",
    apiServerStateInvalid: (value) => `Invalid state "${value}": expected on or off.`,
    apiStatusTitle: (agentRef) => `Agent API of ${agentRef}`,
    apiFieldEnabled: () => "Enabled",
    apiFieldOpen: () => "Keyless access",
    apiFieldApproval: () => "Approval mode",
    apiFieldBaseUrl: () => "Base URL",
    apiFieldAgentId: () => "Agent ID",
    apiFieldKeys: () => "Keys",
    apiFieldServer: () => "Server switch",
    apiYes: () => "yes",
    apiNo: () => "no",
    apiServerOn: () => "on",
    apiServerOff: () => "off (every API request is refused)",
    apiColKeyId: () => "ID",
    apiColKeyName: () => "NAME",
    apiColPrefix: () => "PREFIX",
    apiColCreated: () => "CREATED",
    apiColLastUsed: () => "LAST USED",
    apiKeyNever: () => "never",
    apiKeysEmpty: (agentRef) => `${agentRef} has no API keys.`,
    apiKeyCreated: (name, prefix, agentRef) =>
      `Created key "${name}" (${prefix}…) for ${agentRef}. It is shown once, above; store it now.`,
    apiKeyDeleted: (keyId, agentRef) => `Deleted key ${keyId} of ${agentRef}.`,
    apiServerSet: (on) =>
      on
        ? "The Agent API is on for this server."
        : "The Agent API is off for this server: every request is refused; per-agent settings and keys are kept.",
    apiSignInRequired: () =>
      "Sign in first: `penguin auth login` (or `penguin auth token` on the server's machine). The local API token may not change an Agent's exposure.",
    apiOpenWarning: () =>
      "Warning: keyless access is on. Anything that can reach this server's address can now talk to the agent without a key, on the Project's models and credentials. Keep it on only for a server that listens on loopback; `--no-open` turns it off.",
    pluginDesc: "Install or uninstall the server library's plugins on an agent",
    pluginAddDesc:
      "Install library plugins on an agent, each named as `penguin plugin list` prints it (its npm package name) or by its plugin name; it works from the agent's next task",
    pluginRmDesc:
      "Uninstall a plugin from an agent: its Skills, hook package, MCP servers and workbenches leave the agent, the workbenches' data stays (project owners only)",
    pluginAdded: (names, agentRef) => `Installed ${names.join(", ")} on ${agentRef}.`,
    pluginModuleRequested: (plugin) =>
      `${plugin}: its server module waits for an administrator to enable it.`,
    pluginModuleBlocked: (plugin) => `${plugin}: an administrator stopped its server module.`,
    pluginModuleFailed: (plugin, reason) =>
      `${plugin}: its server module did not start${reason === "" ? "." : `: ${reason}`}`,
    pluginRemoved: (name, agentRef) => `Uninstalled ${name} from ${agentRef}.`,
    pluginRemoveFailed: (kind, name, error) => `Could not remove ${kind} ${name}: ${error}`,
    pluginDeleteDataOpt:
      "Also delete the data its workbenches keep in the agent's folder (kept by default, for a later install to find)",
    pluginDataKept: (workbench, path) =>
      `Kept the data of workbench ${workbench} in ${path}; installing the plugin again finds it.`,
    mcpDesc: "Sign an agent in to the MCP servers that require OAuth",
    mcpLsDesc: "List an agent's remote MCP servers and whether it is signed in to them",
    mcpLoginDesc:
      "Sign an agent in to an MCP server; everyone who uses the agent then acts with that account (project owners only)",
    mcpLogoutDesc: "Sign an agent out of an MCP server (project owners only)",
    mcpPasteOpt: "Paste the address the browser ends on, for a server it can't be sent back to",
    mcpEmpty: (agentRef) => `${agentRef} has no remote MCP servers.`,
    mcpColState: () => "SIGN-IN",
    mcpColApprovedOn: () => "APPROVED ON",
    mcpColSignedInBy: () => "SIGNED IN BY",
    mcpStates: {
      connected: "signed in",
      sign_in: "needs sign-in",
      sign_in_again: "needs a new sign-in",
      unreachable: "could not check",
      not_needed: "not needed",
      unchecked: "not checked",
    },
    mcpWantsMore: (scopes) => `needs more access: ${scopes.join(" ")}`,
    mcpApproveOn: (host, serverHost, scopes) =>
      `Approve on ${host}, for the server ${serverHost}${scopes.length > 0 ? ` (access: ${scopes.join(" ")})` : ""}. Open this address in a browser:`,
    mcpWaiting: () =>
      "Waiting for the approval. If the browser can't come back, paste the address it ended on here.",
    mcpPasteAddress: () =>
      "After approving, the browser may show an error page. Paste its whole address here:",
    mcpNoAddress: () => "No address was given; the sign-in is not finished.",
    mcpSignedIn: (server, agentRef) =>
      `Signed ${agentRef} in to ${server}. New conversations can use it now, a running one after its context is next compacted, or from its next call if the server is on demand.`,
    mcpSignedOut: (server, agentRef) => `Signed ${agentRef} out of ${server}.`,
    mcpWasNotSignedIn: (server) => `There was no sign-in to ${server}.`,
    mcpPersonRequired: () =>
      "Sign in first: `penguin auth login` (or `penguin auth token` on the server's machine). The local API token may not sign an Agent in or out.",
    mcpErrors: {
      denied: "Access was not approved.",
      refused: "The sign-in service refused. Start again.",
      issuer_mismatch:
        "The answer came from another sign-in service than expected. It was not used.",
      unreachable: "The server or its sign-in service did not answer. Try again later.",
      https_needed:
        "The server's address starts with http://, so its access token would travel unencrypted. Use the https:// address in the server's entry. Behind an outbound proxy, a server in a private network needs https too, because PenguinHarness can't tell there whether an address is private.",
      entry_changed: "The server's entry was changed during the sign-in. Start again.",
    },
    exportDesc: "Export an agent as a zip of its directory (the vault never travels)",
    exportOut: "File to write (defaults to the server's name for it, <agent-id>-<yyyymmdd>.zip)",
    exportNoSkills: "Leave out the skills",
    exportNoHooks: "Leave out the hook packages",
    exportNoMemory: "Leave out the memory",
    exportNoWorkbenches: "Leave out the workbenches",
    exportNoWorkbenchData:
      "Take each workbench's source without its data (state.json and its data folder)",
    exportSchedules: "Take the scheduled tasks (once imported, they run on their schedule)",
    exportTraces:
      "Sessions to take: none, last:<N> (1-500 by last activity, subagents with their parent) or <yyyy-mm-dd>..<yyyy-mm-dd>",
    exported: (agentId, file) => `Exported agent ${agentId} to ${file}.`,
    importDesc: "Import an agent from a zip, a tar.gz snapshot package or an agent directory",
    importAgentId: "Agent id (defaults to the zip's top-level folder or the directory's name)",
    importOverwrite:
      "Replace the State of the agent with that id (project owners only), after a backup snapshot",
    imported: (mode, agentId, projectId, version, sessions) =>
      `${mode === "created" ? "Created" : "Overwrote"} agent ${agentId} in project ${projectId} (version ${version}); ${sessions} ${sessions === 1 ? "Session" : "Sessions"} imported.`,
    importBackup: (file) => `The replaced State is backed up as snapshots/${file}.`,
    importSkipped: (ids) =>
      `Skipped ${ids.length === 1 ? "a Session" : `${ids.length} Sessions`} this install already has: ${ids.join(", ")}`,
    importOverwriteHint: () =>
      "Pass --agent-id <id> to import under another id, or --overwrite to replace this agent (project owners only).",
    importUnreadable: (file) => `Cannot read ${file}.`,
    importTooLarge: (dir) =>
      `${dir} is past what an import takes (20,000 files, 512MB, 64MB zipped); nothing was sent.`,
  },
};

/** The Chinese half of this contribution's messages. */
export const agentZh: AgentText = {
  agent: {
    desc: "管理 Project 的 Agent",
    lsDesc: "列出 Project 的 Agent",
    createDesc: "创建 Agent",
    createId: "Agent id（即目录名；字母、数字、下划线）",
    createName: "显示名（缺省同 id）",
    createDescription: "描述",
    createAuthor: "由谁创建：user、agent 或 company（缺省：在会话内为 agent，否则为 user）",
    createAuthorInvalid: (value) => `未知的 --author「${value}」：请用 user、agent 或 company。`,
    createPlugins: "预装的插件库插件，逗号分隔（如 software-development,goal）",
    createDefaultPlugins: "同时安装插件库默认预装的插件",
    createNoDefaultPlugins: "不安装插件库默认预装的插件（已是默认行为，兼容旧脚本别名）",
    created: (agentId, projectId) => `已在 Project ${projectId} 创建 Agent ${agentId}。`,
    colId: () => "ID",
    colName: () => "名称",
    colSessions: () => "会话数",
    colDescription: () => "描述",
    apiDesc: "管理 Agent 的对外 API：开关、无密钥访问、审批模式与密钥",
    apiStatusDesc: "查看 Agent 的 API 设置、访问地址与服务器总开关",
    apiEnableDesc: "开启 Agent 的 API 访问",
    apiDisableDesc: "关闭 Agent 的 API 访问（设置与密钥保留）",
    apiSetDesc: "更改无密钥访问或审批模式，不改变开关",
    apiOpen: "允许无密钥访问：任何能访问服务器的程序都能与该 Agent 对话",
    apiNoOpen: "要求密钥",
    apiApprove:
      "新建 API 会话使用的审批模式：allow-all、deny-all、read-only 或 always-ask（需要确认时发给调用方）",
    apiNothingToSet: () => "没有要更改的内容：请给出 --open、--no-open 或 --approve <mode>。",
    apiKeysDesc: "管理 Agent 的 API 密钥",
    apiKeysLsDesc: "列出 Agent 的 API 密钥",
    apiKeysCreateDesc: "新建 API 密钥；密钥只输出一次，单独占据 stdout",
    apiKeysRmDesc: "删除 API 密钥；使用它的程序此后会被拒绝",
    apiKeyName: "密钥名称（1–64 个字符）",
    apiServerDesc: "为整个服务器开启或关闭 Agent API（仅管理员）",
    apiServerStateInvalid: (value) => `状态「${value}」无效：应为 on 或 off。`,
    apiStatusTitle: (agentRef) => `${agentRef} 的 Agent API`,
    apiFieldEnabled: () => "已开启",
    apiFieldOpen: () => "无密钥访问",
    apiFieldApproval: () => "审批模式",
    apiFieldBaseUrl: () => "Base URL",
    apiFieldAgentId: () => "Agent ID",
    apiFieldKeys: () => "密钥数",
    apiFieldServer: () => "服务器总开关",
    apiYes: () => "是",
    apiNo: () => "否",
    apiServerOn: () => "开",
    apiServerOff: () => "关（所有 API 请求均被拒绝）",
    apiColKeyId: () => "ID",
    apiColKeyName: () => "名称",
    apiColPrefix: () => "前缀",
    apiColCreated: () => "创建时间",
    apiColLastUsed: () => "最近使用",
    apiKeyNever: () => "从未",
    apiKeysEmpty: (agentRef) => `${agentRef} 还没有 API 密钥。`,
    apiKeyCreated: (name, prefix, agentRef) =>
      `已为 ${agentRef} 新建密钥「${name}」（${prefix}…）。密钥只在上方显示这一次，请立即保存。`,
    apiKeyDeleted: (keyId, agentRef) => `已删除 ${agentRef} 的密钥 ${keyId}。`,
    apiServerSet: (on) =>
      on
        ? "这台服务器的 Agent API 已开启。"
        : "这台服务器的 Agent API 已关闭：所有请求均被拒绝，各 Agent 的设置与密钥保留。",
    apiSignInRequired: () =>
      "请先登录：`penguin auth login`（或在服务器本机运行 `penguin auth token`）。本机 API token 不能改变 Agent 的对外暴露。",
    apiOpenWarning: () =>
      "警告：已开启无密钥访问。任何能访问此服务器地址的程序现在都无需密钥即可与该 Agent 对话，用的是本 Project 的模型与凭据。仅建议在只监听本机的服务器上保持开启；`--no-open` 可关闭。",
    pluginDesc: "在 Agent 上安装或卸载服务端插件库中的插件",
    pluginAddDesc:
      "把插件库中的插件安装到 Agent：插件名用 `penguin plugin list` 打印的名字（npm 包名）或插件名均可；从 Agent 的下一个任务起生效",
    pluginRmDesc:
      "从 Agent 卸载插件：它的 Skill、钩子包、MCP Server 与 Workbench 离开该 Agent，Workbench 的数据保留（仅 Project owner）",
    pluginAdded: (names, agentRef) => `已把 ${names.join("、")} 安装到 ${agentRef}。`,
    pluginModuleRequested: (plugin) => `${plugin}：它的服务端模块等待管理员启用。`,
    pluginModuleBlocked: (plugin) => `${plugin}：管理员已停用它的服务端模块。`,
    pluginModuleFailed: (plugin, reason) =>
      `${plugin}：它的服务端模块没有启动${reason === "" ? "。" : `：${reason}`}`,
    pluginRemoved: (name, agentRef) => `已从 ${agentRef} 卸载 ${name}。`,
    pluginRemoveFailed: (kind, name, error) => `无法移除 ${kind} ${name}：${error}`,
    pluginDeleteDataOpt:
      "同时删除其工作台保存在 Agent 目录中的数据（默认保留，供以后重新安装时找回）",
    pluginDataKept: (workbench, path) =>
      `已保留工作台 ${workbench} 的数据：${path}；重新安装该插件即可找回。`,
    mcpDesc: "让 Agent 登录需要 OAuth 的 MCP Server",
    mcpLsDesc: "列出 Agent 的远程 MCP Server 及其登录状态",
    mcpLoginDesc:
      "让 Agent 登录一个 MCP Server；之后所有使用该 Agent 的人都以这个账户访问它（仅 Project owner）",
    mcpLogoutDesc: "让 Agent 退出一个 MCP Server（仅 Project owner）",
    mcpPasteOpt: "粘贴浏览器最后停留的地址，用于浏览器跳不回来的服务器",
    mcpEmpty: (agentRef) => `${agentRef} 没有远程 MCP Server。`,
    mcpColState: () => "登录",
    mcpColApprovedOn: () => "授权于",
    mcpColSignedInBy: () => "登录人",
    mcpStates: {
      connected: "已登录",
      sign_in: "需要登录",
      sign_in_again: "需要重新登录",
      unreachable: "无法检查",
      not_needed: "不需要",
      unchecked: "未检查",
    },
    mcpWantsMore: (scopes) => `需要更多权限：${scopes.join(" ")}`,
    mcpApproveOn: (host, serverHost, scopes) =>
      `将在 ${host} 上授权，用于 Server ${serverHost}${scopes.length > 0 ? `（权限：${scopes.join(" ")}）` : ""}。请在浏览器中打开此地址：`,
    mcpWaiting: () => "正在等待授权。如果浏览器跳不回来，请把它最后停留的地址粘贴到这里。",
    mcpPasteAddress: () => "授权后浏览器可能显示错误页面。请把它的完整地址粘贴到这里：",
    mcpNoAddress: () => "没有收到地址，登录未完成。",
    mcpSignedIn: (server, agentRef) =>
      `${agentRef} 已登录 ${server}。新会话现在就能使用它，进行中的会话要到下次压缩上下文之后；按需使用的 Server 从下一次调用起。`,
    mcpSignedOut: (server, agentRef) => `${agentRef} 已退出 ${server}。`,
    mcpWasNotSignedIn: (server) => `${server} 没有登录。`,
    mcpPersonRequired: () =>
      "请先登录：`penguin auth login`（或在服务器本机运行 `penguin auth token`）。本机 API token 不能让 Agent 登录或退出。",
    mcpErrors: {
      denied: "授权未获同意。",
      refused: "登录服务拒绝了请求，请重新开始。",
      issuer_mismatch: "答复来自另一个登录服务，未被采用。",
      unreachable: "Server 或它的登录服务没有响应，请稍后再试。",
      https_needed:
        "此 Server 的地址以 http:// 开头，access token 会以明文传输。请在条目中改用 https:// 地址。经代理访问时，PenguinHarness 无法判断地址是否属于内网，因此内网 Server 也需要 https。",
      entry_changed: "登录期间此 Server 的条目被修改，请重新开始。",
    },
    exportDesc: "将 Agent 导出为其目录的 zip（vault 从不进包）",
    exportOut: "写入的文件（缺省为服务端给出的名称 <agent-id>-<yyyymmdd>.zip）",
    exportNoSkills: "不带技能",
    exportNoHooks: "不带钩子包",
    exportNoMemory: "不带记忆",
    exportNoWorkbenches: "不带 Workbench",
    exportNoWorkbenchData: "Workbench 只带源码，不带其数据（state.json 与数据文件夹）",
    exportSchedules: "带上定时任务（导入后会按计划运行）",
    exportTraces:
      "带哪些 Session：none、last:<N>（1~500，按最近活跃，Subagent 会话随其父）或 <yyyy-mm-dd>..<yyyy-mm-dd>",
    exported: (agentId, file) => `已将 Agent ${agentId} 导出到 ${file}。`,
    importDesc: "从 zip、tar.gz 快照包或 Agent 目录导入 Agent",
    importAgentId: "Agent id（缺省取 zip 的顶层目录名或目录名）",
    importOverwrite: "替换该 id 已有 Agent 的 State（仅 Project owner），先写一份备份快照",
    imported: (mode, agentId, projectId, version, sessions) =>
      `已在 Project ${projectId} ${mode === "created" ? "新建" : "覆盖"} Agent ${agentId}（版本 ${version}），导入 ${sessions} 个 Session。`,
    importBackup: (file) => `被替换的 State 已备份为 snapshots/${file}。`,
    importSkipped: (ids) => `跳过本安装已有的 ${ids.length} 个 Session：${ids.join("、")}`,
    importOverwriteHint: () =>
      "用 --agent-id <id> 改用其他 id 导入，或用 --overwrite 覆盖该 Agent（仅 Project owner）。",
    importUnreadable: (file) => `无法读取 ${file}。`,
    importTooLarge: (dir) =>
      `${dir} 超出导入上限（20 000 个文件、512MB、压缩后 64MB），未发送任何内容。`,
  },
};

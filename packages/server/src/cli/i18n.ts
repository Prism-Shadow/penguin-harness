/**
 * The CLI's text internationalization (i18n), hosted by the server package: the host's
 * own groups live below; every contribution's groups spread in from its message file — the
 * server-backed domains' from their packages' `./cli` face, the CLI host's own commands'
 * from the CLI package (packages/cli's messages/index.ts). A shipped plugin's CLI module
 * brings its groups with it instead: the CLI adds them to the bundle its commands receive
 * (packages/cli's cli-modules.ts), so this table never names them.
 *
 * Language comes from the `PENGUIN_LANG` env var (`en` / `zh`), defaulting to English (en) —
 * independent of Project config or CLI options. This module centralizes all user-visible text:
 * command/option help descriptions and runtime output, one implementation per language.
 */

import {
  type ChatText,
  type ExecText,
  type InputText,
  type LogText,
  type LsText,
  type RenderText,
  type RunText,
  type ScheduleText,
  type SessionRuntimeText,
  type SessionText,
  chatEn,
  chatZh,
  execEn,
  execZh,
  inputEn,
  inputZh,
  logEn,
  logZh,
  lsEn,
  lsZh,
  renderEn,
  renderZh,
  runEn,
  runZh,
  scheduleEn,
  scheduleZh,
  sessionEn,
  sessionZh,
  sessionruntimeEn,
  sessionruntimeZh,
} from "@prismshadow/penguin-library-session/cli";
import { type AgentText, agentEn, agentZh } from "@prismshadow/penguin-library-agent/cli";
import {
  type AuthText,
  type ResetPasswordText,
  authEn,
  authZh,
  resetpasswordEn,
  resetpasswordZh,
} from "@prismshadow/penguin-library-auth/cli";
import {
  type ConfigText,
  type ProjectText,
  configEn,
  configZh,
  projectEn,
  projectZh,
} from "@prismshadow/penguin-library-project/cli";
import {
  type CostText,
  costEn,
  costZh,
} from "@prismshadow/penguin-library-observability/cli/cost.messages";
import { type PluginText, pluginEn, pluginZh } from "@prismshadow/penguin-library-plugin/cli";
import { type OrgText, orgEn, orgZh } from "@prismshadow/penguin-library-organization/cli";

import type { CliCommandMessages } from "@prismshadow/penguin-core/cli";
import {
  serveEn,
  serveZh,
  updateEn,
  updateZh,
  versionEn,
  versionZh,
  type ClientText,
  type InstallerSource,
  type ServeText,
  type UpdateText,
  type VersionText,
  type WebProbeFailureKind,
} from "@prismshadow/penguin-library-cli/messages";
import { maskApiKey, resolveLanguage, type Language } from "@prismshadow/penguin-library-cli/i18n";
import { DEFAULT_CHAT_THINKING_LEVELS } from "@prismshadow/penguin-core";

// The language primitives and the masking helper moved to the CLI face; re-exported so this
// table's existing consumers, and the `@prismshadow/penguin-server/cli` subpath, keep their spelling.
export {
  maskApiKey,
  resolveLanguage,
  serveEn,
  serveZh,
  updateEn,
  updateZh,
  versionEn,
  versionZh,
  type InstallerSource,
  type Language,
  type ServeText,
  type UpdateText,
  type VersionText,
  type WebProbeFailureKind,
};

/**
 * The selectable thinking tiers as each language lists them, built from the list the flag and
 * /thinking validate against, so the printed ladder is always the accepted one (#322).
 */
const listLevels = (separator: string, last: string): string =>
  `${DEFAULT_CHAT_THINKING_LEVELS.slice(0, -1).join(separator)}${last}${DEFAULT_CHAT_THINKING_LEVELS.at(-1)}`;
const EN_LEVELS = listLevels(", ", ", or ");
const ZH_LEVELS = listLevels("、", " 或 ");

/**
 * The whole CLI message table, composed from the per-contribution files: the host's own
 * groups below, every contribution's groups spread in from its message file.
 */
export interface Messages
  extends
    SessionRuntimeText,
    RenderText,
    AgentText,
    AuthText,
    ChatText,
    ConfigText,
    CostText,
    ExecText,
    InputText,
    LogText,
    LsText,
    PluginText,
    ProjectText,
    ResetPasswordText,
    RunText,
    SessionText,
    ScheduleText,
    OrgText,
    ServeText,
    UpdateText,
    VersionText,
    CliCommandMessages {
  // —— Command/option help descriptions ——
  cliDescription: string;
  versionDesc: string;
  common: {
    projectId: string;
    agentId: string;
    modelId: string;
    /** run/chat's --provider: must be given together with --model-id (the group is never inferred). */
    provider: string;
    /** Data root directory option (priority: --root > PENGUIN_HOME > ~/.penguin/data). */
    root: string;
    workspace: string;
    trustWorkspace: string;
    /** On stderr, once per command: the Workspace's own Skills wait for a person's answer. */
    workspaceSkills(names: string[]): string;
    /** `--trust-workspace` refused 403 human_required: no stored sign-in stood in for the local API token. */
    trustSignInRequired(): string;
    approve: string;
    /** run/chat's --thinking: the session's thinking level (selectable tiers only, mirrors the web picker). */
    thinking: string;
    /** Machine-readable output (raw JSON instead of the rendered/tabular form). */
    json: string;
    /** --server: explicit server URL (overrides PENGUIN_API_URL, the local lock and auto-start). */
    server: string;
    /** --timeout: soft-yield wait budget on run / session input / session log -f (30s / 5m / 2h / bare seconds). */
    timeout: string;
    /** The session group's --agent-id: whose most recent session the omitted session argument means. */
    latestAgentId: string;
    /** run's --title and session rename's -t/--title: empty or over `max` characters once whitespace is collapsed. */
    titleInvalid(length: number, max: number): string;
  };
  /** Commander's own parse failures, rebuilt in the user's language (see usage-error.ts). */
  usage: {
    /** A required positional argument was not given. */
    missingArgument(name: string): string;
    /** A required option (commander's requiredOption) was not given. */
    missingOption(flags: string): string;
    /** An option that takes a value was given none. */
    optionMissingArgument(flags: string): string;
    unknownOption(flag: string): string;
    unknownCommand(name: string): string;
    /** Everything else commander rejects: its own detail rides verbatim, so nothing is swallowed. */
    other(detail: string): string;
    /** Second line of a usage error: how the command is spelled, and where its full option list is. */
    hint(command: string, usage: string): string;
  };
  /** Server-connection layer: resolution, auto-start, tokens, streams (the CLI face words its errors with it). */
  client: ClientText;
  /**
   * A shipped plugin's CLI module (packages/cli's cli-modules.ts) the CLI could not take whole,
   * as one stderr line: the rest of the CLI runs.
   */
  cliModule: {
    /** The module did not boot: none of its commands are on the program. */
    failed(pkg: string, reason: string): string;
    /** One command was left out (`reason` is `taken`'s, the key grammar's or its register's words). */
    dropped(pkg: string, key: string, reason: string): string;
    /** A word of the command's key already names a command or alias on the program. */
    taken(word: string): string;
    /** One of the module's message groups has a host group's name: the host's is the one read. */
    groupTaken(pkg: string, group: string): string;
  };
  error(message: string): string;
}

const en: Messages = {
  language: "en",
  cliDescription: "PenguinHarness CLI",
  versionDesc: "output the version number",
  common: {
    projectId: "Project id",
    agentId: "Agent id",
    modelId: "Model to use (upstream model id; defaults to the Project default model)",
    provider:
      "Provider group of --model-id; required whenever --model-id is given (the group is never inferred)",
    root: "Data root directory (overrides PENGUIN_HOME and ~/.penguin/data)",
    workspace: "Workspace directory; must already exist (defaults to the current directory)",
    trustWorkspace:
      "Let Agents use the Skills this Workspace brings itself, now and in later sessions",
    workspaceSkills: (names) =>
      `[skills] not used, this Workspace brings its own: ${names.join(", ")}. If you trust it, add --trust-workspace once.`,
    trustSignInRequired: () =>
      "Sign in first: `penguin auth login` (or `penguin auth token` on the server's machine). Only a person can agree to a Workspace's Skills; the local API token cannot.",
    approve:
      "Approval mode: allow-all (auto-approve, default), deny-all (auto-reject), read-only (auto-approve read-only tools; exec_command still requires approval), always-ask (prompt per tool)",
    thinking: `Thinking level for this session: ${EN_LEVELS} (defaults to the Agent's configured level)`,
    json: "Print raw JSON instead of the rendered output",
    server:
      "Server URL to connect to (defaults to PENGUIN_API_URL, then the local running server, then auto-start)",
    timeout:
      "Wait at most this long (30s / 5m / 2h, or bare seconds), then detach and leave the task running (exit 0)",
    latestAgentId: "Agent whose most recent session is used when no session id is given",
    titleInvalid: (length, max) => `--title must be 1–${max} characters (got ${length}).`,
  },
  usage: {
    missingArgument: (name) => `missing required argument <${name}>`,
    missingOption: (flags) => `missing required option ${flags}`,
    optionMissingArgument: (flags) => `option ${flags} needs a value`,
    unknownOption: (flag) => `unknown option ${flag}`,
    unknownCommand: (name) => `unknown command ${name}`,
    other: (detail) => detail,
    hint: (command, usage) =>
      `Usage: ${command} ${usage}  (run \`${command} --help\` for every option)`,
  },
  client: {
    invalidServerUrl: (value) => `Invalid server URL "${value}": expected http(s)://host[:port].`,
    remoteNeedsToken: (url) =>
      `${url} is not this machine: set PENGUIN_API_TOKEN to authenticate against a remote server (the local api-token file never leaves its own data root).`,
    noServer: () => "No running server found for this data root.",
    autoStartUnavailable: () =>
      "No running server found, and this CLI entry cannot auto-start one (development run). Start it yourself with `penguin server`.",
    autoStartFailed: (logPath) =>
      `The auto-started server did not come up. Its output is in ${logPath}.`,
    autoStarted: (url, logPath) => `Started a local server at ${url} (log: ${logPath}).`,
    serverStarting: (url) => `Waiting for the server at ${url} to finish starting…`,
    noToken: (url, tokenPath) =>
      `${url} rejected the request (401) and no API token is available: set PENGUIN_API_TOKEN, or make sure the server's token file is readable at ${tokenPath}.`,
    authFailed: (url) =>
      `${url} rejected the API token (401). If the server restarted, its token rotated — check PENGUIN_API_TOKEN, or let the CLI read the current api-token file.`,
    httpError: (status, code, message) =>
      `Server error ${status} (${code})${message ? `: ${message}` : ""}`,
    noDefaultModel: () =>
      "This Project has no default model: pass --provider and --model-id, or set one with `penguin config model default --provider <group> --model-id <id>`.",
    modelCredentialMissing: () =>
      "This model has no API key yet: set one with `penguin config model add --provider <group> --api-key <key>` (`penguin config model list` shows which models have one).",
    sessionNotFound: (ref, projectId) =>
      `No session matching "${ref}" in project ${projectId} (try \`penguin session ls\`).`,
    sessionAmbiguous: (ref, candidates) =>
      `"${ref}" matches ${candidates.length} sessions:\n  ${candidates.join("\n  ")}\nUse a longer fragment or the full id.`,
    streamLost: (detail) => `Lost the server stream and reconnecting failed: ${detail}`,
    streamResynced: () =>
      "[stream] reconnected past the server's replay buffer; some output may be missing here (penguin session log shows the full history)",
    timeoutInvalid: (value) =>
      `Invalid --timeout value "${value}": expected 30s, 5m, 2h, or a bare number of seconds.`,
    stillRunning: (shortId) =>
      `[still running] session ${shortId} continues on the server — follow with \`penguin session log -f ${shortId}\` or poll with \`penguin session input ${shortId}\``,
    callerDefaultsFailed: (sessionId) =>
      `[caller context] could not read calling session ${sessionId}; using the plain defaults`,
    latestSession: (sessionId) => `[latest] session ${sessionId}`,
    noSessionsYet: (agentId, projectId) =>
      `Agent ${agentId} has no sessions in project ${projectId} yet: start one with \`penguin run -m "..."\` or \`penguin chat\`.`,
  },
  cliModule: {
    failed: (pkg, reason) => `[warning] ${pkg}: its commands are unavailable (${reason})`,
    dropped: (pkg, key, reason) => `[warning] ${pkg}: the command "${key}" is left out (${reason})`,
    taken: (word) => `"${word}" already names a command or an alias`,
    groupTaken: (pkg, group) =>
      `[warning] ${pkg}: its message group "${group}" has the name of one of the CLI's; the CLI's is used`,
  },
  error: (message) => `[error] ${message}`,
  ...sessionruntimeEn,
  ...renderEn,
  ...agentEn,
  ...authEn,
  ...chatEn,
  ...configEn,
  ...costEn,
  ...execEn,
  ...inputEn,
  ...logEn,
  ...lsEn,
  ...pluginEn,
  ...projectEn,
  ...resetpasswordEn,
  ...runEn,
  ...sessionEn,
  ...scheduleEn,
  ...serveEn,
  ...updateEn,
  ...versionEn,
  org: orgEn.org,
};

const zh: Messages = {
  language: "zh",
  cliDescription: "PenguinHarness CLI",
  versionDesc: "输出版本号",
  common: {
    projectId: "Project id",
    agentId: "Agent id",
    modelId: "本次使用的模型（上游模型 id；默认 Project 默认模型）",
    provider: "--model-id 的 provider 分组；给出 --model-id 时必须一并给出（分组不作任何推断）",
    root: "数据根目录（优先于 PENGUIN_HOME 与 ~/.penguin/data）",
    workspace: "Workspace 目录，须为已存在目录（默认当前目录）",
    trustWorkspace: "允许 Agent 使用这个 Workspace 自带的 Skill，之后的会话同样有效",
    workspaceSkills: (names) =>
      `[skills] 这个 Workspace 自带 Skill，未使用：${names.join("、")}。如果信任它，加一次 --trust-workspace 即可。`,
    trustSignInRequired: () =>
      "请先登录：`penguin auth login`（或在服务器本机运行 `penguin auth token`）。只有人能同意使用 Workspace 自带的 Skill，本机 API token 不行。",
    approve:
      "审批模式：allow-all（全部放行，缺省）、deny-all（全部拒绝）、read-only（自动放行只读工具；exec_command 仍需批准）、always-ask（逐个询问）",
    thinking: `本会话的思考等级：${ZH_LEVELS}（缺省用 Agent 配置的等级）`,
    json: "输出原始 JSON，不做渲染",
    server: "要连接的服务器地址（缺省依次取 PENGUIN_API_URL、本机运行中的服务器、自动拉起）",
    timeout:
      "最长等待时长（30s / 5m / 2h，或纯数字秒数）；到时脱开、任务继续在服务端运行（退出码 0）",
    latestAgentId: "省略 session id 时，取哪个 Agent 的最近一次会话",
    titleInvalid: (length, max) => `--title 须为 1–${max} 个字符（实际 ${length} 个）。`,
  },
  usage: {
    missingArgument: (name) => `缺少必填参数 <${name}>`,
    missingOption: (flags) => `缺少必填选项 ${flags}`,
    optionMissingArgument: (flags) => `选项 ${flags} 缺少取值`,
    unknownOption: (flag) => `未知选项 ${flag}`,
    unknownCommand: (name) => `未知命令 ${name}`,
    other: (detail) => detail,
    hint: (command, usage) =>
      `用法：${command} ${usage}（运行 \`${command} --help\` 查看全部选项）`,
  },
  client: {
    invalidServerUrl: (value) => `服务器地址「${value}」无效：应为 http(s)://host[:port]。`,
    remoteNeedsToken: (url) =>
      `${url} 不是本机：连接远端服务器须设置 PENGUIN_API_TOKEN（本机的 api-token 文件不会发往其它主机）。`,
    noServer: () => "该数据根目录没有正在运行的服务器。",
    autoStartUnavailable: () =>
      "没有正在运行的服务器，且当前 CLI 入口无法自动拉起（开发态运行）。请自行执行 `penguin server`。",
    autoStartFailed: (logPath) => `自动启动的服务器未能就绪，输出见 ${logPath}。`,
    autoStarted: (url, logPath) => `已在本机启动服务器 ${url}（日志：${logPath}）。`,
    serverStarting: (url) => `正在等待 ${url} 的服务器完成启动……`,
    noToken: (url, tokenPath) =>
      `${url} 拒绝了请求（401），且没有可用的 API token：请设置 PENGUIN_API_TOKEN，或确认服务器的 token 文件可读（${tokenPath}）。`,
    authFailed: (url) =>
      `${url} 拒绝了 API token（401）。服务器重启会轮换 token——检查 PENGUIN_API_TOKEN，或让 CLI 读取最新的 api-token 文件。`,
    httpError: (status, code, message) =>
      `服务器错误 ${status}（${code}）${message ? `：${message}` : ""}`,
    noDefaultModel: () =>
      "这个 Project 没有默认模型：请用 --provider 与 --model-id 指定模型，或用 `penguin config model default --provider <分组> --model-id <模型 id>` 设置默认模型。",
    modelCredentialMissing: () =>
      "这个模型还没有 API Key：请用 `penguin config model add --provider <分组> --api-key <key>` 设置（`penguin config model list` 可查看哪些模型已有）。",
    sessionNotFound: (ref, projectId) =>
      `Project ${projectId} 中没有匹配「${ref}」的会话（可用 \`penguin session ls\` 查看）。`,
    sessionAmbiguous: (ref, candidates) =>
      `「${ref}」匹配到 ${candidates.length} 个会话：\n  ${candidates.join("\n  ")}\n请使用更长的片段或完整 id。`,
    streamLost: (detail) => `与服务器的输出流断开且重连失败：${detail}`,
    streamResynced: () =>
      "[stream] 重连时已超出服务端回放缓冲，此处可能缺少部分输出（penguin session log 可查看完整历史）",
    timeoutInvalid: (value) => `--timeout 值「${value}」无效：应为 30s、5m、2h 或纯数字秒数。`,
    stillRunning: (shortId) =>
      `[仍在运行] 会话 ${shortId} 继续在服务端执行——可用 \`penguin session log -f ${shortId}\` 跟随，或 \`penguin session input ${shortId}\` 轮询`,
    callerDefaultsFailed: (sessionId) =>
      `[调用方上下文] 无法读取调用方会话 ${sessionId}，改用普通缺省值`,
    latestSession: (sessionId) => `[latest] 会话 ${sessionId}`,
    noSessionsYet: (agentId, projectId) =>
      `Agent ${agentId} 在 Project ${projectId} 下还没有任何会话：先用 \`penguin run -m "..."\` 或 \`penguin chat\` 开始一个。`,
  },
  cliModule: {
    failed: (pkg, reason) => `[警告] ${pkg}：其命令不可用（${reason}）`,
    dropped: (pkg, key, reason) => `[警告] ${pkg}：未注册命令「${key}」（${reason}）`,
    taken: (word) => `「${word}」已是某条命令的名称或别名`,
    groupTaken: (pkg, group) => `[警告] ${pkg}：消息组「${group}」与 CLI 自有的组同名，沿用 CLI 的`,
  },
  error: (message) => `[错误] ${message}`,
  ...sessionruntimeZh,
  ...renderZh,
  ...agentZh,
  ...authZh,
  ...chatZh,
  ...configZh,
  ...costZh,
  ...execZh,
  ...inputZh,
  ...logZh,
  ...lsZh,
  ...pluginZh,
  ...projectZh,
  ...resetpasswordZh,
  ...runZh,
  ...sessionZh,
  ...scheduleZh,
  ...serveZh,
  ...updateZh,
  ...versionZh,
  org: orgZh.org,
};

/** Get the message set for a language. */
export function getMessages(language: Language): Messages {
  return language === "zh" ? zh : en;
}

/** Resolve the language from the env var and return its message set (the default used when no explicit `t` is given). */
export function defaultMessages(): Messages {
  return getMessages(resolveLanguage());
}

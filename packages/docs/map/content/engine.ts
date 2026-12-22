import type { CodeRef, MapNodeInput, Text } from "../src/types";

/** Engine: how one Task runs, how the program is replaced while it works, and what is on disk. */

const t = (zh: string, en: string): Text => ({ zh, en });

const at = (path: string, zh: string, en: string, symbol?: string): CodeRef => ({
  path,
  role: t(zh, en),
  ...(symbol ? { symbol } : {}),
});

type Rest = Partial<Extract<MapNodeInput, { source?: undefined }>>;

const place =
  (parent: string, kind: "group" | "stage" | "part", weight: 1 | 2) =>
  (id: string, title: Text, line: Text, rest: Rest = {}): MapNodeInput => ({
    id: `engine/${id}`,
    parent,
    kind,
    title,
    line,
    status: "shipped",
    weight,
    ...rest,
  });

const group = place("engine", "group", 1);
const stage = place("engine/task", "stage", 2);
const update = place("engine/update", "part", 2);
const folder = place("engine/disk", "part", 2);

const pkg = (name: string, line: Text, weight: 2 | 3 = 2): MapNodeInput => ({
  id: `engine/${name}`,
  parent: "engine/packages",
  source: `package:${name}`,
  title: t(name, name),
  line,
  weight,
});

const paths = (symbol: string, zh: string, en: string): CodeRef =>
  at("packages/core/src/state/paths.ts", zh, en, symbol);

const doc = (page: string, zh: string, en: string) => ({
  label: t(zh, en),
  href: `/docs/${page}/`,
});

export const nodes: MapNodeInput[] = [
  {
    id: "engine",
    parent: null,
    kind: "region",
    title: t("引擎", "Engine"),
    line: t(
      "一条消息怎样变成做完的事和一份记录。",
      "How a message becomes finished work and a record of it.",
    ),
    status: "shipped",
    weight: 1,
    stat: { label: t("个包", "packages"), from: "count:packages" },
  },

  group(
    "task",
    t("一个 Task", "One Task"),
    t("从你的消息到最后一条回答。", "From your message to the final answer."),
    {
      more: t(
        "引擎只认识三个对象：人、模型和执行工具的环境。它不知道模型来自哪家，也不知道界面长什么样，所以三者都能单独更换。",
        "The engine knows three parties: a person, a model, and an environment that runs tools. It does not know whose model it is or what the interface looks like, so each of the three can be replaced alone.",
      ),
      code: [
        at(
          "packages/core/src/engine/context-engine.ts",
          "整个循环",
          "The whole loop",
          "ContextEngine",
        ),
      ],
      links: [
        doc("agent-loop", "Agent 循环", "The agent loop"),
        doc("architecture", "架构", "Architecture"),
      ],
    },
  ),
  stage(
    "task/message",
    t("1. 消息", "1. Message"),
    t("你的话先写进记录，再开始一个 Task。", "What you said is recorded, then a Task begins."),
    {
      more: t(
        "服务器调用 session.run，把消息和一个「要不要放行」的回调交给引擎。提交时的钩子可以在这里补充要求。",
        'The server calls session.run with the message and a callback that answers "may this run?". Hooks on the prompt can add instructions here.',
      ),
      code: [
        at(
          "library/platform/src/session-manager.ts",
          "服务器从这里启动 Task",
          "Where the server starts a Task",
          "SessionManager",
        ),
        at("packages/core/src/session.ts", "session.run", "session.run", "Session"),
        at("packages/core/src/hooks/prompt-hook.ts", "提交时的钩子", "The hook on a prompt"),
      ],
    },
  ),
  stage(
    "task/request",
    t("2. 请求模型", "2. Ask the model"),
    t(
      "带上历史和工具说明，边收边显示。",
      "Sends the history and the tools; the answer streams back.",
    ),
    {
      more: t(
        "各家协议的差别由 MMSP 处理，引擎里没有任何供应商的代码。网络中断时会自动重连。",
        "MMSP deals with the differences between providers; the engine contains no provider code. A dropped connection is retried.",
      ),
      code: [
        at(
          "packages/core/src/interfaces/llm.ts",
          "模型一侧的接口",
          "The interface on the model's side",
          "LLMInterface",
        ),
        at("packages/core/src/llm/generative-model.ts", "交给 MMSP", "Hands over to MMSP"),
        at("packages/core/src/engine/backoff.ts", "重试的间隔", "How long to wait before a retry"),
      ],
    },
  ),
  stage(
    "task/approval",
    t("3. 审批", "3. Approval"),
    t("每次工具调用先得到允许或拒绝。", "Each tool call is allowed or refused before it runs."),
    {
      more: t(
        "依次判断：钩子能否决，安全策略能拦下，最后才看对话的审批方式。拒绝也会作为结果告诉模型，它可以换一种做法。",
        "Hooks can veto a call and the security policy can stop it, whatever approval mode the chat uses. A refusal goes back to the model as a result, so it can try another way.",
      ),
      code: [
        at("packages/core/src/hooks/tool-hook.ts", "调用前的钩子", "The hook before a call"),
        at("packages/core/src/internal/command-policy.ts", "安全策略", "The security policy"),
        at(
          "library/session/src/runtime/approvals.ts",
          "等待你的回答",
          "Waits for your answer",
          "ApprovalRegistry",
        ),
      ],
    },
  ),
  stage(
    "task/tools",
    t("4. 执行工具", "4. Run the tools"),
    t(
      "放行的调用同时执行，结果按顺序交回。",
      "Allowed calls run together; results return in order.",
    ),
    {
      more: t(
        "只要模型还在调用工具，就回到第 2 步。某次回答没有调用任何工具，Task 就结束了。",
        "As long as the model calls tools, the loop goes back to step 2. The Task ends with an answer that calls none.",
      ),
      code: [
        at(
          "packages/core/src/interfaces/environment.ts",
          "执行一侧的接口",
          "The interface on the tools' side",
          "EnvironmentInterface",
        ),
        at("packages/core/src/environment/tools", "内置工具", "The built-in tools"),
      ],
    },
  ),
  stage(
    "task/trace",
    t("5. 记录", "5. Trace"),
    t(
      "每一步同时写入文件，重启后靠它恢复。",
      "Every step is also written to a file, and restarts read it back.",
    ),
    {
      code: [
        at("packages/core/src/trace/writer.ts", "写入", "Writes it", "Writer"),
        at("packages/core/src/trace/resume.ts", "恢复", "Restores from it", "resumeTrace"),
      ],
      links: [doc("sessions-and-traces", "Session 与 Trace", "Sessions and Traces")],
    },
  ),

  group(
    "update",
    t("不停机更新", "Updating while it runs"),
    t("服务不退出，就能换成新版本。", "The program is replaced without stopping the server."),
    {
      more: t(
        "底层只有一小块代码留在进程里，其余的都能通过一次 HTTP 请求更换。换的那一刻，新请求排队等待，不会失败。\n\n正在运行的 Task 会被停下，等待中的审批按拒绝处理；对话本身从 Trace 恢复。",
        "A small piece of code stays in the process and everything above it can be replaced by one HTTP request. While that happens, new requests wait instead of failing.\n\nA Task that is running is stopped and a pending approval counts as refused. The conversation itself comes back from its Trace.",
      ),
      code: [
        at("packages/hmr/src/host.ts", "更新的主流程", "The update itself", "HmrHost"),
        at("packages/server/src/hmr/routes.ts", "接收新版本", "Receives the new version"),
      ],
    },
  ),
  update(
    "update/modules",
    t("模块树", "The module tree"),
    t(
      "服务器由模块拼成，插件也是模块。",
      "The server is made of modules, and a plugin is one too.",
    ),
    {
      more: t(
        "模块只写明自己需要什么，由内核负责接上。少了某样东西的插件会被单独留下，并说明原因，其余部分照常启动。",
        "A module names what it needs and the kernel connects it. A plugin whose needs are not met is left out with the reason, and the rest starts as usual.",
      ),
      code: [
        at("packages/core/src/kernel/boot.ts", "启动模块树", "Boots the tree"),
        at("packages/server/src/platform.ts", "服务器的模块清单", "The server's own modules"),
      ],
      links: [doc("server-boot", "服务启动过程", "Server boot")],
    },
  ),
  update(
    "update/one-version",
    t("一起换", "One version"),
    t("服务、CLI 和页面总是同时更换。", "Server, CLI and page always change together."),
    {
      code: [
        at(
          "packages/hmr/src/host.ts",
          "三者一起提交，或者都不提交",
          "Commits all of them, or none",
          "HmrHost",
        ),
      ],
    },
  ),
  update(
    "update/survives",
    t("不会断的", "What survives"),
    t("打开的终端和 SSH 连接都留着。", "Open terminals and SSH connections stay up."),
    {
      code: [
        at(
          "packages/hmr/src/resources.ts",
          "保存这些进程",
          "Keeps those processes",
          "HotResources",
        ),
      ],
    },
  ),
  update(
    "update/rollback",
    t("失败就不换", "Failure changes nothing"),
    t(
      "新版本启动失败时，旧版本继续工作。",
      "If the new version cannot start, the old one goes on.",
    ),
    {
      code: [
        at(
          "packages/hmr/src/manifest.ts",
          "记录当前版本和上一个版本",
          "Records the current version and the one before",
        ),
      ],
    },
  ),

  group(
    "disk",
    t("磁盘上的数据", "What is on disk"),
    t("Agent 就是文件夹，打开就能看。", "An Agent is a folder. Open it and look."),
    {
      more: t(
        "默认在 `~/.penguin/data`，桌面端和 CLI 共用。\n\n```text\n~/.penguin/data/\n├── web.db\n├── plugins/\n└── projects/<project>/\n    ├── .project_config.toml\n    └── agents/<agent>/\n        ├── agent_state/\n        ├── agent_state.git/\n        ├── app/\n        ├── traces/\n        ├── scratchpad/\n        ├── workspaces/\n        └── snapshots/\n```\n\n能读到这个文件夹的人，就拥有里面的一切，包括模型密钥。",
        "In `~/.penguin/data` by default, shared by the desktop app and the CLI.\n\n```text\n~/.penguin/data/\n├── web.db\n├── plugins/\n└── projects/<project>/\n    ├── .project_config.toml\n    └── agents/<agent>/\n        ├── agent_state/\n        ├── agent_state.git/\n        ├── app/\n        ├── traces/\n        ├── scratchpad/\n        ├── workspaces/\n        └── snapshots/\n```\n\nWhoever can read this folder owns everything in it, model keys included.",
      ),
      code: [paths("resolveRoot", "决定数据放在哪里", "Decides where the data goes")],
      facts: [{ label: t("更改位置", "To move it"), from: "env:PENGUIN_HOME" }],
      links: [
        doc("sessions-and-traces", "数据目录", "Data layout"),
        doc("security", "安全", "Security"),
      ],
    },
  ),
  folder(
    "disk/agent-state",
    t("agent_state/", "agent_state/"),
    t("决定 Agent 怎样做事的全部文件。", "Every file that decides how an Agent behaves."),
    {
      more: t(
        "要求、设置、Skill、钩子、记忆、定时任务和工作台都在这里。导出 Agent 时带走的主要就是它，密钥除外。",
        "Instructions, settings, Skills, hooks, memory, schedules and workbenches. An exported Agent is mostly this folder, without its secrets.",
      ),
      code: [
        paths("agentStateDir", "文件夹的位置", "Where the folder is"),
        paths("agentsMdPath", "AGENTS.md", "AGENTS.md"),
        paths("systemConfigPath", "system_config.yaml", "system_config.yaml"),
        paths("skillsDir", "skills/", "skills/"),
        paths("hooksDir", "hooks/", "hooks/"),
        paths("memoryDir", "memory/", "memory/"),
      ],
    },
  ),
  folder(
    "disk/traces",
    t("traces/", "traces/"),
    t("每段对话的完整记录，按日期存放。", "The full record of every conversation, by date."),
    {
      code: [paths("tracesDir", "文件夹的位置", "Where the folder is")],
    },
  ),
  folder(
    "disk/project-config",
    t(".project_config.toml", ".project_config.toml"),
    t("模型、密钥和插件，只有本人可读。", "Models, keys and plugins, readable by its owner only."),
    {
      code: [paths("projectConfigPath", "文件的位置", "Where the file is")],
    },
  ),
  folder(
    "disk/app-data",
    t("app/", "app/"),
    t("应用保存的数据，更新代码不会动它。", "What your apps save. New code leaves it alone."),
    {
      code: [paths("workbenchDataDir", "每个应用一个文件夹", "One folder per app")],
    },
  ),
  folder(
    "disk/web-db",
    t("web.db", "web.db"),
    t(
      "账号、索引和用量；对话正文在 traces/ 里。",
      "Accounts, indexes and usage. The conversations are in traces/.",
    ),
    {
      code: [at("library/db/src", "表结构与升级", "The tables and their upgrades")],
    },
  ),

  group(
    "packages",
    t("包", "Packages"),
    t("可以单独使用的几块代码。", "The pieces of code, several usable on their own."),
  ),
  pkg(
    "core",
    t("引擎和 SDK，不需要服务器也能运行。", "The engine and its SDK. It runs without a server."),
  ),
  pkg(
    "amsp",
    t(
      "AMSP：对话记录的格式，和读它的客户端。",
      "AMSP: the format of a conversation's records, and a client.",
    ),
  ),
  pkg(
    "server",
    t(
      "常驻的服务：账号、对话运行和接口。",
      "The server: accounts, running Sessions, and the HTTP routes.",
    ),
  ),
  pkg(
    "web",
    t("浏览器里的页面，不含引擎逻辑。", "The page in your browser, with no engine logic in it."),
  ),
  pkg("cli", t("penguin 命令。", "The penguin command.")),
  pkg(
    "desktop",
    t("桌面端外壳，也带着内置浏览器。", "The desktop shell, which carries the built-in browser."),
  ),
  pkg(
    "hmr",
    t("不停机更新的那一小块常驻代码。", "The small part that stays while the rest is replaced."),
  ),
  pkg(
    "ui",
    t("共用的界面组件和主题。", "The interface components and the themes, shared by every app."),
  ),
  pkg(
    "a2ui",
    t("选项、表单和图表的格式与校验。", "The format of choices, forms and charts, and its checks."),
  ),
  pkg(
    "browser-extension",
    t(
      "让 Agent 使用你自己 Chrome 的扩展。",
      "The extension that lets an Agent use your own Chrome.",
    ),
    3,
  ),
  pkg("web-plugin", t("插件写界面时能用的接口。", "What a plugin's own interface may call."), 3),
  pkg("theme-pack", t("读取和检查主题包。", "Reads and checks theme packs."), 3),
  pkg("skills", t("检查 SKILL.md 能不能被读懂。", "Checks that a SKILL.md can be read."), 3),
  pkg(
    "ui-gallery",
    t(
      "逐个主题展示所有界面，供开发时检查。",
      "Every screen in every theme, for checking during development.",
    ),
    3,
  ),
  pkg(
    "docs",
    t("文档网站，也是这张地图的内容。", "The documentation site, and the content of this map."),
    3,
  ),
  pkg("landing", t("官网首页、博客和这张地图。", "The home page, the blog and this map."), 3),

  {
    id: "engine/mmsp",
    parent: "engine/task",
    kind: "part",
    title: t("MMSP", "MMSP"),
    line: t(
      "一种格式对接各家模型，独立开源。",
      "One format for every model provider, in a project of its own.",
    ),
    status: "shipped",
    weight: 2,
    more: t(
      "全称 Model Message Stream Protocol。它只处理模型这一侧；对话记录的格式是 AMSP，两者不要混淆。",
      "Short for Model Message Stream Protocol. It covers the model's side only. The format of a conversation's records is a different one, AMSP.",
    ),
    code: [
      at("packages/core/src/llm/model-client.ts", "引擎从这里使用它", "Where the engine uses it"),
    ],
    links: [
      {
        label: t("MMSP 仓库", "MMSP repository"),
        href: "https://github.com/Prism-Shadow/model-message-stream-protocol",
      },
    ],
  },
];

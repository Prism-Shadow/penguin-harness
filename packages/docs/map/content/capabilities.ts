import type { CodeRef, FactRef, MapNodeInput, Text } from "../src/types";

/** Capabilities: what a person can do with it, in four groups. */

const t = (zh: string, en: string): Text => ({ zh, en });

const at = (path: string, zh: string, en: string, symbol?: string): CodeRef => ({
  path,
  role: t(zh, en),
  ...(symbol ? { symbol } : {}),
});

/** Where a thing sits on disk: the function that names the path. */
const disk = (symbol: string, zh: string, en: string): CodeRef =>
  at("packages/core/src/state/paths.ts", `磁盘：${zh}`, `On disk: ${en}`, symbol);

type Rest = Partial<Extract<MapNodeInput, { source?: undefined }>>;

const group = (id: string, title: Text, line: Text): MapNodeInput => ({
  id: `capabilities/${id}`,
  parent: "capabilities",
  kind: "group",
  title,
  line,
  status: "shipped",
  weight: 1,
});

/** The HTTP group of a capability; A2UI is content of a message and has none. */
const ROUTES: Record<string, string> = {
  chat: "/api/sessions",
  session: "/api/projects/:projectId/agents/:agentId/sessions",
  world: "/api/projects/:projectId/messaging",
  project: "/api/projects",
  agent: "/api/projects/:projectId/agents",
  model: "/api/projects/:projectId/models",
  plugins: "/api/plugins",
  workspace: "/api/projects/:projectId/dirs",
  "file-browser": "/api/projects/:projectId/workspace-files",
  browser: "/api/builtin-browser",
  machines: "/api/projects/:projectId/machines",
  trigger: "/api/projects/:projectId/schedules",
  cost: "/api/projects/:projectId/usage",
  resources: "/api/me/tasks",
};

const routeOf = (id: string): FactRef[] =>
  id in ROUTES ? [{ label: t("HTTP 接口", "HTTP routes"), from: `route:${ROUTES[id]}` }] : [];

const capability = (
  id: string,
  parent: string,
  title: Text,
  line: Text,
  rest: Rest,
): MapNodeInput => ({
  id: `capabilities/${id}`,
  parent: `capabilities/${parent}`,
  kind: "capability",
  title,
  line,
  status: "shipped",
  weight: 1,
  ...rest,
  facts: [...(rest.facts ?? []), ...routeOf(id)],
});

/** `id` is `<capability>/<part>`; the capability is its parent. */
const part = (id: string, title: Text, line: Text, rest: Rest = {}): MapNodeInput => ({
  id: `capabilities/${id}`,
  parent: `capabilities/${id.slice(0, id.indexOf("/"))}`,
  kind: "part",
  title,
  line,
  status: "shipped",
  weight: 2,
  ...rest,
});

const doc = (page: string, zh: string, en: string) => ({
  label: t(zh, en),
  href: `/docs/${page}/`,
});

const talk: MapNodeInput[] = [
  group(
    "talk",
    t("对话", "Talk"),
    t("你怎样和 Agent 沟通。", "How you and an Agent talk to each other."),
  ),

  capability(
    "chat",
    "talk",
    t("Chat", "Chat"),
    t(
      "交代工作，看着它做，随时插话。",
      "Hand over work, watch it happen, and step in at any time.",
    ),
    {
      more: t(
        "发出第一条消息时，Session 才真正创建。此后每条消息启动一个 Task：Agent 反复请求模型、调用工具，直到某次回答不再需要工具。\n\n页面只负责显示。关掉浏览器，Task 仍在服务器上继续。",
        "The Session is created when you send the first message. Each message after that starts a Task: the Agent calls the model and its tools in turn until an answer needs no more tools.\n\nThe page only displays the work. Close the browser and the Task goes on in the server.",
      ),
      code: [
        at("library/session/src/web/chat", "对话页面", "The chat page"),
        at(
          "packages/server/src/http/routes/sessions.ts",
          "注册对话的 HTTP 接口",
          "Registers the HTTP routes of a conversation",
        ),
        at(
          "library/platform/src/session-manager.ts",
          "在服务器里运行每个 Task",
          "Runs each Task in the server",
          "SessionManager",
        ),
        at(
          "packages/core/src/engine/context-engine.ts",
          "请求模型、调用工具的循环",
          "The loop that calls the model and the tools",
          "ContextEngine",
        ),
        at("packages/cli/src/commands/chat.ts", "CLI：在终端里对话", "CLI: chat in the terminal"),
        at(
          "packages/cli/src/commands/run.ts",
          "CLI：运行一个 Task 后退出",
          "CLI: run one Task and exit",
        ),
      ],
      links: [
        doc("chat", "对话指南", "Chat guide"),
        doc("agent-loop", "Agent 循环", "The agent loop"),
      ],
    },
  ),
  part(
    "chat/steering",
    t("插话、排队、打断", "Steer, queue, interrupt"),
    t(
      "运行中发消息，由你决定它何时送达。",
      "Send while it works, and choose when the message lands.",
    ),
    {
      more: t(
        "插话随下一次模型请求送达；排队等这次运行结束再发；打断会立即停下，再带着新消息继续。",
        "A steering message travels with the next model request. A queued one waits for the run to end. An interrupt stops the run at once and sends the message right after.",
      ),
      code: [
        at(
          "library/session/src/web/chat/steer-mode.ts",
          "选择发送方式",
          "The choice of how to send",
        ),
        at(
          "packages/core/src/engine/steering.ts",
          "把插话并入运行中的 Task",
          "Merges steering into a running Task",
        ),
      ],
    },
  ),
  part(
    "chat/approvals",
    t("审批", "Approvals"),
    t(
      "每次工具调用先放行再执行，新对话默认全放行。",
      "Every tool call is approved first; a new chat approves everything.",
    ),
    {
      more: t(
        "可以选：全部放行、只读放行、每次询问、全部拒绝。随时可以在对话里切换。",
        "Choose one: approve everything, approve read-only calls, ask every time, deny everything. Switch at any point in a conversation.",
      ),
      code: [
        at("library/session/src/session.ts", "各种审批方式", "The approval modes", "ApprovalMode"),
        at(
          "library/session/src/runtime/approvals.ts",
          "保存等待你回答的调用",
          "Holds the calls that wait for you",
          "ApprovalRegistry",
        ),
      ],
      links: [doc("tools", "工具与审批", "Tools and approval")],
    },
  ),
  part(
    "chat/attachments",
    t("图片、录音和文件", "Images, audio and files"),
    t(
      "拖进来就能发；模型听得懂时，录音原样送达。",
      "Drop them in; a model that can hear gets the recording itself.",
    ),
    {
      code: [
        at(
          "library/session/src/web/chat/audio-clips.ts",
          "决定录音作为声音还是文件发送",
          "Decides whether audio goes as sound or as a file",
        ),
        at("library/session/src/web/chat/voice", "录音与语音输入", "Recording and dictation"),
        disk(
          "sessionScratchpadDir",
          "附件存放在 Session 的临时目录，随 Session 删除",
          "attachments sit in the Session's scratchpad and go with it",
        ),
      ],
    },
  ),
  part(
    "chat/goal-and-plan",
    t("目标模式与计划模式", "Goal mode and Plan mode"),
    t(
      "让它一直做到目标达成，或先谈好方案。",
      "Keep it going until a goal is met, or agree on a plan first.",
    ),
    {
      more: t(
        "两种模式都是插件，用的是任何人都能写的钩子。目标模式在每个 Task 结束时检查目标，没有完成就开始下一轮。",
        "Both are plugins built on hooks that anyone can write. Goal mode checks the goal when a Task ends and starts another round if it is not met.",
      ),
      code: [
        at("plugins/goal/hooks", "目标模式的钩子脚本", "The hook scripts of Goal mode"),
        at("plugins/plan/hooks", "计划模式的钩子脚本", "The hook script of Plan mode"),
        at(
          "library/session/src/runtime/goal-plugin.ts",
          "服务器启动一个目标",
          "The server's side of starting a goal",
        ),
      ],
      links: [doc("goal-mode", "目标模式", "Goal mode")],
    },
  ),
  part(
    "chat/subagents",
    t("子 Agent", "Subagents"),
    t(
      "把一部分工作分出去，各有自己的对话。",
      "Hand off part of the work; each has a conversation of its own.",
    ),
    {
      code: [
        at(
          "packages/core/src/environment/tools/run-subagent.ts",
          "启动子 Agent 的工具",
          "The tool that starts one",
        ),
        at(
          "library/session/src/web/chat/agent-topology.ts",
          "画出它们的调用关系",
          "Draws who called whom",
        ),
      ],
    },
  ),

  capability(
    "session",
    "talk",
    t("Session", "Session"),
    t("一段可以停下、续上、分叉的对话。", "A conversation you can stop, pick up again or fork."),
    {
      more: t(
        "Session 的事实只有一份：磁盘上的 Trace 文件。数据库里只是索引，删掉也能从文件重建对话。",
        "The truth about a Session is one thing: its Trace file on disk. The database only indexes it, and a Session is restored from the file.",
      ),
      code: [
        at(
          "library/session/src/session-service.ts",
          "创建、查找和列出 Session",
          "Creates, finds and lists Sessions",
          "SessionService",
        ),
        at("library/trace/src/trace-service.ts", "读取历史记录", "Reads the history back"),
        at(
          "library/session/src/web/session-list",
          "侧边栏里的对话列表",
          "The conversation list in the sidebar",
        ),
        at(
          "packages/cli/src/commands/session.ts",
          "CLI：查看和管理 Session",
          "CLI: list and manage Sessions",
        ),
        disk("tracesDir", "每个 Agent 的 Trace 目录", "the traces folder of each Agent"),
      ],
      links: [doc("sessions-and-traces", "Session 与 Trace", "Sessions and Traces")],
    },
  ),
  part(
    "session/trace",
    t("Trace 记录", "The Trace"),
    t(
      "只追加的文件，每条消息和调用一行。",
      "An append-only file: one line per message, call and decision.",
    ),
    {
      code: [
        at("packages/core/src/trace/writer.ts", "写入 Trace", "Writes the Trace", "Writer"),
        at(
          "library/trace/src/web/traces",
          "对话旁的轨迹面板",
          "The Trajectories panel beside the chat",
        ),
        at(
          "plugins/trace-lookup/skills",
          "教 Agent 翻查自己的 Trace",
          "Teaches an Agent to search its own Trace",
        ),
      ],
    },
  ),
  part(
    "session/resume",
    t("续上", "Resume"),
    t(
      "服务重启后，对话从 Trace 恢复。",
      "After a restart, the conversation comes back from its Trace.",
    ),
    {
      code: [
        at(
          "packages/core/src/trace/resume.ts",
          "从 Trace 重建上下文",
          "Rebuilds the context from the Trace",
          "resumeTrace",
        ),
      ],
    },
  ),
  part(
    "session/fork",
    t("分叉", "Fork"),
    t(
      "从任意一条回答另开一段，原对话不变。",
      "Branch from any answer; the original stays as it was.",
    ),
    {
      more: t(
        "分叉复制的是对话。Workspace 里的文件两边共用，不会回到当时的样子。",
        "A fork copies the conversation. Both sides share the files in the Workspace, which do not go back to how they were.",
      ),
      code: [
        at(
          "library/trace/src/trace-service.ts",
          "复制到这条回答为止的 Trace",
          "Copies the Trace up to that answer",
        ),
      ],
    },
  ),
  part(
    "session/compaction",
    t("压缩上下文", "Compaction"),
    t(
      "快装不下时写一份交接，再继续做。",
      "When the context fills up, it writes a hand-off and goes on.",
    ),
    {
      more: t(
        "压缩之后，旧消息仍完整保存在 Trace 里，Agent 需要细节时可以回去查。",
        "The older messages stay complete in the Trace, and the Agent can go back to them for a detail.",
      ),
      code: [
        at("packages/core/src/engine/compaction-rules.ts", "何时压缩", "When to compact"),
        at(
          "packages/core/src/engine/compaction-carry.ts",
          "带哪些内容进入新上下文",
          "What is carried into the new context",
        ),
      ],
    },
  ),
  part(
    "session/background",
    t("后台任务", "Background work"),
    t(
      "耗时的命令转到后台，做完再通知 Agent。",
      "Slow commands move to the background and report back when done.",
    ),
    {
      code: [
        at(
          "packages/core/src/environment/tools/background",
          "后台命令与子 Agent",
          "Background commands and subagents",
        ),
        at(
          "library/session/src/web/chat/process-list.ts",
          "对话里的进程列表",
          "The process list of a conversation",
        ),
      ],
    },
  ),
  part(
    "session/archive",
    t("归档", "Archive"),
    t(
      "收起来不删除；程序开的对话默认就归档。",
      "Put away, not deleted. Chats opened by programs start there.",
    ),
    {
      code: [
        at(
          "library/session/src/archived-sessions-service.ts",
          "归档页与批量操作",
          "The archive page and its batch actions",
        ),
      ],
    },
  ),

  capability(
    "a2ui",
    "talk",
    t("A2UI", "A2UI"),
    t("回答里可以有选项、表单和图表。", "Answers that carry choices, forms and charts."),
    {
      more: t(
        "Agent 在普通 Markdown 里写一段带格式的代码块，Web App 用自己的组件画出来。它不能执行代码，也不会替你发送：你的选择只会填进输入框。\n\n没有图形界面的地方，例如 CLI 和聊天软件，同一段内容显示为文字。",
        "The Agent writes a fenced block inside ordinary Markdown and the Web App draws it with its own components. A block runs no code and sends nothing: what you pick only fills the message box.\n\nWhere there is no such interface, as in the CLI or a chat app, the same block reads as text.",
      ),
      code: [
        at("packages/a2ui/src/catalog.ts", "所有块的类型和上限", "Every block type and its limits"),
        at("packages/ui/src/components/content/a2ui", "把块画成组件", "Draws the blocks"),
      ],
    },
  ),
  part(
    "a2ui/choices-and-forms",
    t("选项与表单", "Choices and forms"),
    t("点选代替打字，发送之前还能改。", "Pick instead of typing, and edit it before you send."),
    {
      code: [
        at("packages/a2ui/src/form.ts", "表单的字段与校验", "Form fields and their checks"),
        at("packages/a2ui/src/options.ts", "选项", "Choices"),
      ],
    },
  ),
  part(
    "a2ui/steps",
    t("步骤与提示", "Steps and callouts"),
    t(
      "操作分步写清，警告放在对应步骤之前。",
      "Numbered steps, each warning placed before the step it concerns.",
    ),
    {
      code: [
        at(
          "packages/ui/src/components/content/a2ui/callout-block.tsx",
          "提示块",
          "The callout block",
        ),
      ],
    },
  ),
  part(
    "a2ui/charts",
    t("图表与流程图", "Charts and diagrams"),
    t(
      "给出数据就能画图，流程图用 Mermaid。",
      "Charts drawn from data in the answer, diagrams from Mermaid.",
    ),
    {
      code: [
        at("packages/a2ui/src/chart.ts", "图表的数据格式", "The data format of charts"),
        at("packages/a2ui/src/mermaid.ts", "流程图", "Diagrams"),
      ],
    },
  ),
  part(
    "a2ui/widgets",
    t("小组件", "Widgets"),
    t("天气、时钟、倒计时和系统占用。", "Weather, clocks, countdowns and system load."),
    {
      code: [at("packages/a2ui/src/catalog.ts", "小组件的数据格式", "The data format of widgets")],
    },
  ),
  part(
    "a2ui/fallback",
    t("文字版本", "Plain-text version"),
    t(
      "画不出来的地方，自动变成可读的文字。",
      "Where it cannot be drawn, it turns into readable text.",
    ),
    { code: [at("packages/a2ui/src/fallback.ts", "把块写成文字", "Writes a block as text")] },
  ),

  capability(
    "world",
    "talk",
    t("消息渠道", "World"),
    t("把一段对话接到聊天软件的机器人上。", "Connect a conversation to a bot in your chat app."),
    {
      more: t(
        "界面上叫「远程控制」，代码里叫 messaging。连接由服务器主动发起，所以不需要公网地址。\n\n机器人没有发送者白名单：谁能给它发消息，谁就能指挥这段对话。",
        "The app calls it Remote control; the code calls it messaging. The server opens the connection itself, so you need no public address.\n\nA bot has no allow-list of senders. Whoever can message it controls the conversation.",
      ),
      code: [
        at(
          "library/messaging/src/bridge.ts",
          "在聊天软件与 Session 之间转发",
          "Relays between the chat app and the Session",
          "Messaging",
        ),
        at(
          "packages/server/src/runtime/messaging/module.ts",
          "启动连接并注册 HTTP 接口",
          "Starts the connections and registers the HTTP routes",
        ),
        at(
          "library/messaging/src/web/messaging-panel.tsx",
          "对话旁的设置面板",
          "The settings panel beside the chat",
        ),
      ],
      links: [doc("remote-control", "远程控制", "Remote control")],
    },
  ),
  part(
    "world/channels",
    t("支持的聊天软件", "Chat apps"),
    t(
      "飞书、Telegram、QQ、微信，各有一个连接器。",
      "Feishu, Telegram, QQ and WeChat, with one connector each.",
    ),
    {
      code: [
        at("library/messaging/src/feishu-connector.ts", "飞书与 Lark", "Feishu and Lark"),
        at("library/messaging/src/telegram-connector.ts", "Telegram", "Telegram"),
        at("library/messaging/src/qq-connector.ts", "QQ", "QQ"),
        at("library/messaging/src/wechat-connector.ts", "微信", "WeChat"),
      ],
    },
  ),
  part(
    "world/binding",
    t("绑定", "Binding"),
    t("一个机器人同一时间只服务一段对话。", "A bot serves one conversation at a time."),
    {
      code: [
        at(
          "library/messaging/src/repos/messaging-bindings.ts",
          "保存绑定与凭据",
          "Stores the bindings and credentials",
        ),
      ],
    },
  ),
  part(
    "world/inbound",
    t("收到的消息", "What comes in"),
    t(
      "文字、图片和文件；读不了的会告诉你。",
      "Text, images and files; it tells you what it could not read.",
    ),
    {
      more: t(
        "语音要看渠道：QQ 和微信送来的是平台转写的文字，飞书和 Telegram 的语音目前不支持。",
        "Voice depends on the channel. QQ and WeChat deliver the platform's own transcript; voice messages from Feishu and Telegram are not supported yet.",
      ),
      code: [
        at(
          "library/messaging/src/inbound-bundles.ts",
          "把连着发的图片和文字合成一条",
          "Joins a picture and the text sent with it",
        ),
      ],
    },
  ),
  part(
    "world/outbound",
    t("发出的回答", "What goes out"),
    t(
      "回答写完就发，提到的新文件一起送达。",
      "Each answer as it is finished, with the new files it names.",
    ),
    {
      code: [
        at(
          "library/messaging/src/reply-files.ts",
          "找出回答里提到的文件",
          "Finds the files an answer names",
        ),
      ],
    },
  ),
];

const setup: MapNodeInput[] = [
  group("setup", t("配置", "Set up"), t("谁来做，用什么做。", "Who does the work, and with what.")),

  capability(
    "project",
    "setup",
    t("Project", "Project"),
    t(
      "一组 Agent 共用的成员、模型和规则。",
      "The members, models and rules a group of Agents shares.",
    ),
    {
      code: [
        at(
          "library/project/src/project-service.ts",
          "创建、改名和删除",
          "Creates, renames and deletes",
        ),
        at(
          "packages/server/src/http/routes/projects.ts",
          "注册 Project 的 HTTP 接口",
          "Registers the Project's HTTP routes",
        ),
        at("library/project/src/web/projects", "切换器与设置", "The switcher and its settings"),
        at("library/project/src/cli/project.ts", "CLI：列出 Project", "CLI: list Projects"),
        at(
          "library/project/src/cli/config.ts",
          "CLI：直接修改配置文件",
          "CLI: edit the configuration files directly",
        ),
        disk("projectDir", "一个 Project 就是一个文件夹", "a Project is one folder"),
      ],
      links: [doc("web-app", "Web App 指南", "Web App guide")],
    },
  ),
  part(
    "project/members",
    t("成员与角色", "Members and roles"),
    t(
      "只有所有者和成员两种，管理员也不例外。",
      "Owner or member, nothing else. An admin gets no extra access.",
    ),
    {
      code: [
        at("library/project/src/access.ts", "判断谁能访问", "Decides who may enter"),
        at("library/project/src/members-routes.ts", "增减成员", "Adds and removes members"),
      ],
    },
  ),
  part(
    "project/config",
    t("Project 配置文件", "The Project's config file"),
    t("模型、密钥和插件列表都在一个文件里。", "Models, keys and the plugin list live in one file."),
    {
      code: [
        disk("projectConfigPath", "Project 的配置文件", "the Project's config file"),
        at("library/project/src/project-config-service.ts", "读写这个文件", "Reads and writes it"),
      ],
    },
  ),
  part(
    "project/security-policy",
    t("安全策略", "Security policy"),
    t(
      "匹配到规则的命令要询问或拒绝，默认关闭。",
      "A command that matches a rule is asked about or refused. Off at first.",
    ),
    {
      more: t(
        "策略高于审批方式：即使对话设为全部放行，命中规则的命令也会停下。",
        "The policy outranks the approval mode: even a chat that approves everything stops at a matching command.",
      ),
      code: [
        at("packages/core/src/internal/command-policy.ts", "匹配命令", "Matches the commands"),
        at(
          "library/project/src/command-policy-routes.ts",
          "编辑规则",
          "Edits the rules",
          "commandPolicyRoutes",
        ),
      ],
    },
  ),
  part(
    "project/company-mode",
    t("公司模式", "Company mode"),
    t(
      "让一组 Agent 像公司一样分工，测试阶段。",
      "Agents organised as a company, with titles and tickets. Beta.",
    ),
    {
      status: "experimental",
      code: [
        at(
          "library/organization/src/runtime/service.ts",
          "组织的运行",
          "Runs an organization",
          "OrgService",
        ),
        at(
          "library/organization/src/cli/company.ts",
          "CLI：组织、工单与频道",
          "CLI: organizations, tickets and channels",
        ),
        at("plugins/agent-company/skills", "各个岗位的工作方法", "How each role does its job"),
      ],
      links: [doc("company-mode", "公司模式", "Company mode")],
    },
  ),

  capability(
    "agent",
    "setup",
    t("Agent", "Agent"),
    t("一组可以编辑、导出和回滚的文件。", "A set of files you can edit, export and roll back."),
    {
      more: t(
        "Agent 的行为全部写在一个文件夹里，这个文件夹叫 Agent State。你能改，另一个 Agent 也能改，自我改进正是建立在这一点上。\n\nAgent 不绑定模型：模型在开始对话时选择。",
        "Everything that decides how an Agent behaves is in one folder, its Agent State. You can edit it, and so can another Agent, which is what self-improvement builds on.\n\nAn Agent is not tied to a model. You pick the model when a conversation starts.",
      ),
      code: [
        at("library/agent/src/agent-service.ts", "创建与管理 Agent", "Creates and manages Agents"),
        at(
          "packages/server/src/services/agent-routes.ts",
          "注册 Agent 的 HTTP 接口",
          "Registers the Agent's HTTP routes",
        ),
        at(
          "library/agent/src/web/agents",
          "Agent 的页面与设置",
          "The Agents page and its settings",
        ),
        at(
          "library/agent/src/cli/agent.ts",
          "CLI：创建、导出和装插件",
          "CLI: create, export, add plugins",
        ),
        disk("agentStateDir", "Agent State", "the Agent State"),
      ],
      links: [doc("agents", "Agent 指南", "Agents guide")],
    },
  ),
  part(
    "agent/prompt-and-settings",
    t("提示词与设置", "Prompt and settings"),
    t(
      "AGENTS.md 写要求，另一个文件写参数。",
      "AGENTS.md says what you want; one more file holds the settings.",
    ),
    {
      code: [
        disk("agentsMdPath", "写给 Agent 的要求", "your instructions to the Agent"),
        disk(
          "systemConfigPath",
          "工具、模型参数与压缩设置",
          "tools, model parameters and compaction",
        ),
      ],
    },
  ),
  part(
    "agent/tools",
    t("工具与 MCP", "Tools and MCP"),
    t(
      "命令、文件和子 Agent 自带，其他用 MCP 接。",
      "Shell, files and subagents come built in. MCP adds the rest.",
    ),
    {
      code: [
        at("packages/core/src/environment/tools", "内置工具", "The built-in tools"),
        at("packages/core/src/environment/mcp", "连接 MCP 服务", "Connects MCP servers"),
      ],
      links: [doc("tools", "工具参考", "Tools reference")],
    },
  ),
  part(
    "agent/memory",
    t("记忆", "Memory"),
    t(
      "跨对话记住的事，存成你能改的 Markdown。",
      "What it remembers between chats, as Markdown you can edit.",
    ),
    {
      code: [
        disk("memoryDir", "记忆目录", "the memory folder"),
        at(
          "library/agent/src/memory-service.ts",
          "查看、导入与导出",
          "Reads, imports and exports it",
        ),
      ],
    },
  ),
  part(
    "agent/vault",
    t("密钥保险柜", "Vault"),
    t(
      "密钥交给命令使用，提示词里只有名字。",
      "Secrets go to the commands; the prompt carries only their names.",
    ),
    {
      code: [
        disk(
          "agentVaultPath",
          "只有本人可读的密钥文件",
          "the secrets file, readable by its owner only",
        ),
        at("packages/core/src/state/agent-vault.ts", "读写密钥", "Reads and writes the secrets"),
      ],
    },
  ),
  part(
    "agent/snapshots",
    t("版本与快照", "Versions and snapshots"),
    t(
      "自我改进之前先打包当前版本，可以退回。",
      "Self-improvement packs the current version first, so you can go back.",
    ),
    {
      code: [
        at(
          "library/agent/src/snapshot-service.ts",
          "保存与恢复快照",
          "Saves and restores snapshots",
          "SnapshotService",
        ),
        disk("snapshotsDir", "每个版本一个压缩包", "one archive per version"),
      ],
    },
  ),
  part(
    "agent/move",
    t("导出与导入", "Export and import"),
    t(
      "整个 Agent 打成一个包，搬到别处继续用。",
      "The whole Agent in one archive, ready to run somewhere else.",
    ),
    {
      code: [
        at(
          "library/agent/src/agent-zip.ts",
          "打包与拆包的限制",
          "Packing, unpacking and their limits",
        ),
        at("library/agent/src/cli/agent-archive.ts", "CLI：导出与导入", "CLI: export and import"),
      ],
    },
  ),

  capability(
    "model",
    "setup",
    t("模型库", "Model"),
    t(
      "接入各家模型，每段对话自己选。",
      "Connect many providers, then pick a model for each conversation.",
    ),
    {
      more: t(
        "模型按 Project 配置。一个模型由「供应商分组 + 模型 ID」两项确定，PenguinHarness 不会从名字去猜供应商。",
        "Models are set per Project. A model is named by two things together, its provider group and its id. The provider is never guessed from the id.",
      ),
      code: [
        at(
          "library/model/src/models-routes.ts",
          "读写 Project 的模型表",
          "Reads and writes the Project's model table",
        ),
        at("library/model/src/web/models", "模型库页面", "The Models page"),
        at(
          "packages/core/src/llm/generative-model.ts",
          "把请求交给 MMSP",
          "Hands each request to MMSP",
        ),
      ],
      links: [doc("models", "模型与供应商", "Models and providers")],
    },
  ),
  part(
    "model/catalog",
    t("预置目录", "Built-in catalog"),
    t(
      "常用模型的价格、上下文和能力已经填好。",
      "Prices, context sizes and abilities of common models, filled in.",
    ),
    { code: [at("library/model/src/model-catalog/catalog.ts", "预置的模型", "The preset models")] },
  ),
  part(
    "model/connect",
    t("连接账号与密钥", "Accounts and keys"),
    t("填密钥，或直接用供应商账号授权。", "Paste a key, or sign in with the provider's account."),
    {
      code: [
        at("library/model/src/model-oauth-service.ts", "账号授权", "Account sign-in"),
        at("library/model/src/model-balance.ts", "查询余额", "Reads the balance"),
      ],
    },
  ),
  part(
    "model/custom-endpoint",
    t("自己的接口", "Your own endpoint"),
    t(
      "填地址就能接本地模型，协议一键识别。",
      "Give an address to add a local model; one click finds its protocol.",
    ),
    {
      code: [
        at("library/project/src/protocol-detect.ts", "识别接口协议", "Detects the protocol"),
        at(
          "library/project/src/vision-detect.ts",
          "检测能否看图",
          "Checks whether it can see images",
        ),
      ],
    },
  ),
  part(
    "model/thinking",
    t("思考程度", "Thinking level"),
    t(
      "想得更久还是答得更快，每段对话可调。",
      "Think longer or answer sooner, set per conversation.",
    ),
    {
      code: [
        at(
          "library/model/src/model-thinking-levels.ts",
          "每个模型支持哪些档位",
          "Which levels each model has",
        ),
      ],
    },
  ),
  part(
    "model/switch",
    t("中途换模型", "Switch mid-conversation"),
    t(
      "先由原模型写好交接，再换新模型继续。",
      "The old model writes a hand-off, then the new one goes on.",
    ),
    {
      code: [
        at(
          "packages/core/src/session.ts",
          "对话内切换",
          "The switch inside a Session",
          "ModelSwitchOptions",
        ),
      ],
    },
  ),
  part(
    "model/tool-models",
    t("工具用的模型", "Models for tools"),
    t(
      "画图、语音、搜索各用哪个模型，单独选。",
      "Choose separate models for images, speech and web search.",
    ),
    {
      code: [
        at(
          "library/model/src/tool-model-bindings.ts",
          "工具与模型的对应",
          "Which model each tool uses",
        ),
        at(
          "plugins/multimodal-tools/src/tools.ts",
          "使用这些模型的工具",
          "The tools that use them",
        ),
      ],
    },
  ),

  capability(
    "plugins",
    "setup",
    t("插件市场", "Plugins"),
    t("给 Agent 或服务器装上新能力。", "Add an ability to one Agent or to the whole server."),
    {
      more: t(
        "插件的内容决定它装到哪里：Skill、钩子、MCP 服务和工作台装进某个 Agent；服务器模块装进服务器，只有管理员能装。一个插件可以两样都有。",
        "What a plugin carries decides where it goes. Skills, hooks, MCP servers and workbenches go into one Agent. Server modules go into the server, and only an admin installs them. One plugin can carry both.",
      ),
      code: [
        at("library/plugin/src/web", "插件市场页面", "The Plugins page"),
        at(
          "library/plugin/src/plugin-library.ts",
          "列出可安装的插件",
          "Lists what can be installed",
        ),
        at(
          "packages/server/src/http/routes/plugins.ts",
          "注册插件的 HTTP 接口",
          "Registers the plugin HTTP routes",
        ),
        at(
          "packages/cli/src/commands/plugin.ts",
          "CLI：构建、安装与链接",
          "CLI: build, install and link",
        ),
      ],
      links: [doc("skills", "Skill 与插件", "Skills and plugins")],
    },
  ),
  part(
    "plugins/market",
    t("浏览与搜索", "Browse"),
    t("内置插件和公开索引合成一份目录。", "Built-in plugins and the public index, in one list."),
    {
      code: [
        at("library/plugin/src/registry.ts", "读取公开索引", "Reads the public index"),
        at("library/plugin/src/market.ts", "页面上的推荐与排序", "What the page puts first"),
      ],
    },
  ),
  part(
    "plugins/import",
    t("从别处导入", "Import"),
    t("压缩包、npm 名字或 Git 链接都可以。", "From a zip, an npm name or a Git link."),
    {
      more: t(
        "给其他编码助手写的插件，可以让 Agent 先改写成 PenguinHarness 的格式再安装。改不了的部分会逐条列出。",
        "A plugin written for another coding tool can be ported first: an Agent rewrites it in PenguinHarness's format and lists what it could not carry over.",
      ),
      code: [
        at("library/plugin/src/source.ts", "识别来源", "Works out the source"),
        at("library/plugin/src/direct-install.ts", "没有 npm 时直接安装", "Installs without npm"),
      ],
    },
  ),
  part(
    "plugins/app-center",
    t("应用中心", "App Center"),
    t(
      "Agent 做的应用都在这里，像手机桌面。",
      "The apps your Agents made, laid out like a phone's home screen.",
    ),
    {
      code: [
        at("library/workbench/src/web/app-center", "应用中心页面", "The App Center page"),
        at("library/workbench/src/app-center.ts", "哪些应用放在这里", "Which apps show there"),
      ],
      links: [doc("web-app", "应用中心", "App Center")],
    },
  ),
  part(
    "plugins/workbench",
    t("工作台", "Workbenches"),
    t(
      "Agent 写的应用，改完立刻换上，可以退回。",
      "Apps an Agent writes. Edits go live at once and can be undone.",
    ),
    {
      more: t(
        "工作台的代码放在 Agent State 里。每次成功加载都会在一个 Git 仓库里留下一个版本；类型检查没通过时，旧版本继续工作。",
        "A workbench's code lives in the Agent State. Each successful load records a version in a Git repository. When the type check fails, the previous version keeps running.",
      ),
      code: [
        at(
          "library/workbench/src/service.ts",
          "编译、加载与换版",
          "Compiles, loads and swaps versions",
          "WorkbenchService",
        ),
        at("library/workbench/src/repo.ts", "版本历史", "The version history"),
        disk("workbenchesDir", "工作台的源码", "the source of each workbench"),
        disk("workbenchDataDir", "工作台的数据", "the data of each workbench"),
      ],
    },
  ),
];

const hands: MapNodeInput[] = [
  group(
    "hands",
    t("动手", "Hands on"),
    t("Agent 实际干活的地方。", "The places where an Agent does the work."),
  ),

  capability(
    "workspace",
    "hands",
    t("Workspace", "Workspace"),
    t(
      "Agent 干活的文件夹，开始对话时选定。",
      "The folder an Agent works in, chosen when the chat starts.",
    ),
    {
      more: t(
        "它可以是服务器上任何一个文件夹，开始之后不能再换。没有选时，会在 Agent 自己的目录里建一个临时的。",
        "It can be any folder on the server and cannot change once the chat has started. If you pick none, a temporary one is made inside the Agent's own directory.",
      ),
      code: [
        at(
          "library/workspace/src/workspace-guard.ts",
          "检查选中的文件夹",
          "Checks the folder you pick",
        ),
        at(
          "library/workspace/src/dirs-routes.ts",
          "注册浏览文件夹的 HTTP 接口",
          "Registers the HTTP routes for browsing folders",
        ),
        at("library/workspace/src/web/workspace-select.tsx", "选择文件夹", "The folder picker"),
        disk("workspacesDir", "临时 Workspace", "temporary Workspaces"),
      ],
    },
  ),
  part(
    "workspace/sandbox",
    t("沙箱", "Sandbox"),
    t(
      "限制能写哪里、能否联网，默认关闭。",
      "Limits where it may write and whether it may go online. Off at first.",
    ),
    {
      more: t(
        "真正执行限制的是插件，每个系统各有一个。当前机器做不到的限制会直接拒绝，不会悄悄放行。",
        "Plugins do the confining, one per operating system. A limit this machine cannot enforce is refused, never quietly dropped.",
      ),
      code: [
        at(
          "library/sandbox/src/service.ts",
          "为每条命令挑选能执行的后端",
          "Picks a backend for every command",
        ),
        at("plugins/sandbox-bwrap/src", "Linux 后端", "The Linux backend"),
        at("plugins/sandbox-seatbelt/src", "macOS 后端", "The macOS backend"),
        at("plugins/sandbox-wsl/src", "Windows 后端", "The Windows backend"),
        at("plugins/sandbox-dsh/src", "通用后端", "The portable backend"),
      ],
      links: [doc("settings", "沙箱设置", "Sandbox settings")],
    },
  ),
  part(
    "workspace/folder-skills",
    t("文件夹里的 Skill", "Skills in a folder"),
    t(
      "代码仓库自带的 Skill 可以装给 Agent。",
      "Skills a repository already carries can be installed on an Agent.",
    ),
    {
      code: [
        at(
          "library/workspace/src/directory-skills.ts",
          "查找仓库里的 Skill",
          "Finds the Skills in a repository",
        ),
      ],
    },
  ),
  part(
    "workspace/preview",
    t("网页预览", "Page preview"),
    t(
      "Agent 写的网页在隔离的地址里打开。",
      "Pages an Agent writes open at a separate, isolated address.",
    ),
    {
      code: [
        at(
          "packages/server/src/http/routes/preview.ts",
          "独立来源的预览",
          "Serves previews from an origin of their own",
        ),
      ],
    },
  ),

  capability(
    "file-browser",
    "hands",
    t("文件浏览", "File Browser"),
    t("在对话旁边查看和修改文件。", "Read and edit the files right beside the conversation."),
    {
      code: [
        at(
          "library/workspace/src/workspace-files-service.ts",
          "列出、读写与搜索文件",
          "Lists, reads, writes and searches files",
          "WorkspaceFilesService",
        ),
        at(
          "library/workspace/src/workspace-files-routes.ts",
          "文件的 HTTP 接口",
          "The HTTP routes for files",
        ),
        at("library/workspace/src/web/workspace-panel.tsx", "文件面板", "The Files panel"),
      ],
      facts: [
        {
          label: t("单个上传上限", "Largest upload"),
          from: "value:library/workspace/src/workspace-files-service.ts#MAX_UPLOAD_BYTES",
          text: t("{MB} MB", "{MB} MB"),
        },
      ],
      links: [doc("files", "文件面板", "Files panel")],
    },
  ),
  part(
    "file-browser/browse",
    t("浏览与搜索", "Browse and search"),
    t("展开目录，或用搜索框直接找到文件。", "Open the tree, or find a file with the search box."),
    {
      code: [
        at("library/workspace/src/web/workspace-tree-view.tsx", "目录树", "The tree"),
        at(
          "library/workspace/src/workspace-files-service.ts",
          "搜索文件",
          "Searches the files",
          "WorkspaceFilesService",
        ),
      ],
    },
  ),
  part(
    "file-browser/edit",
    t("预览与编辑", "Preview and edit"),
    t(
      "Agent 同时改了文件时，保存前会提醒你。",
      "If the Agent changed the file meanwhile, you are told first.",
    ),
    {
      code: [
        at(
          "library/workspace/src/web/workspace-browser.tsx",
          "预览、编辑与冲突提醒",
          "Preview, editing and the conflict notice",
        ),
      ],
    },
  ),
  part(
    "file-browser/transfer",
    t("上传与下载", "Upload and download"),
    t(
      "把文件拖进目录就能上传，单个文件可以下载。",
      "Drop files onto a folder to upload them; download any single file.",
    ),
    {
      code: [
        at(
          "library/workspace/src/byte-range.ts",
          "大文件分段下载",
          "Lets a large download continue in parts",
        ),
      ],
    },
  ),

  capability(
    "terminal",
    "hands",
    t("Terminal", "Terminal"),
    t(
      "对话旁的真终端，服务更新也不断开。",
      "A real terminal beside the chat that survives server updates.",
    ),
    {
      more: t(
        "它是给人用的终端，和 Agent 运行命令的进程分开。Agent 看不到你在这里输入什么。",
        "This terminal is for people. It is separate from the processes an Agent runs its commands in.",
      ),
      code: [
        at(
          "library/terminal/src/manager.ts",
          "管理所有终端",
          "Manages every terminal",
          "TerminalManager",
        ),
        at("library/terminal/src/routes.ts", "终端的 HTTP 接口", "The HTTP routes for terminals"),
        at("library/terminal/src/web/terminal-view.tsx", "终端界面", "The terminal view"),
      ],
      facts: [
        {
          label: t("每人最多同时打开", "Open at once, per person"),
          from: "value:library/setting/src/resource-limits.ts#DEFAULT_TERMINAL_LIMIT",
        },
      ],
    },
  ),
  part(
    "terminal/survives-updates",
    t("更新时不断开", "Survives an update"),
    t(
      "更新只换代码，终端进程交给新版本接管。",
      "An update swaps the code; the new version adopts the processes.",
    ),
    {
      code: [
        at(
          "packages/hmr/src/resources.ts",
          "保存更新期间不能断的进程",
          "Keeps what must outlive an update",
        ),
      ],
    },
  ),
  part(
    "terminal/remote",
    t("远程机器上的终端", "On another machine"),
    t(
      "已连接的机器，也能在同一处打开终端。",
      "Open one on a connected machine from the same place.",
    ),
    {
      code: [
        at("library/machine/src/terminal-relay.ts", "转接远程终端", "Relays a remote terminal"),
      ],
    },
  ),
  part(
    "terminal/penguin-command",
    t("自带 penguin 命令", "The penguin command inside"),
    t(
      "终端里的 penguin 总是指向这台服务器。",
      "Here, penguin always talks to the server you are using.",
    ),
    {
      code: [at("packages/server/src/services/cli-shim.ts", "写出启动脚本", "Writes the launcher")],
    },
  ),

  capability(
    "browser",
    "hands",
    t("Browser", "Browser"),
    t(
      "你和 Agent 共用的浏览器，随时可以接管。",
      "A browser you share with the Agent and can take over.",
    ),
    {
      more: t(
        "整个功能是一个预装的插件：服务器模块、界面、命令和 Skill 都在 browser-automation 里。Agent 在 shell 里用 penguin browser 操作网页，使用你登录好的账号。",
        "The whole feature is one preinstalled plugin: its server module, its panel, its command and its Skill are all in browser-automation. The Agent drives pages from its shell with penguin browser, in the accounts you signed in to.",
      ),
      code: [
        at(
          "plugins/browser-automation/src/server/service.ts",
          "控制网页的服务",
          "The service that drives pages",
        ),
        at(
          "plugins/browser-automation/src/server/module.ts",
          "注册 HTTP 接口",
          "Registers its HTTP routes",
        ),
        at(
          "plugins/browser-automation/src/web/browser-panel.tsx",
          "浏览器面板",
          "The Browser panel",
        ),
        at(
          "plugins/browser-automation/src/cli/index.ts",
          "CLI：penguin browser",
          "CLI: penguin browser",
        ),
      ],
      links: [doc("builtin-browser", "内置浏览器", "Built-in browser")],
    },
  ),
  part(
    "browser/built-in",
    t("内置浏览器", "Built-in browser"),
    t("只在桌面端，登录状态和系统浏览器分开。", "Desktop app only, with sign-ins of its own."),
    {
      code: [
        at(
          "packages/desktop/src/builtin-browser.ts",
          "桌面端里的浏览器",
          "The browser inside the desktop app",
        ),
      ],
    },
  ),
  part(
    "browser/own-chrome",
    t("你自己的 Chrome", "Your own Chrome"),
    t(
      "装上扩展后，Agent 只碰你交给它的标签页。",
      "With the extension, it touches only the tabs you hand it.",
    ),
    {
      code: [
        at("packages/browser-extension", "Chrome 扩展", "The Chrome extension"),
        at(
          "plugins/browser-automation/src/server/extension-hub.ts",
          "与扩展保持连接",
          "Keeps the link to the extension",
        ),
      ],
    },
  ),
  part(
    "browser/take-control",
    t("接管", "Take control"),
    t(
      "Agent 操作时锁住你的输入，一键交还。",
      "Your input is held while it works; one button gives it back.",
    ),
    {
      code: [
        at(
          "plugins/browser-automation/src/server/input-gate.ts",
          "挡住与放行输入",
          "Holds and releases input",
        ),
      ],
    },
  ),
  part(
    "browser/import",
    t("带来登录状态", "Bring your sign-ins"),
    t(
      "从常用浏览器导入登录状态和历史。",
      "Import sign-ins and history from the browser you already use.",
    ),
    {
      code: [
        at(
          "plugins/browser-automation/src/server/import",
          "读取其他浏览器的数据",
          "Reads another browser's data",
        ),
      ],
    },
  ),
];

const run: MapNodeInput[] = [
  group(
    "run",
    t("运行", "Keep running"),
    t("在哪里跑，什么时候跑，花了多少。", "Where it runs, when it runs, and what it costs."),
  ),

  capability(
    "machines",
    "run",
    t("远程机器", "Machines"),
    t("通过 SSH 让 Agent 在别的机器上干活。", "Let Agents work on other computers, over SSH."),
    {
      more: t(
        "只需要能 SSH 登录的主机。这台服务器会把自己的同一版本装过去，之后两边通过 SSH 连接说话，那台机器不用开放端口。只有管理员能使用。",
        "All it takes is a host you can reach over SSH. This server installs its own version there and talks to it through the SSH connection, so that machine opens no port. For admins only.",
      ),
      code: [
        at(
          "library/machine/src/service.ts",
          "安装、连接与重连",
          "Installs, connects and reconnects",
        ),
        at(
          "packages/server/src/machines/service.ts",
          "注册机器的 HTTP 接口",
          "Registers the HTTP routes for machines",
        ),
        at("library/machine/src/web", "机器管理页面", "The Machines page"),
      ],
      links: [doc("security", "SSH 与安全", "SSH and security")],
    },
  ),
  part(
    "machines/install",
    t("安装", "Install"),
    t(
      "把正在运行的这个版本装到对方机器上。",
      "Puts the version you are running on the other machine.",
    ),
    {
      code: [
        at("library/machine/src/install-server.ts", "远程安装", "The remote install"),
        at("library/machine/src/diagnose.ts", "安装前检查条件", "Checks what the host lacks first"),
      ],
    },
  ),
  part(
    "machines/sessions",
    t("远程对话", "Remote Sessions"),
    t(
      "在那台机器上跑的对话，用起来和本地一样。",
      "A Session running over there reads and works like a local one.",
    ),
    {
      code: [
        at(
          "library/machine/src/session-forward.ts",
          "找到对话所在的机器并转发",
          "Finds the machine that holds a Session and forwards",
        ),
      ],
    },
  ),
  part(
    "machines/offline",
    t("断线时", "When it is offline"),
    t("连不上时，仍能看到最近显示过的内容。", "You can still read the part you saw last."),
    {
      code: [
        at("library/machine/src/offline-history.ts", "离线历史", "Offline history"),
        at("library/machine/src/trace-cache.ts", "本地缓存", "The local cache"),
      ],
    },
  ),
  part(
    "machines/upgrade",
    t("一起更新", "Update together"),
    t(
      "版本不同的机器，先更新到一致才使用。",
      "A machine on another build is brought to this one before it is used.",
    ),
    { code: [at("library/machine/src/upgrade.ts", "推送同一个版本", "Pushes the same build")] },
  ),

  capability(
    "trigger",
    "run",
    t("定时任务", "Trigger"),
    t("到点把一段提示词发给 Agent。", "Send an Agent a prompt at the time you set."),
    {
      more: t(
        "现在只能按时间触发。服务没有运行时错过的时间不会补上。",
        "Time is the only trigger today. A time that passes while the server is down is not made up.",
      ),
      code: [
        at(
          "library/platform/src/scheduler.ts",
          "检查并触发",
          "Checks the clock and fires",
          "Scheduler",
        ),
        at(
          "packages/server/src/http/routes/schedules.ts",
          "注册定时任务的 HTTP 接口",
          "Registers the HTTP routes for schedules",
        ),
        at("library/session/src/web/schedules", "定时任务面板", "The Scheduled tasks panel"),
        at(
          "library/session/src/cli/schedule.ts",
          "CLI：增删改查",
          "CLI: list, add, update, remove",
        ),
        disk("scheduleDir", "每个任务一个文件", "one file per task"),
      ],
      facts: [
        {
          label: t("最短间隔", "Shortest interval"),
          from: "value:library/session/src/schedule-file.ts#MIN_PERIOD_MS",
          text: t("{minutes} 分钟", "{minutes} minutes"),
        },
      ],
      links: [doc("schedules", "定时任务", "Scheduled tasks")],
    },
  ),
  part(
    "trigger/target",
    t("发到哪里", "Where it goes"),
    t("接着同一段对话，或每次新开一段。", "Into the same conversation, or a new one each time."),
    {
      code: [
        at("library/session/src/schedule-file.ts", "任务文件的格式", "The format of a task's file"),
      ],
    },
  ),
  part(
    "trigger/create",
    t("怎么建", "How to make one"),
    t("说一句话让 Agent 建，或自己填表。", "Ask the Agent in a sentence, or fill in the form."),
    {
      code: [
        at(
          "library/session/src/web/schedules/schedule-ai-modal.tsx",
          "用一句话创建",
          "Create from a sentence",
        ),
        at(
          "library/session/src/web/schedules/schedule-form-modal.tsx",
          "手动创建",
          "Create by hand",
        ),
      ],
    },
  ),
  part(
    "trigger/busy",
    t("撞上忙时", "When the chat is busy"),
    t(
      "等对话空下来再发，最多排一次。",
      "It waits for the chat to be idle, and never queues twice.",
    ),
    {
      code: [
        at(
          "library/platform/src/scheduler.ts",
          "排队与错过的规则",
          "The rules for waiting and for missed times",
        ),
      ],
    },
  ),

  capability(
    "cost",
    "run",
    t("成本中心", "Cost"),
    t("谁用了多少 Token，花了多少钱。", "Who used how many tokens, and what that cost."),
    {
      more: t(
        "磁盘上只存 Token 数，费用在你查看时按模型表现算，所以后来补填的价格也会算到以前的请求上。\n\n能设预算上限的只有目标模式和公司模式，普通对话没有。",
        "Only token counts are stored. The cost is worked out from the model table when you look, so a price you add later also covers earlier requests.\n\nGoal mode and Company mode can stop at a budget. An ordinary conversation cannot.",
      ),
      code: [
        at(
          "library/observability/src/usage-recorder.ts",
          "记录每次请求的用量",
          "Records the usage of every request",
          "UsageRecorder",
        ),
        at(
          "library/observability/src/usage-routes.ts",
          "用量的 HTTP 接口",
          "The HTTP routes for usage",
        ),
        at("library/observability/src/web/usage", "成本中心页面", "The Cost Center page"),
        at("library/observability/src/cli/cost.ts", "CLI：查看用量与费用", "CLI: usage and cost"),
      ],
      links: [doc("usage", "成本中心", "Cost Center")],
    },
  ),
  part(
    "cost/breakdown",
    t("按 Agent 和模型看", "By Agent and by model"),
    t("请求数、成功率、Token 和费用的趋势。", "Trends of requests, success rate, tokens and cost."),
    {
      code: [
        at("library/observability/src/web/usage/usage-charts.tsx", "趋势图", "The trend charts"),
      ],
    },
  ),
  part(
    "cost/prices",
    t("价格从哪里来", "Where prices come from"),
    t(
      "取自模型表，按阶梯和时段计算。",
      "From the model table, with price tiers and off-peak hours.",
    ),
    {
      code: [
        at("packages/core/src/state/usage-cost.ts", "把用量换算成费用", "Turns usage into cost"),
        at("library/model/src/off-peak-schedule.ts", "按时段的价格", "Prices by time of day"),
      ],
    },
  ),
  part(
    "cost/tools",
    t("工具的花费", "What tools spend"),
    t(
      "画图、语音和搜索单独列出，也计入总额。",
      "Images, speech and search are listed apart and counted in.",
    ),
    {
      code: [
        at("library/observability/src/web/usage/tool-requests.tsx", "工具请求", "Tool requests"),
      ],
    },
  ),
  part(
    "cost/errors",
    t("错误记录", "Errors"),
    t(
      "服务器出过的错，同一天的合并成一行。",
      "What went wrong in the server, repeats of a day on one row.",
    ),
    { code: [at("library/observability/src/error-recorder.ts", "记录错误", "Records errors")] },
  ),

  capability(
    "resources",
    "run",
    t("任务管理器", "Resources"),
    t("正在运行什么，磁盘被什么占用。", "What is running now, and what fills the disk."),
    {
      more: t(
        "由几个预装插件组成：任务管理器看进程，存储看磁盘，备份负责保存和搬家。\n\n备份不包含账号、密钥、机器人绑定、Workspace 文件夹和用量记录。",
        "It is made of preinstalled plugins: Task Manager for processes, Storage for the disk, Backup for keeping a copy or moving to another server.\n\nA backup leaves out accounts, keys, bot bindings, Workspace folders and usage history.",
      ),
      code: [
        at(
          "plugins/task-manager/src/server/module.ts",
          "注册任务树的 HTTP 接口",
          "Registers the HTTP routes for the task tree",
        ),
        at("plugins/task-manager/src/web", "任务管理器页面", "The Task Manager page"),
      ],
    },
  ),
  part(
    "resources/tree",
    t("运行中的任务", "What is running"),
    t(
      "页面开出了哪些对话，对话又启动了哪些进程。",
      "Which page opened which chat, and which processes it started.",
    ),
    {
      code: [
        at(
          "plugins/task-manager/src/server/tree.ts",
          "把页面、对话和进程连成树",
          "Joins pages, chats and processes into a tree",
        ),
      ],
    },
  ),
  part(
    "resources/cpu-and-memory",
    t("CPU 与内存", "CPU and memory"),
    t(
      "管理员打开采样后，才显示每个进程的占用。",
      "Shown per process once an admin turns sampling on.",
    ),
    {
      code: [
        at(
          "plugins/task-manager/src/server/proc.ts",
          "按系统选择采样方式",
          "Picks how to sample on each system",
        ),
      ],
    },
  ),
  part(
    "resources/storage",
    t("存储", "Storage"),
    t(
      "看清空间用在哪，只清理能重新生成的。",
      "See where the space went; clean only what can be made again.",
    ),
    {
      code: [
        at("plugins/storage/src/server/module.ts", "测量与清理", "Measures and cleans"),
        at("plugins/storage/src/cli/index.ts", "CLI：penguin storage", "CLI: penguin storage"),
      ],
    },
  ),
  part(
    "resources/backup",
    t("备份与搬家", "Backup and move"),
    t(
      "设置、Agent 和对话装进一个文件，不含密钥。",
      "Settings, Agents and chats in one file, without the secrets.",
    ),
    {
      code: [
        at("plugins/backup/src/server", "按部分备份与恢复", "Backs up and restores part by part"),
        at("plugins/backup/src/cli/index.ts", "CLI：penguin backup", "CLI: penguin backup"),
      ],
    },
  ),
];

/** Not built yet: drawn dashed, and only with the "Planned" switch on. */
const planned = (id: string, title: Text, line: Text, why: Text): MapNodeInput =>
  part(id, title, line, { status: "planned", more: why });

const ideas: MapNodeInput[] = [
  planned(
    "file-browser/review-changes",
    t("审阅改动", "Review changes"),
    t(
      "逐处查看这一轮改了什么，就地提意见。",
      "See what a turn changed, piece by piece, and comment on it.",
    ),
    t(
      "现在每次修改的差异分散在各自的工具调用里，没有一处能看完这一轮的全部改动，也不能针对某一行提意见。",
      "Today each edit shows its difference inside its own tool call. No one place shows everything a turn changed, and you cannot comment on a line.",
    ),
  ),
  planned(
    "workspace/undo-changes",
    t("撤销一轮改动", "Undo a turn"),
    t("把文件恢复到这一轮开始之前。", "Put the files back to how they were before this turn."),
    t(
      "现在可以分叉对话，但文件不会跟着回去。没有用 Git 的文件夹，改错了很难找回。",
      "Forking brings the conversation back but not the files. In a folder without Git, a wrong edit is hard to recover from.",
    ),
  ),
  planned(
    "workspace/separate-copies",
    t("各改各的副本", "A copy for each chat"),
    t(
      "几段对话同时改一个仓库，互不覆盖。",
      "Several chats change one repository without colliding.",
    ),
    t(
      "现在同一个仓库里的两段对话改的是同一批文件，想并行只能自己准备多份代码。",
      "Two chats in one repository edit the same files today. To work in parallel you have to prepare the copies yourself.",
    ),
  ),
  planned(
    "trigger/events",
    t("事件触发", "Start on an event"),
    t("收到新 Issue、邮件或回调时开始工作。", "Start work on a new issue, an email or a webhook."),
    t(
      "现在只能按时间触发，想及时响应就得频繁空跑。",
      "Time is the only trigger today, so reacting quickly means running often for nothing.",
    ),
  ),
  planned(
    "chat/automatic-approval",
    t("自动判断审批", "Ask only when it matters"),
    t(
      "由模型先看一遍，有风险的才来问你。",
      "A model looks first, and only risky calls come to you.",
    ),
    t(
      "全部放行不放心，每次询问又太频繁。安全策略能拦住写好的规则，拦不住没想到的情况。",
      "Approving everything is uneasy and asking every time is tiring. The security policy stops what you wrote a rule for, not what you did not think of.",
    ),
  ),
  planned(
    "session/needs-you",
    t("等你处理", "Waiting for you"),
    t(
      "把需要你回答的对话集中到一处。",
      "One list of the conversations that need an answer from you.",
    ),
    t(
      "同时开着很多对话时，要逐个点开才知道哪个在等你、哪个已经做完。",
      "With many chats open, you have to look into each one to see which is waiting and which is done.",
    ),
  ),
  planned(
    "cost/limits",
    t("花费上限", "Spending limits"),
    t(
      "给 Project 或 Agent 设上限，到了就停。",
      "Give a Project or an Agent a limit, and stop there.",
    ),
    t(
      "目标模式和公司模式已经有预算，普通对话和定时任务还没有。",
      "Goal mode and Company mode have budgets. Ordinary chats and scheduled tasks do not.",
    ),
  ),
  planned(
    "world/voice",
    t("听懂语音", "Voice messages"),
    t(
      "飞书和 Telegram 的语音也能直接交代工作。",
      "Hand over work by voice in Feishu and Telegram too.",
    ),
    t(
      "现在只有 QQ 和微信的语音能用，靠的是平台自带的转写。",
      "Voice works in QQ and WeChat only, through the transcript those apps provide.",
    ),
  ),
  planned(
    "project/finer-roles",
    t("更细的权限", "Finer roles"),
    t("只能看、能用、能改，分开授予。", "Separate the right to look, to use and to change."),
    t(
      "现在只有所有者和成员，成员都能新建 Agent、删除对话。",
      "There are only owners and members today, and every member can create Agents and delete conversations.",
    ),
  ),
];

export const nodes: MapNodeInput[] = [
  {
    id: "capabilities",
    parent: null,
    kind: "region",
    title: t("能力", "Capabilities"),
    line: t(
      "从说一句话，到让它长期自己运行。",
      "From saying one sentence to leaving it to run on its own.",
    ),
    status: "shipped",
    weight: 1,
    stat: { label: t("项能力", "capabilities"), from: "count:capabilities" },
  },
  ...talk,
  ...setup,
  ...hands,
  ...run,
  ...ideas,
];

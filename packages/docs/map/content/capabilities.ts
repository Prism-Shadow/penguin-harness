import type { CodeRef, FactRef, MapNodeInput, Text } from "../src/types";
import { footprints } from "./footprints";

/** Capabilities: what a person can do with it, in five groups, in the order they are shown. */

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
  "app-center": "/api/projects/:projectId/app-center",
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
  ...footprints[id],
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
    t("你怎样把事情交给 AI，它怎样回答你。", "How you hand work to an AI, and how it answers."),
  ),

  capability("chat", "talk", t("Chat", "Chat"), t("说一句，AI 动手做", "Say it, the AI does it"), {
    more: t(
      "像聊天一样交代工作：查资料、写文件、改代码都行。AI 做的每一步都写在对话里；做到一半，你也可以补充要求，或者叫停。\n\n关掉网页，工作不会停，回来看结果就行。",
      "Give it work the way you would write to a colleague: look something up, write a document, change some code. Every step shows in the chat, and you can add to the request or stop it halfway.\n\nClose the page and the work goes on. Come back for the result.",
    ),
    caution: t(
      "默认情况下它不问就动手，会改文件、运行命令；可以改成先问你。",
      "By default it changes files and runs commands without asking. You can have it ask first.",
    ),
    begin: [
      t("点「新建对话」，选好文件夹和模型。", "Select New chat, then choose a folder and a model."),
      t(
        "想让它先问你，就在输入框旁的权限菜单里选「总是询问」。",
        "To be asked first, choose Always ask in the permission menu beside the message box.",
      ),
      t(
        "写下想做的事，按发送。做到一半也能补充或叫停。",
        "Write what you want done and send it. You can add to it or stop it at any time.",
      ),
    ],
    wires: ["file:uploads", "skill:agent-development/penguin-orchestration"],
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
    links: [doc("chat", "对话指南", "Chat guide")],
  }),
  part(
    "chat/steering",
    t("插话、排队、打断", "Add to it, queue or interrupt"),
    t(
      "AI 正忙时也能发消息：插进去、排队等，或让它停下。",
      "Write while the AI is busy: slip it in, let it wait, or stop the work.",
    ),
    {
      more: t(
        "插话会在它的下一步送到；排队的消息等这次做完再发；打断会立即停下，再带着新消息继续。",
        "A message slipped in reaches it at its next step. A queued one waits until this run is done. An interrupt stops the run at once and goes on from your message.",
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
    "chat/attachments",
    t("图片、录音和文件", "Pictures, recordings and files"),
    t(
      "拖进对话就能发；录音要选听得懂声音的模型。",
      "Drop them into the chat. Recordings need a model that can listen.",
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
    "chat/approvals",
    t("动手前先问你", "Ask before acting"),
    t(
      "可以让 AI 每做一步先问你；默认不问，直接做。",
      "The AI can ask before each action. By default it goes ahead without asking.",
    ),
    {
      more: t(
        "有四种选择：全部放行、只读放行、总是询问、全部拒绝。对话进行中随时可以换。",
        "There are four settings: approve everything, approve what only reads, always ask, deny everything. Change it at any point in a chat.",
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
    "chat/goal-and-plan",
    t("目标模式与计划模式", "Goal mode and Plan mode"),
    t(
      "给个目标，让 AI 一轮轮做下去；或先谈好计划再动手。",
      "Give it a goal to keep working at, or agree on a plan before it starts.",
    ),
    {
      more: t(
        "目标模式每做完一轮就检查一次，没达成就接着做，直到完成、卡住或用完预算。计划模式先和你讨论做法，再动手。",
        "Goal mode checks after each round and carries on until the goal is met, it is stuck, or the budget is used up. Plan mode talks the approach over with you first.",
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
    t("子 Agent：叫来帮手", "Subagents: helpers"),
    t(
      "事情多时，AI 可以再叫几个帮手，各做一部分。",
      "For a big job the AI can call in helpers, each with a part of the work.",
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

  capability("a2ui", "talk", t("A2UI", "A2UI"), t("回答里的表单和图表", "Forms and charts"), {
    more: t(
      "AI 要问你时，可以摆出选项或表单，你点一点就好，不用打字。选好的内容先填进输入框，还能改，按发送才算数。\n\n在命令行和聊天软件里，同样的内容会显示成文字。",
      "When the AI needs to know something, it can offer choices or a form, so you click instead of typing. What you pick goes into the message box first, and nothing is sent until you press Send.\n\nIn the command line and in chat apps, the same content reads as plain text.",
    ),
    wires: ["plugin:a2ui"],
    code: [
      at("packages/a2ui/src/catalog.ts", "所有块的类型和上限", "Every block type and its limits"),
      at("packages/ui/src/components/content/a2ui", "把块画成组件", "Draws the blocks"),
    ],
    links: [doc("chat", "对话指南：富输出组件", "Chat guide: rich output")],
  }),
  part(
    "a2ui/choices-and-forms",
    t("选项与表单", "Choices and forms"),
    t(
      "AI 问你时，点选就行，发送之前还能改。",
      "When the AI asks, click an answer. You can still change it before sending.",
    ),
    {
      code: [
        at("packages/a2ui/src/form.ts", "表单的字段与校验", "Form fields and their checks"),
        at("packages/a2ui/src/options.ts", "选项", "Choices"),
      ],
    },
  ),
  part(
    "a2ui/charts",
    t("图表与流程图", "Charts and diagrams"),
    t("数字画成图表，过程画成流程图。", "Numbers become charts, and processes become diagrams."),
    {
      code: [
        at("packages/a2ui/src/chart.ts", "图表的数据格式", "The data format of charts"),
        at("packages/a2ui/src/mermaid.ts", "流程图", "Diagrams"),
      ],
    },
  ),
  part(
    "a2ui/steps",
    t("步骤与提示", "Steps and warnings"),
    t(
      "要你动手的事一步步写清，该小心的提前说。",
      "What you have to do, step by step, with a warning before a risky one.",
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
    "a2ui/widgets",
    t("小组件", "Widgets"),
    t(
      "天气、时钟、倒计时，直接显示在回答里。",
      "Weather, clocks and countdowns, right inside the answer.",
    ),
    {
      code: [at("packages/a2ui/src/catalog.ts", "小组件的数据格式", "The data format of widgets")],
    },
  ),
  part(
    "a2ui/fallback",
    t("文字版本", "Plain-text version"),
    t(
      "在聊天软件里看，同样的内容变成文字。",
      "In a chat app or the command line, the same content reads as text.",
    ),
    {
      code: [at("packages/a2ui/src/fallback.ts", "把块写成文字", "Writes a block as text")],
    },
  ),
];

const manage: MapNodeInput[] = [
  group(
    "manage",
    t("管理", "Manage"),
    t(
      "在哪台电脑、哪个文件夹，由谁来做，做到哪里。",
      "On which computer, in which folder, who does it, and how far it got.",
    ),
  ),

  capability(
    "machines",
    "manage",
    t("远程机器", "Machines"),
    t("在别的电脑上运行", "On other computers"),
    {
      more: t(
        "实验室的服务器、有显卡的主机，只要能通过 SSH 登录，就可以连上。之后在那边做的事，和在本地做一样看、一样聊。\n\n连接机器要用管理员账号。自己一个人用时，管理员就是你。",
        "A lab server or a machine with a graphics card: if you can log in to it over SSH, you can connect it. You then watch and chat as if the work were done here.\n\nOnly an admin can connect machines. If you use it on your own, the admin is you.",
      ),
      caution: t(
        "模型的密钥会存到那台电脑上，只连接你信得过的。",
        "The keys of your models are stored on that computer, so connect only one you trust.",
      ),
      begin: [
        t("打开「机器管理」，点「添加机器」。", "Open Machines and select Add machine."),
        t(
          "填那台电脑的地址和登录方式，点「添加」，它会自动安装并连上。",
          "Enter its address and how to sign in, then select Add. It installs and connects by itself.",
        ),
        t(
          "新建对话，选文件夹时先选那台机器，再选上面的文件夹。",
          "Start a new chat. When you choose the folder, pick that machine first.",
        ),
      ],
      wires: ["file:machines"],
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
      links: [doc("security", "远程机器与安全", "Remote machines and security")],
    },
  ),
  part(
    "machines/install",
    t("自动安装", "Installs itself"),
    t(
      "填好登录方式，它会把自己装到那台电脑上。",
      "Enter the login, and PenguinHarness installs itself on the other computer.",
    ),
    {
      more: t(
        "装之前可以先检查那台电脑缺什么。它不用对外开放端口。",
        "You can check first what the other computer lacks. It does not have to open a port.",
      ),
      code: [
        at("library/machine/src/install-server.ts", "远程安装", "The remote install"),
        at("library/machine/src/diagnose.ts", "安装前检查条件", "Checks what the host lacks first"),
      ],
    },
  ),
  part(
    "machines/sessions",
    t("远程对话", "Chats over there"),
    t(
      "对话在那边运行，在这边看，用起来和本地一样。",
      "The chat runs over there and shows here, just like a local one.",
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
    t("断线时", "When the line drops"),
    t(
      "连不上时，最近看过的内容还能看。",
      "When the connection drops, you can still read what you saw last.",
    ),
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
      "两边版本不同时，先更新到一致再用。",
      "If the versions differ, the other computer is updated before it is used.",
    ),
    {
      code: [at("library/machine/src/upgrade.ts", "推送同一个版本", "Pushes the same build")],
    },
  ),

  capability("project", "manage", t("Project", "Project"), t("多人共用的空间", "A shared space"), {
    more: t(
      "一个 Project 是一个独立的空间，里面的人共用同一批 Agent、模型和规则。手上有几件不相干的事，就各开一个；要和同事合作，就把他们加进来。",
      "A Project is a space of its own: the people in it share the same assistants, models and rules. Keep unrelated work in separate Projects, and add colleagues to the ones you share.",
    ),
    wires: [
      "file:projects/<project>/organizations/<org>",
      "file:projects/<project>/.project_config.toml",
    ],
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
      disk("projectConfigPath", "Project 的配置文件", "the Project's config file"),
    ],
    links: [doc("web-app", "Web App 指南", "Web App guide")],
  }),
  part(
    "project/members",
    t("成员", "Members"),
    t(
      "把同事加进来一起用；不是成员就打不开。",
      "Add colleagues to share it. Nobody else can open it, not even an admin.",
    ),
    {
      more: t(
        "只有两种角色：创建它的人是所有者，其他人是成员。改模型、改规则和增减成员，只有所有者能做。",
        "There are two roles. Whoever made the Project owns it, and everybody else is a member. Only the owner changes models, rules and who is in it.",
      ),
      code: [
        at("library/project/src/access.ts", "判断谁能访问", "Decides who may enter"),
        at("library/project/src/members-routes.ts", "增减成员", "Adds and removes members"),
      ],
    },
  ),
  part(
    "project/security-policy",
    t("安全策略", "Security policy"),
    t(
      "指定哪些命令要先问你，哪些不准做。默认关闭。",
      "Say which commands must ask you first and which are refused. Off by default.",
    ),
    {
      more: t(
        "它比对话里的设置更优先：即使那里选了全部放行，碰到规则里的命令也会停下。",
        "It outranks the setting in a chat: even one that approves everything stops at a command on the list.",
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
      "让一群 Agent 像公司一样分工合作，测试阶段。",
      "A group of Agents works like a company, with roles and tickets. In beta.",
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
  part(
    "project/config",
    t("配置文件", "The config file"),
    t(
      "模型、密钥和插件清单，都存在一个文件里。",
      "Models, keys and the list of plugins are kept in one file.",
    ),
    {
      code: [
        disk("projectConfigPath", "Project 的配置文件", "the Project's config file"),
        at("library/project/src/project-config-service.ts", "读写这个文件", "Reads and writes it"),
      ],
    },
  ),

  capability("agent", "manage", t("Agent", "Agent"), t("各有专长的助手", "Helpers with skills"), {
    more: t(
      "写清它负责什么、注意什么，再装上需要的本领，它就成了做某件事的专门助手。可以自己建，也可以说一句话，让现有的 Agent 替你建。\n\n还可以给它出几道题，让它照着分数改进自己，得分更高的版本才留下。",
      "Say what it is for and what to watch out for, add the abilities it needs, and you have an assistant for that job. Set it up yourself, or describe it in a sentence and let an existing Agent do it.\n\nYou can also give it a set of test tasks and let it improve itself: a new version stays only if it scores higher.",
    ),
    wires: [
      "library:agent-api",
      "command:config vault",
      "file:projects/<project>/agents/<agent>/shared_env",
      "skill:agent-development/agent-initialization",
      "skill:agent-development/penguin-config",
      "skill:agent-development/penguin-orchestration",
      "skill:agent-development/penguin-sdk",
      "extensions/skills/skill-porting/agent-porting",
      "plugin:rsi-workbench",
      "plugin:default-rsi-toolkit",
      "plugin:continual-learning",
    ],
    code: [
      at("library/agent/src/agent-service.ts", "创建与管理 Agent", "Creates and manages Agents"),
      at(
        "packages/server/src/services/agent-routes.ts",
        "注册 Agent 的 HTTP 接口",
        "Registers the Agent's HTTP routes",
      ),
      at("library/agent/src/web/agents", "Agent 的页面与设置", "The Agents page and its settings"),
      at(
        "library/agent/src/cli/agent.ts",
        "CLI：创建、导出和装插件",
        "CLI: create, export, add plugins",
      ),
      disk("agentStateDir", "Agent State", "the Agent State"),
    ],
    links: [doc("agents", "Agent 指南", "Guide to Agents")],
  }),
  part(
    "agent/prompt-and-settings",
    t("给它的要求", "Its instructions"),
    t(
      "用平常的话写清它该做什么、怎么做，随时能改。",
      "Say in plain words what it should do and how. Change it at any time.",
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
    "agent/memory",
    t("记忆", "Memory"),
    t(
      "把值得记的事记下来，下次照做；你能查看和删除。",
      "It notes what is worth remembering for next time. You can read and delete it.",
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
    "agent/snapshots",
    t("自我改进与退回", "Improving itself, and going back"),
    t(
      "照着分数改进自己；改之前先存旧版，没变好就退回。",
      "It improves by its test scores, and goes back if a change does not help.",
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
      "整个 Agent 打成一个文件，搬到别的电脑继续用。",
      "Pack the whole Agent into one file and use it on another computer.",
    ),
    {
      more: t(
        "密钥不会装进去，搬过去之后要重新填。",
        "Keys are left out. Enter them again at the other end.",
      ),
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
  part(
    "agent/tools",
    t("它会用的工具", "The tools it uses"),
    t(
      "会运行命令、读写文件，也能接上别的网站和软件。",
      "It runs commands, edits files, and can connect to other sites and programs.",
    ),
    {
      more: t(
        "接别的服务，用的是一种叫 MCP 的通用方式：对方提供 MCP，就能接上。",
        "Other services are connected in a common way called MCP: one that offers it can be connected.",
      ),
      code: [
        at("packages/core/src/environment/tools", "内置工具", "The built-in tools"),
        at("packages/core/src/environment/mcp", "连接 MCP 服务", "Connects MCP servers"),
      ],
      links: [doc("tools", "工具参考", "Tools reference")],
    },
  ),
  part(
    "agent/vault",
    t("密钥保险柜", "A safe for passwords and keys"),
    t(
      "登录别的服务要用的密钥放这里，告诉 AI 的只有名字。",
      "Keep the keys it needs for other services here. The AI is told only their names.",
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

  capability(
    "workspace",
    "manage",
    t("Workspace", "Workspace"),
    t("干活的文件夹", "The working folder"),
    {
      more: t(
        "开始对话前选好文件夹：资料放在那里，做出的文件也在那里。没想好可以不选，会给它一个临时的。对话开始后就不能换了。\n\n想管得更严，可以打开「沙箱」，也就是给 AI 划定活动范围。打开后，它只能改这个文件夹里的文件；别处的文件仍然读得到，但改不了。",
        "Choose the folder before the chat begins: your material goes there, and so does what the AI makes. Choose none and it gets a temporary one. Once the chat has begun, the folder stays.\n\nTo hold it tighter, turn on the sandbox, which sets limits to where the AI may work. With it on, the AI can change files in this folder only. It can still read files elsewhere, but not change them.",
      ),
      caution: t(
        "没打开沙箱时（默认如此），AI 能读也能改电脑上别处的文件。",
        "Until you turn on the sandbox, the AI can both read and change files elsewhere on the computer.",
      ),
      begin: [
        t(
          "点「新建对话」，再点输入框上方的文件夹按钮，选一个文件夹。",
          "Select New chat, then the folder button above the message box, and choose a folder.",
        ),
        t(
          "想管得更严，就在「设置」的「Agent 运行沙箱」页打开开关。",
          "To hold it tighter, open Settings, go to Agent Sandbox and turn on the switch.",
        ),
        t(
          "沙箱只有管理员能开，自己一个人用时就是你；它只管之后新建的对话。",
          "Only an admin can do that; on your own, that is you. It counts for chats you start afterwards.",
        ),
      ],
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
      ],
      links: [doc("chat", "对话指南：开始对话", "Chat guide: start a chat")],
    },
  ),
  part(
    "workspace/any-folder",
    t("选文件夹", "Choosing the folder"),
    t(
      "电脑上的文件夹都能选；不选就给一个临时的。",
      "Any folder on the computer will do. Choose none and it gets a temporary one.",
    ),
    {
      code: [
        at("library/workspace/src/web/workspace-select.tsx", "选择文件夹", "The folder picker"),
        disk("workspacesDir", "临时 Workspace", "temporary Workspaces"),
      ],
    },
  ),
  part(
    "workspace/preview",
    t("查看网页效果", "See the page it made"),
    t("AI 做的网页，点开就能看效果。", "Open a page the AI made and see how it looks."),
    {
      more: t(
        "网页在隔离的地址里打开，碰不到你的登录状态。",
        "The page opens at a separate address, away from your sign-in.",
      ),
      code: [
        at(
          "packages/server/src/http/routes/preview.ts",
          "独立来源的预览",
          "Serves previews from an origin of their own",
        ),
      ],
    },
  ),
  part(
    "workspace/sandbox",
    t("沙箱：给 AI 划定范围", "Sandbox: limits for the AI"),
    t(
      "默认关闭。打开后，别处的文件 AI 只能读，不能改。",
      "Off by default. Once on, the AI can read files elsewhere but not change them.",
    ),
    {
      more: t(
        "它还能限制 AI 上网。在「设置」的「Agent 运行沙箱」页打开，要用管理员账号；自己一个人用时，管理员就是你。\n\n连读都不想让它读的地方，可以在那里列为屏蔽路径。电脑做不到的限制会直接报错，不会悄悄放行。",
        "It can limit going online too. An admin turns it on under Agent Sandbox in Settings; if you use it on your own, the admin is you.\n\nPlaces the AI should not even read can be listed there as masked paths. A limit this computer cannot enforce is refused, never quietly dropped.",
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
    t("文件夹自带的做事说明", "Instructions that come with a folder"),
    t(
      "文件夹里若带着做事说明（Skill），新建助手时可以装上。",
      "If a folder holds how-to notes for AI (Skills), a new assistant can take them.",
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

  capability(
    "session",
    "manage",
    t("Session", "Session"),
    t("可续聊的对话记录", "Chats to pick up again"),
    {
      more: t(
        "对话都列在左边，点开哪段就接着哪段说，不用从头交代。想试别的做法，就把对话复制到之前的某条回答为止，从那里另说，原来的不动。\n\n聊得很长时，AI 会先把前面的内容写成摘要再继续，原文仍然完整保存。",
        "Your chats are listed on the left. Open one and go on from there, with nothing to explain again. To try something else, copy the chat up to an earlier answer and leave the first one alone.\n\nWhen a chat gets very long, the AI writes a summary of it and goes on. The original text is kept.",
      ),
      caution: t(
        "复制出来的对话和原来的用同一个文件夹；文件不会变回以前的样子。",
        "A copied chat uses the same folder as the first one. The files do not go back to how they were.",
      ),
      wires: ["skill:agent-development/penguin-orchestration"],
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
      links: [
        doc("chat", "对话指南：整理对话列表", "Chat guide: your list of chats"),
        doc("sessions-and-traces", "Session 与 Trace（细节）", "Sessions and Traces, in detail"),
      ],
    },
  ),
  part(
    "session/resume",
    t("接着说", "Pick up again"),
    t(
      "关机或更新之后，打开旧对话就能继续。",
      "After a restart or an update, open the old chat and carry on.",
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
    t("复制对话（分叉）", "Copy a chat (fork)"),
    t(
      "把对话复制到某条回答为止，另试一种做法，原来的不变。",
      "Copy a chat up to an earlier answer and go on from there. The first one stays.",
    ),
    {
      more: t(
        "分叉复制的是对话。文件夹里的文件两边共用，不会回到当时的样子。",
        "A fork copies the chat. Both sides share the files in the folder, which do not go back to how they were.",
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
    "session/background",
    t("后台任务", "Background work"),
    t(
      "耗时的活放到后台，AI 先做别的，做完再回来说。",
      "Slow work moves to the background, and the AI hears when it is done.",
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
      "不想看到的对话先收起来，以后还能找回。",
      "Put old chats out of sight and bring them back when you need them.",
    ),
    {
      more: t(
        "由程序打开的对话，一开始就在归档里，不会挤占左边的列表。",
        "Chats opened by a program start out archived, so they do not crowd the list.",
      ),
      code: [
        at(
          "library/session/src/archived-sessions-service.ts",
          "归档页与批量操作",
          "The archive page and its batch actions",
        ),
      ],
    },
  ),
  part(
    "session/compaction",
    t("压缩：长对话写成摘要", "Compaction: long chats summed up"),
    t(
      "对话太长时，AI 写好摘要再继续，原文仍在。",
      "When a chat gets too long, the AI sums it up and goes on. The original stays.",
    ),
    {
      more: t(
        "需要以前的细节时，它可以回到原文里去查。",
        "When it needs an earlier detail, it can look it up in the original.",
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
    "session/trace",
    t("Trace：完整记录", "Trace: the full record"),
    t(
      "AI 说过什么、做过什么，逐条记下，可以导出。",
      "All the AI said and did, noted step by step. You can export it.",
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
];

const core: MapNodeInput[] = [
  group(
    "core",
    t("核心组件", "Core"),
    t(
      "用哪个模型，会哪些本领，花了多少。",
      "Which model, which abilities and apps, and what it all takes.",
    ),
  ),

  capability("model", "core", t("模型库", "Model"), t("接入各家模型", "Any model, your key"), {
    more: t(
      "模型是 AI 的大脑，由 DeepSeek、OpenAI、Google 这样的公司提供。大多数公司会给你一个密钥：一长串字符，像密码一样。在那家公司的网站上注册后就能领到，复制过来便能用。\n\nTokenDance 和 Penguin Go 不用找密钥：点「连接」，登录就行。装在自己电脑上的模型也可以接。\n\n能力强的通常也更贵。小事选便宜的就好，对话进行到一半也能换。",
      "A model is the brain of the AI, offered by companies such as OpenAI, Google and DeepSeek. Most of them give you a key: a long code that works like a password. You get it on the company's own website once you have signed up, and copy it here.\n\nTokenDance and Penguin Go need no key from you: select Connect and sign in. A model on your own computer works too.\n\nThe most capable ones usually cost more. Take a cheaper one for small jobs, and change it in the middle of a chat if you like.",
    ),
    caution: t(
      "用哪家的模型，对话内容就会发给哪家，费用也由它向你收。",
      "Your chats are sent to the company whose model you use, and that company bills you.",
    ),
    begin: [
      t(
        "打开「模型库」。有「未连接」字样的几家，点它登录就行，不用密钥。",
        "Open Models. Where a company shows Not connected, select that and sign in; you need no key.",
      ),
      t(
        "别家点「设置」、「分组设置…」、「前往密钥管理」，注册后把密钥复制回来保存。",
        "For the others: Settings, Group settings…, Manage keys. Sign up there, copy the key back here and save.",
      ),
      t(
        "在「默认模型设置」里选一个模型，新对话就会用它。",
        "Pick a model in Default model settings, and new chats will use it.",
      ),
    ],
    wires: [
      "command:config model",
      "file:projects/<project>/.project_config.toml",
      "skill:agent-development/penguin-config",
      "skill:agent-development/unified-llm-api",
      "skill:model-development/ollama",
      "skill:model-development/vllm",
    ],
    code: [
      at(
        "library/model/src/models-routes.ts",
        "读写 Project 的模型表",
        "Reads and writes the Project's model table",
      ),
      at(
        "library/project/src/cli/config-model.ts",
        "CLI：直接修改模型和密钥",
        "CLI: edit models and keys in the files",
      ),
      at("library/model/src/web/models", "模型库页面", "The Models page"),
      at(
        "packages/core/src/llm/generative-model.ts",
        "把请求交给 MMSP",
        "Hands each request to MMSP",
      ),
    ],
    links: [doc("models", "模型与供应商", "Models and providers")],
  }),
  part(
    "model/connect",
    t("连接账号与密钥", "Accounts and keys"),
    t(
      "填入密钥就能用；有几家不用密钥，登录就行。",
      "Paste a key and it is ready. With a few companies you just sign in.",
    ),
    {
      code: [
        at("library/model/src/model-oauth-service.ts", "账号授权", "Account sign-in"),
        at("library/model/src/model-balance.ts", "查询余额", "Reads the balance"),
      ],
    },
  ),
  part(
    "model/switch",
    t("中途换模型", "Switch halfway"),
    t(
      "对话到一半也能换，原来的模型会先写好交接。",
      "Change it during a chat. The old model first writes a summary for the new one.",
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
    "model/thinking",
    t("思考程度", "How long it thinks"),
    t(
      "难题让它多想一会，小事让它快点答。",
      "More thought for hard questions, quick answers for easy ones.",
    ),
    {
      more: t("能选哪几档，由所用的模型决定。", "Which levels there are depends on the model."),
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
    "model/custom-endpoint",
    t("自己的模型", "Your own model"),
    t(
      "装在自己电脑上的模型，填上地址就能接进来。",
      "A model that runs on your own computer joins by its address.",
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
    "model/catalog",
    t("预置模型", "Ready-made list"),
    t(
      "常用模型的价格和能力都已填好，补上密钥就能用。",
      "Prices and abilities of common models are filled in. Just add your key.",
    ),
    {
      code: [at("library/model/src/model-catalog/catalog.ts", "预置的模型", "The preset models")],
    },
  ),
  part(
    "model/tool-models",
    t("画图、语音和搜索的模型", "Models for images, speech, search"),
    t(
      "画图、语音和搜索各用哪个模型，可以单独选。",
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
    "core",
    t("插件市场", "Plugins"),
    t("给 AI 的应用商店", "An app store for the AI"),
    {
      more: t(
        "想让它做幻灯片、分析数据或搜索网页，装上对应的插件就行。自带的默认 Agent 已经装好大部分，自己新建的要另外挑。",
        "To have it make slides, analyse data or search the web, install the plugin for it. The default Agent comes with most of them. For an Agent you make yourself, choose the ones it needs.",
      ),
      caution: t(
        "插件会改变 AI 的做法，有些还会在电脑上运行程序；只装信得过的。",
        "A plugin changes how the AI works, and some run programs on your computer. Install only what you trust.",
      ),
      wires: [
        "command:exec",
        "command:agent plugin",
        "library:toolchain",
        "package:web-plugin",
        "package:skills",
        "file:projects/<project>/agents/<agent>/agent_state/skills",
        "file:projects/<project>/agents/<agent>/agent_state/hooks",
        "file:plugins",
        "file:.cache",
        "skill:agent-development/penguin-plugin",
        "extensions/skills/skill-porting/skill-porting",
        "extensions/skills/skill-porting/plugin-porting",
        "plugin:penguin-testing-electron",
      ],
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
    t("浏览与安装", "Browse and install"),
    t(
      "按用途挑，点「安装」，再选装给哪个 Agent。",
      "Look through them by use, select Install, and choose which Agent gets it.",
    ),
    {
      more: t(
        "影响整台服务器的插件，只有管理员能装。",
        "A plugin that changes the whole server can only be installed by an admin.",
      ),
      code: [
        at("library/plugin/src/registry.ts", "读取公开索引", "Reads the public index"),
        at("library/plugin/src/market.ts", "页面上的推荐与排序", "What the page puts first"),
      ],
    },
  ),
  part(
    "plugins/import",
    t("从别处导入", "Import"),
    t(
      "用链接、npm 名字或压缩包，装上别处的插件。",
      "Install a plugin from elsewhere: by link, npm name or zip file.",
    ),
    {
      more: t(
        "给其他 AI 编程工具写的插件，可以先让 Agent 改写再装，改不了的部分会逐条列出。",
        "An Agent can first rewrite a plugin made for another AI coding tool. It lists what it could not carry over.",
      ),
      code: [
        at("library/plugin/src/source.ts", "识别来源", "Works out the source"),
        at("library/plugin/src/direct-install.ts", "没有 npm 时直接安装", "Installs without npm"),
      ],
    },
  ),

  capability(
    "app-center",
    "core",
    t("应用中心", "App Center"),
    t("所有应用的桌面", "Home screen for apps"),
    {
      more: t(
        "应用像手机桌面上的图标，点一下就在窗口里打开。可以同时开几个，换到别的页面，它们也接着干活。\n\n应用由 Agent 托管：有的自带，有的随插件装上，也可以说一句话，让 Agent 替你做一个，用着再改。模型库、插件市场和成本中心也从这里进。",
        "Apps stand here like the icons on a phone: click one and it opens in a window. You can have several open, and they go on working while you look at another page.\n\nEach app belongs to an Agent. Some come built in, some with a plugin, and you can ask an Agent to make one and change it as you use it. Models, Plugins and the Cost Center are here too.",
      ),
      wires: [
        "file:projects/<project>/agents/<agent>/agent_state.git",
        "file:projects/<project>/agents/<agent>/app",
        "file:app",
        "file:run/<project>/<agent>/<app>",
        "plugin:agent-state-gix",
        "plugin:agent-state-gitcl",
        "skill:agent-development/penguin-plugin",
      ],
      code: [
        at("library/workbench/src/web/app-center", "应用中心页面", "The App Center page"),
        at("library/workbench/src/app-center.ts", "哪些应用放在这里", "Which apps show there"),
        at(
          "library/workbench/src/service.ts",
          "编译、加载与换版",
          "Compiles, loads and swaps versions",
          "WorkbenchService",
        ),
      ],
      links: [doc("web-app", "应用中心", "App Center")],
    },
  ),
  part(
    "app-center/arrange",
    t("摆放与分组", "Arrange and group"),
    t(
      "拖动图标换位置，叠在一起就成一组，只影响你自己。",
      "Drag the icons around, or onto each other to group them. Only you see it.",
    ),
    {
      code: [
        at(
          "library/workbench/src/app-center-layout.ts",
          "保存每个人的排列",
          "Keeps each person's arrangement",
        ),
      ],
    },
  ),
  part(
    "app-center/workbench",
    t("工作台：让 Agent 做应用", "Workbenches: apps made for you"),
    t(
      "说出想要什么，AI 写好装好，用着再提要求改。",
      "Say what you want. The AI builds the app and changes it as you use it.",
    ),
    {
      more: t(
        "每次改动都留有版本，改坏了可以退回。",
        "Every change keeps a version, so a bad one can be undone.",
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

  capability("cost", "core", t("成本中心", "Cost"), t("用量和花费", "Tokens and spending"), {
    more: t(
      "今天、最近一周和更久的花费都能看，也能只看一个 Agent 或一个模型。\n\n要限制花费，可以用目标模式：定一个用量上限（按 Token 计），用完就停。",
      "See the spending of today, the last week or longer, for everything or for one Agent or model.\n\nTo limit spending, use Goal mode and give it a budget, counted in Tokens: it stops when that is used up.",
    ),
    caution: t(
      "金额是按标价估算的，以模型公司的账单为准；普通对话没有花费上限。",
      "Amounts are estimated from list prices; the company's bill is what counts. Ordinary chats have no limit.",
    ),
    wires: ["skill:agent-development/penguin-orchestration"],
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
  }),
  part(
    "cost/breakdown",
    t("按 Agent 和模型看", "By Agent and by model"),
    t(
      "每个 Agent、每个模型用了多少，画成走势图。",
      "How much each Agent and each model used, drawn over time.",
    ),
    {
      code: [
        at("library/observability/src/web/usage/usage-charts.tsx", "趋势图", "The trend charts"),
      ],
    },
  ),
  part(
    "cost/prices",
    t("价格怎么算", "How it is worked out"),
    t(
      "按每个模型的标价算，没有标价的不计入。",
      "From the listed price of each model. One without a price is left out.",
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
    t("画图、语音和搜索", "Images, speech and search"),
    t(
      "这些也要花钱，单独列出，并计入总额。",
      "These cost money too. They are listed apart and counted in the total.",
    ),
    {
      code: [
        at("library/observability/src/web/usage/tool-requests.tsx", "工具请求", "Tool requests"),
      ],
    },
  ),
  part(
    "cost/errors",
    t("出错记录", "What went wrong"),
    t("什么时候出过什么错，都能在这里查到。", "Look up what went wrong, and when."),
    {
      code: [at("library/observability/src/error-recorder.ts", "记录错误", "Records errors")],
    },
  ),

  capability(
    "resources",
    "core",
    t("任务管理器", "Resources"),
    t("任务和磁盘占用", "Tasks and disk usage"),
    {
      more: t(
        "电脑变慢或空间不够时，来这里看哪些对话还在跑、启动了哪些程序，也可以把它们停掉。存储页会列出可以放心清理的文件。\n\n管理员还能把设置、Agent 和对话存成一个文件，搬到新电脑上。",
        "When the computer gets slow or full, see here which chats are still at work and which programs they started, and stop them if you like. The Storage page lists what is safe to clean up.\n\nAn admin can also save settings, Agents and chats in one file and move them to a new computer.",
      ),
      caution: t(
        "备份里没有密钥、账号，也没有工作文件夹里的文件，这些要另外保存。",
        "A backup holds no keys, no accounts and no files from your working folders. Keep those yourself.",
      ),
      code: [
        at(
          "plugins/task-manager/src/server/module.ts",
          "注册任务树的 HTTP 接口",
          "Registers the HTTP routes for the task tree",
        ),
        at("plugins/task-manager/src/web", "任务管理器页面", "The Task Manager page"),
      ],
      links: [doc("settings", "设置：存储空间", "Settings: storage")],
    },
  ),
  part(
    "resources/tree",
    t("运行中的任务", "What is running"),
    t(
      "哪些对话还在跑，各自启动了哪些程序。",
      "Which chats are at work, and which programs each one started.",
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
    "resources/storage",
    t("存储", "Storage"),
    t(
      "看清空间用在哪，只清理能重新生成的。",
      "See where the space went, and clean up only what can be made again.",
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
      "设置、Agent 和对话存成一个文件，不含密钥。",
      "Settings, Agents and chats in one file, without the keys.",
    ),
    {
      more: t(
        "工作文件夹里的文件、账号和用量记录也不在里面。",
        "Files in working folders, accounts and usage records are not in it either.",
      ),
      code: [
        at("plugins/backup/src/server", "按部分备份与恢复", "Backs up and restores part by part"),
        at("plugins/backup/src/cli/index.ts", "CLI：penguin backup", "CLI: penguin backup"),
      ],
    },
  ),
  part(
    "resources/cpu-and-memory",
    t("CPU 与内存", "CPU and memory"),
    t(
      "每个程序占了多少。默认不显示，可以打开。",
      "How much each program takes. Hidden at first; it can be switched on.",
    ),
    {
      more: t(
        "打开要用管理员账号。自己一个人用时，管理员就是你。",
        "An admin switches it on. If you use it on your own, the admin is you.",
      ),
      code: [
        at(
          "plugins/task-manager/src/server/proc.ts",
          "按系统选择采样方式",
          "Picks how to sample on each system",
        ),
      ],
    },
  ),
];

const sidebar: MapNodeInput[] = [
  group(
    "sidebar",
    t("侧边栏", "Side panel"),
    t(
      "在对话旁边打开，看它做，也能搭把手。",
      "Opens beside a chat, to watch the work or lend a hand.",
    ),
  ),

  capability(
    "file-browser",
    "sidebar",
    t("文件浏览", "File Browser"),
    t("类似 VS Code 的本地编辑器", "A local VS Code"),
    {
      more: t(
        "在对话旁边打开文件面板，AI 刚写好的东西马上能看：文档、图片、PDF、代码都行，文字文件可以当场改。\n\n选中一段内容，还能加进对话，请它照着改。",
        "Open the Files panel beside the chat to see what the AI has just made: documents, pictures, PDFs or code. Text files can be edited on the spot.\n\nYou can also select a passage and add it to the chat, to say what should change.",
      ),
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
    "file-browser/edit",
    t("预览与编辑", "Preview and edit"),
    t(
      "文档、图片、PDF 直接看，文字文件当场改。",
      "See documents, pictures and PDFs. Edit text on the spot.",
    ),
    {
      more: t(
        "你打开之后文件又被改过，保存前会先提醒你。",
        "If the file has changed since you opened it, you are asked before saving over it.",
      ),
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
    "file-browser/browse",
    t("浏览与搜索", "Browse and search"),
    t("按名字搜索，或者一层层点开文件夹。", "Search by name, or open the folders one by one."),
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
    "file-browser/transfer",
    t("上传与下载", "Upload and download"),
    t(
      "把文件拖进来就能上传，单个文件可以下载。",
      "Drop files in to upload them. Download any single file.",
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
    "sidebar",
    t("Terminal", "Terminal"),
    t("对话旁的命令行", "A shell beside the chat"),
    {
      more: t(
        "会用命令行的人，可以直接在这里输入命令，不用另开窗口。\n\n它是给你用的，和 AI 运行命令的地方分开。不会命令行也没关系，不影响用别的功能。",
        "If you know your way around a command line, type here instead of opening another window.\n\nIt is for you, and separate from where the AI runs its own commands. If you never use a command line, you can leave it alone.",
      ),
      wires: ["file:shell-startup"],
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
      links: [doc("chat", "对话指南：使用终端", "Chat guide: the terminal")],
    },
  ),
  part(
    "terminal/survives-updates",
    t("关掉网页也不停", "Keeps running"),
    t(
      "关掉网页再回来，刚才的命令还在运行。",
      "Close the page and come back: your command is still running.",
    ),
    {
      more: t(
        "不用重启的更新也不会中断它；要重启的更新会结束终端里的程序。",
        "An update without a restart does not stop it either. One that restarts PenguinHarness does.",
      ),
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
    t("远程机器上的终端", "On another computer"),
    t(
      "连上的远程机器，也能在这里打开它的命令行。",
      "Open the command line of a connected computer from the same place.",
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
    t("输入 penguin，就能用命令指挥 Agent。", "Type penguin to direct your Agents by command."),
    {
      code: [at("packages/server/src/services/cli-shim.ts", "写出启动脚本", "Writes the launcher")],
    },
  ),

  capability(
    "trigger",
    "sidebar",
    t("定时任务", "Trigger"),
    t("到点自动开工", "Starts on schedule"),
    {
      more: t(
        "对它说「每天早上八点写一份行业简报」，它就会按时动手，结果写在对话里。只做一次的事也可以定时间。",
        'Tell it "write an industry brief at eight every morning" and it starts on time, with the result in the chat. It works for a single date too.',
      ),
      caution: t(
        "到点时电脑没开，或 PenguinHarness 没在运行，这一次就跳过。",
        "If the computer is off or PenguinHarness is not running at that time, that run is skipped.",
      ),
      begin: [
        t(
          "在一段对话里打开右侧栏，选「定时任务」。",
          "In a chat, open the right side panel and choose Scheduled tasks.",
        ),
        t(
          "点「用 AI 创建」，写明做什么、什么时候做，再选「在本对话中编辑」。",
          "Select Create with AI, say what to do and when, then Edit in this conversation.",
        ),
        t(
          "看一遍输入框里的内容，按发送；AI 会建好，并告诉你定的时间。",
          "Read what is in the message box and send it. The AI sets it up and tells you the time.",
        ),
      ],
      wires: ["skill:agent-development/penguin-orchestration"],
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
    "trigger/create",
    t("怎么建", "How to make one"),
    t(
      "说一句话让 Agent 建，或者自己填时间和内容。",
      "Ask the Agent in a sentence, or fill in the time and the task yourself.",
    ),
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
    "trigger/how-often",
    t("一次或反复", "Once, or again and again"),
    t(
      "只做一次，或者每隔几小时、几天、几周做一次。",
      "At one time only, or every few hours, days or weeks.",
    ),
    {
      code: [
        at("library/platform/src/scheduler.ts", "算出下一次的时间", "Works out the next time"),
      ],
    },
  ),
  part(
    "trigger/target",
    t("在哪段对话里做", "In which chat"),
    t(
      "接着同一段对话做，或者每次新开一段。",
      "Go on in the same chat, or start a new one each time.",
    ),
    {
      code: [
        at("library/session/src/schedule-file.ts", "任务文件的格式", "The format of a task's file"),
      ],
    },
  ),
  part(
    "trigger/busy",
    t("对话正忙时", "When the chat is busy"),
    t(
      "那段对话正忙，就等它空下来再开始。",
      "If the chat is busy, the task waits until it is free.",
    ),
    {
      more: t(
        "同一个任务最多排一次，不会越积越多。",
        "A task waits in line once at most, so they never pile up.",
      ),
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
    "browser",
    "sidebar",
    t("Browser", "Browser"),
    t("AI 能操作的浏览器", "A browser the AI drives"),
    {
      more: t(
        "查订单、填表格、整理网页上的信息，都可以交给它。你看得见它在点哪里，随时能接过来自己操作。需要登录或付款时，它会请你来，不会自己输入密码。\n\n桌面应用自带浏览器；装上扩展，也可以用你自己的 Chrome。",
        "Let it look up orders, fill in forms or collect information from pages. You see where it clicks and can take over at any time. When a page needs a sign-in or a payment, it asks you, and never types your password.\n\nThe desktop app has a browser built in. With an extension it can use your own Chrome.",
      ),
      caution: t(
        "它用的是你的账号，网站会当成是你本人在操作。",
        "It works in your accounts, so a website takes what it does as done by you.",
      ),
      wires: ["file:builtin-browser"],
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
    "browser/take-control",
    t("接管", "Take control"),
    t(
      "AI 操作时页面不听你的；点「接管」就换你来。",
      "While the AI works the page is its own. Press Take control and it is yours.",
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
    "browser/built-in",
    t("内置浏览器", "Built-in browser"),
    t(
      "桌面应用自带，登录状态和你平时用的浏览器分开。",
      "Part of the desktop app, with sign-ins apart from your usual browser.",
    ),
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
      "装上扩展，AI 只在 Chrome 里交给它的标签页干活。",
      "With an extension the AI works in your Chrome, only in the tabs you give it.",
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
    "browser/import",
    t("带来登录状态", "Bring your sign-ins"),
    t(
      "可以把常用浏览器里的登录状态搬过来。",
      "Bring the sign-ins over from the browser you already use.",
    ),
    {
      more: t(
        "要用管理员账号。自己一个人用时，管理员就是你。\n\n有些登录受浏览器保护，搬不过来的会告诉你。",
        "Only an admin can do it. If you use it on your own, the admin is you.\n\nSome sign-ins are protected by the browser; it tells you which it could not bring.",
      ),
      code: [
        at(
          "plugins/browser-automation/src/server/import",
          "读取其他浏览器的数据",
          "Reads another browser's data",
        ),
      ],
    },
  ),

  capability(
    "world",
    "sidebar",
    t("消息渠道", "World"),
    t("在飞书、微信里派活", "Work from chat apps"),
    {
      more: t(
        "把一段对话接到聊天软件的机器人上，在手机里就能派活、收结果。\n\n这段对话在哪台电脑上运行，哪台就要开着：可以是你自己的，也可以是一台远程机器。",
        "Connect a chat to a bot in your messaging app, then give it work and get the results on your phone.\n\nThe computer the chat runs on has to be on. That can be your own or a remote machine.",
      ),
      caution: t(
        "谁能给机器人发消息，谁就能指挥这段对话；别把它放进有陌生人的群。",
        "Whoever can message the bot controls this chat. Keep it out of groups with people you do not trust.",
      ),
      begin: [
        t(
          "在对话里发过消息后，右键点左边的它，选「远程控制」（这个功能在应用里的名字）。",
          "In Telegram, write /newbot to @BotFather. It makes a bot for you and answers with a long code, the token.",
        ),
        t(
          "选「微信」，点「扫码连接」，用手机微信扫一扫并确认。",
          "Right-click a chat you have begun and choose Remote control, the app's name for this. Paste the token under Telegram.",
        ),
        t(
          "打开「启用连接」，然后在微信里给机器人发一句话。",
          "Save, turn on Enable connection, then write to your bot in Telegram.",
        ),
      ],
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
    t("支持的聊天软件", "Which chat apps"),
    t(
      "飞书、Telegram、QQ 和微信；后两个可以扫码连接。",
      "Feishu, Telegram, QQ and WeChat. The last two can connect by QR code.",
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
    "world/inbound",
    t("你发给它的", "What you can send"),
    t(
      "文字、图片和文件都行，读不了的会告诉你。",
      "Text, pictures and files. It tells you what it could not read.",
    ),
    {
      more: t(
        "QQ 和微信的语音会先由它们转成文字再送到；飞书和 Telegram 的语音目前不支持。",
        "QQ and WeChat turn a voice message into text before it arrives. Voice messages from Feishu and Telegram are not supported yet.",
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
    t("它发回的", "What comes back"),
    t(
      "回答写好就发来，提到的新文件也一起送到。",
      "Each answer as soon as it is written, with the new files it mentions.",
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
  part(
    "world/binding",
    t("绑定一段对话", "Tied to one conversation"),
    t("一个机器人同一时间只接一段对话。", "A bot serves one conversation at a time."),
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
];

/** Not built yet: drawn dashed, and only with the "Planned" switch on. */
/** The multimodal tools: each has a box of its own on the page, in this order. */
const tool = (command: string, title: Text, line: Text, rest: Rest = {}): MapNodeInput =>
  part(`multimodal/${command}`, title, line, {
    weight: 1,
    links: [doc("skills", "插件与 Skill", "Plugins and Skills")],
    ...rest,
    code: [
      at(
        "plugins/multimodal-tools/src/operations.ts",
        `命令：penguin tools ${command}`,
        `Command: penguin tools ${command}`,
        "OPERATIONS",
      ),
    ],
  });

const multimodal: MapNodeInput[] = [
  group(
    "tools",
    t("多模态", "Multimodal"),
    t("能搜、能看、能画、能说。", "It can search, see, draw and speak."),
  ),
  capability(
    "multimodal",
    "tools",
    t("多模态工具", "Multimodal tools"),
    t("能搜、能看、能画、能说", "Search, see, draw, speak"),
    {
      more: t(
        "聊天用的模型不一定会画图或联网。这组工具让它把这样的事交给另一个模型：每件事可以单独选一个，密钥和费用仍归同一个 Project。\n\n生成的图片、视频和语音随对话保存，也可以在「图像工作室」里直接画。",
        "The model you chat with may not draw or go online. These tools let it hand such a job to another model: choose one for each job, with the keys and the bill in the same Project.\n\nThe images, videos and speech it makes are kept with the conversation. You can also draw directly in Image Studio.",
      ),
      caution: t(
        "每次使用都单独计费，图片和视频通常比文字贵得多。",
        "Each use is billed on its own, and images and video usually cost far more than text.",
      ),
      begin: [
        t(
          "打开「模型库」的「默认模型设置」，给要用的工具各选一个模型。",
          "Open Models, then Default model settings, and pick a model for each tool you want.",
        ),
        t(
          "在对话里直接说，比如「搜一下今天的新闻」或「画一只企鹅」。",
          "Just ask in a chat: Search today's news, or Draw a penguin.",
        ),
      ],
      wires: ["command:tools"],
      code: [
        at("plugins/multimodal-tools/src/tools.ts", "执行每个工具", "Runs each tool"),
        at(
          "library/model/src/tool-model-bindings.ts",
          "每个工具用哪个模型",
          "Which model each tool uses",
        ),
      ],
      links: [doc("models", "模型与供应商", "Models and providers")],
    },
  ),
  tool(
    "search",
    t("搜索网页", "Search the web"),
    t("用模型搜索，附来源", "Results with their sources"),
  ),
  tool("fetch", t("读取网页", "Read a page"), t("网页转成文字", "A web page as text")),
  tool("i2t", t("看懂图片", "Read an image"), t("图生文", "Image to text")),
  tool("t2i", t("生成图片", "Make an image"), t("文生图", "Text to image"), {
    more: t(
      "可以带上至多 8 张参考图，让它照着画。",
      "Add up to 8 reference images for it to work from.",
    ),
  }),
  tool("t2v", t("生成视频", "Make a video"), t("文生视频", "Text to video"), {
    more: t(
      "可以带上至多 8 张参考图。耗时长的会在后台继续，凭任务编号取回。",
      "Add up to 8 reference images. A long one goes on in the background and is fetched by its run id.",
    ),
  }),
  tool("t2s", t("合成语音", "Speak"), t("文字转语音", "Text to speech"), {
    more: t("对话里的「朗读」用的也是它。", "Reading a reply aloud in a chat uses it too."),
  }),
  tool("s2t", t("转写录音", "Transcribe"), t("语音转文字", "Speech to text"), {
    more: t("对话里的语音输入用的也是它。", "Voice input in a chat uses it too."),
  }),
  tool("t2t", t("生成文字", "Write text"), t("交给另一个模型写", "By another model")),
];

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
  ...manage,
  ...core,
  ...sidebar,
  ...multimodal,
  ...ideas,
];

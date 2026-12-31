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

/** The HTTP group of a capability. A2UI is content of a message; the sandbox is set with the plugins' options. */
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
  mcp: "/api/projects/:projectId/agents/:agentId/mcp-servers",
  skill: "/api/projects/:projectId/agents/:agentId/skills",
  memory: "/api/projects/:projectId/agents/:agentId/memory",
  vault: "/api/projects/:projectId/agents/:agentId/vault",
  "agent-api": "/api/amsp/v1",
  trigger: "/api/projects/:projectId/schedules",
  cost: "/api/projects/:projectId/usage",
  resources: "/api/me/tasks",
  backup: "/api/admin/backup",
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
    t("在远程主机上运行 Agent", "Agents on remote hosts"),
    {
      more: t(
        "实验室的服务器、有显卡的主机，只要能通过 SSH 登录，就可以连上。之后在那边干的活，和在本地一样看、一样聊。\n\n添加机器要用管理员账号。自己一个人用时，管理员就是你。",
        "A lab server or a computer with a graphics card: if you can log in to it over SSH, you can connect it. You then watch and chat as if the work were done here.\n\nOnly an admin can add machines. If you use it on your own, the admin is you.",
      ),
      caution: t(
        "模型的密钥会存到那台电脑上，只连接你信得过的。",
        "The keys of your models are stored on that computer, so connect only one you trust.",
      ),
      begin: [
        t(
          "在「应用中心」打开「机器管理」，点「添加机器」。",
          "In the App Center open Machines and select Add machine.",
        ),
        t(
          "选一台已有的主机，或在「手动填写」里填地址和登录方式，再点「添加」。它会自动安装并连上。",
          "Pick a host, or select Fill in by hand and enter its address and sign-in, then Add. It installs and connects by itself.",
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

  capability(
    "project",
    "manage",
    t("Project", "Project"),
    t("按成员隔离的协作空间", "Isolated by membership"),
    {
      more: t(
        "一个 Project 就是一块独立的空间，有自己的助手、对话和模型设置。把同事加进来，大家用同一套，不用各自再配一遍。\n\n不同的事可以分开放，互不干扰。",
        "A Project is a space of its own, with its own helpers, chats and model settings. Add colleagues and everyone uses the same setup; nobody has to configure it again.\n\nKeep unrelated work in separate Projects and they stay out of each other's way.",
      ),
      caution: t(
        "里面的每个成员都能打开其中的所有对话；不是成员的人打不开，管理员也一样。",
        "Every member can open every chat in it. Nobody else can, not even an administrator.",
      ),
      begin: [
        t(
          "点左上角的 Project 名，选「新建 Project」。",
          "Select the Project name at the top left, then New Project.",
        ),
        t(
          "在同一个菜单里打开「Project 设置」，到「成员」里点「添加成员」。对方要先有账号。",
          "In the same menu open Project settings, then Members, and select Add member. They need an account on this server first.",
        ),
      ],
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
    },
  ),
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

  capability(
    "agent",
    "manage",
    t("Agent", "Agent"),
    t("提示词、Skill 与配置", "Prompt, Skills, settings"),
    {
      more: t(
        "给不同的工作各准备一个助手：告诉它负责什么、怎么做，再装上需要的能力。以后遇到这类事就找它，不用每次重新交代。\n\n不想自己填，用一句话说清楚，让现有的助手替你建。",
        "Set up a helper for each kind of work: say what it is for and how it should work, and add the abilities it needs. Next time, just pick it instead of explaining everything again.\n\nRather not fill in a form? Describe it in a sentence and an existing helper sets it up.",
      ),
      caution: t(
        "删掉一个助手，和它的对话也会一起删掉，找不回来。",
        "Deleting a helper also deletes all its chats, for good.",
      ),
      begin: [
        t(
          "打开侧边栏的「智能体」，点「用 AI 创建」，说说你要什么样的助手。",
          "Open Agents in the sidebar, select Create with AI and describe the helper you want.",
        ),
        t("想自己来，就点「手动创建」。", "To do it yourself, select Create manually."),
        t(
          "在它的卡片上点「新建对话」，试一件小事。",
          "On its card, select New chat and try something small.",
        ),
      ],
      wires: [
        "file:projects/<project>/agents/<agent>/shared_env",
        "skill:agent-development/agent-initialization",
        "skill:agent-development/penguin-orchestration",
        "extensions/skills/skill-porting/agent-porting",
        "plugin:rsi-workbench",
        "plugin:default-rsi-toolkit",
        "plugin:continual-learning",
        "repository:penguin-harness-apps",
        "repository:penguin-harness-rsi-platform",
        "repository:penguin-harness-benchmark",
      ],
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
      links: [doc("agents", "Agent 指南", "Guide to Agents")],
    },
  ),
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
      "会运行命令、读写文件，也能把一部分交给子 Agent。",
      "It runs commands, reads and edits files, and hands parts to subagents.",
    ),
    {
      code: [at("packages/core/src/environment/tools", "内置工具", "The built-in tools")],
      links: [doc("tools", "工具参考", "Tools reference")],
    },
  ),

  capability(
    "workspace",
    "manage",
    t("Workspace", "Workspace"),
    t("Agent 读写的工作目录", "The working directory"),
    {
      more: t(
        "开始对话前选一个文件夹，AI 就在里面读文件、写文件，结果也留在那里。不选也行，它会用一个临时文件夹。\n\n对话开始后就不能换了，要换就新建一段对话。",
        "Before a chat begins, choose a folder. The AI reads and writes there, and the results stay there. Choose none and it uses a temporary one.\n\nThe folder is fixed once the chat has started. To use another, start a new chat.",
      ),
      caution: t(
        "沙箱关闭时，AI 也能修改这个文件夹以外的文件。",
        "With the sandbox off, the AI can also change files outside this folder.",
      ),
      begin: [
        t(
          "点「新建对话」，再点输入框上方的文件夹按钮选一个。",
          "Select New chat, then the folder button above the message box.",
        ),
        t(
          "写下任务并发送。完成后在右侧栏的「文件浏览」里查看结果。",
          "Write the task and send it. When it is done, open Files in the right sidebar to see the result.",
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

  capability(
    "session",
    "manage",
    t("Session", "Session"),
    t("可恢复的对话记录", "Resumable conversations"),
    {
      more: t(
        "每段对话都会留下来，列在页面左侧。点开就能接着聊，不用从头解释。\n\n想换个方向试试，可以从某条回答分出一段新对话，原来的不受影响。用完的对话归档就好，随时能找回来。",
        "Every chat is kept and listed on the left. Open one and carry on; there is nothing to explain again.\n\nTo try another direction, start a copy from any answer and the original stays as it was. Archive the chats you are done with; you can always bring them back.",
      ),
      caution: t(
        "分出来的对话用的是同一个文件夹，文件不会退回到当时的样子。",
        "A copied chat works in the same folder. Your files do not go back to how they were.",
      ),
      begin: [
        t(
          "在左侧列表里点一段对话，接着写。",
          "Select a chat in the list on the left and keep writing.",
        ),
        t(
          "要分出一段新对话，把鼠标移到那条回答上，点「从这里分叉对话」。",
          "To copy one, point at an answer and select Fork chat from here.",
        ),
        t(
          "归档过的对话在「设置」里的「已归档对话」。",
          "Archived chats are in Settings, under Archived chats.",
        ),
      ],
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

const talk: MapNodeInput[] = [
  group(
    "talk",
    t("对话", "Conversation"),
    t("你怎样把事情交给 AI，它怎样回答你。", "How you hand work to an AI, and how it answers."),
  ),

  capability("chat", "talk", t("Chat", "Chat"), t("对话与任务执行", "Conversation and tasks"), {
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
        "想让它先问你，就点输入框旁的盾牌图标，选「总是询问」。",
        "To be asked first, select the shield beside the message box and choose Ask every time.",
      ),
      t("写下想做的事，点「发送」。", "Write what you want done and select Send."),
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
        at("library/session/src/contract.ts", "各种审批方式", "The approval modes", "ApprovalMode"),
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

  capability("a2ui", "talk", t("A2UI", "A2UI"), t("对话内的交互式组件", "Interactive components"), {
    more: t(
      "有些事点一点比打字快。AI 需要你做选择时，会在回答里放上选项或表单；讲数据和步骤时，会直接画成图表。\n\n你选的、填的，会先变成输入框里的一段文字，看过再发，点「发送」之前什么都不会发出去。",
      "Some answers are quicker to click than to type. When the AI needs a decision, it puts options or a form in its reply; when it explains numbers or steps, it draws a chart.\n\nWhat you pick or fill in first becomes text in the message box. Nothing goes out until you select Send.",
    ),
    caution: t(
      "在命令行和聊天软件里，它们显示为文字，要打字回答。",
      "In a terminal or a chat app they appear as plain text, and you answer by typing.",
    ),
    begin: [
      t(
        "照常提问，也可以直接说「给我几个选项」或「画成图表」。",
        'Ask as usual, or say "give me options" or "draw this as a chart".',
      ),
      t(
        "在回答里点选或填写，看看输入框里的文字，再点「发送」。",
        "Click or fill in the reply, check the text in the message box, then select Send.",
      ),
    ],
    wires: ["plugin:a2ui", "repository:penguin-harness-apps"],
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

const builtin: MapNodeInput[] = [
  group(
    "builtin",
    t("Agent 能力", "Agent abilities"),
    t("每个 Agent 自带的能力。", "What every Agent comes with."),
  ),

  capability("mcp", "builtin", t("MCP", "MCP"), t("接入外部工具服务", "External tool servers"), {
    more: t(
      "MCP 是连接外部工具的通用协议。某项服务提供 MCP Server 时，填入它的地址或启动命令，AI 就能使用它的工具，例如查询工单、日历或数据库。\n\n每个 Agent 有自己的列表。插件也可以带来 MCP Server，安装后出现在同一个列表里。",
      "MCP is a common protocol for outside tools. When a service offers an MCP server, enter its address or start command and the AI can use its tools: tickets, calendars, databases.\n\nEach Agent has its own list. A plugin can bring servers too; they appear in the same list.",
    ),
    caution: t(
      "用命令启动的 Server 会在电脑上运行程序。使用同一 Agent 的人共用它的登录。",
      "A server started by a command runs a program on this computer. Everyone who uses the Agent shares its sign-ins.",
    ),
    begin: [
      t(
        "打开侧边栏的「智能体」，在卡片上点「设置」，选「工具」。",
        "Open Agents in the sidebar, select Settings on the card, then Tools.",
      ),
      t(
        "点「添加 MCP Server」，填名称和地址，点「测试连接」，再点「保存」。",
        "Select Add MCP Server, enter a name and the address, select Test connection, then Save.",
      ),
      t(
        "新建对话，交给它一件要用到这项服务的事。",
        "Start a new chat and give it a task that needs the service.",
      ),
    ],
    code: [
      at(
        "packages/core/src/environment/mcp/provider.ts",
        "连接、列出工具与调用",
        "Connects, lists the tools and calls them",
      ),
      at("packages/core/src/environment/mcp/config.ts", "校验配置", "Checks the entries"),
      at(
        "library/agent/src/web/agents/mcp-servers-section.tsx",
        "「工具」标签页里的列表",
        "The list on the Tools tab",
      ),
      at(
        "library/agent/src/routes/agent-config.ts",
        "测试连接的 HTTP 接口",
        "The HTTP route that tests a connection",
      ),
      disk("systemConfigPath", "tools.mcpServers", "tools.mcpServers"),
    ],
    wires: ["library:mcp", "command:agent mcp"],
    links: [doc("tools", "MCP Server 参考", "MCP servers reference")],
  }),
  part(
    "mcp/transports",
    t("连接方式", "Transports"),
    t(
      "连接远程地址，或在本机用命令启动。",
      "A remote address, or a command started on this computer.",
    ),
    {
      code: [
        at(
          "packages/core/src/environment/mcp/config.ts",
          "stdio、http 与 sse",
          "stdio, http and sse",
        ),
      ],
    },
  ),
  part(
    "mcp/permission",
    t("工具权限", "Permission"),
    t(
      "把工具标为只读或读写，审批时按此区分。",
      "Marks tools as read-only or read and write, for approvals.",
    ),
    {
      code: [
        at(
          "packages/core/src/environment/mcp/provider.ts",
          "判断每个工具是否只读",
          "Decides which tools are read-only",
        ),
      ],
    },
  ),
  part(
    "mcp/keys",
    t("引用密钥", "Keys by reference"),
    t(
      "写成 ${名称}，连接时从 Vault 取值。",
      "Written as ${NAME}; the value is taken from the Vault on connecting.",
    ),
    {
      code: [
        at(
          "packages/core/src/environment/mcp/config.ts",
          "填入引用的值",
          "Fills in the referenced values",
        ),
      ],
    },
  ),
  part(
    "mcp/sign-in",
    t("登录", "Sign-in"),
    t(
      "Server 要求登录时，由 Project 所有者登录。",
      "Where a server asks for it, the Project owner approves in the browser.",
    ),
    {
      code: [
        at(
          "library/mcp/src/sign-in-service.ts",
          "一次登录的全过程",
          "One sign-in from start to end",
        ),
        at(
          "library/mcp/src/credentials-service.ts",
          "凭据的保管、续期与撤销",
          "Keeps, renews and revokes the credentials",
        ),
      ],
    },
  ),
  part(
    "mcp/failure",
    t("连接失败时", "When one fails"),
    t("对话照常进行，并显示失败的原因。", "The chat goes on without it and shows the reason."),
    {
      code: [
        at(
          "library/session/src/web/chat/mcp-connect-banner.tsx",
          "对话里的连接结果",
          "The connection result in the chat",
        ),
      ],
    },
  ),

  capability(
    "skill",
    "builtin",
    t("Skill", "Skills"),
    t("按需加载的操作指南", "Guides loaded on demand"),
    {
      more: t(
        "Skill 是写给 AI 的操作指南，例如怎样做幻灯片、怎样分析数据。AI 平时只看到每份的名称和简介，任务需要时才读取全文。\n\nSkill 可以随插件安装，可以从别处导入，也可以让 AI 写一份。界面上叫「技能」。",
        "A Skill is a guide written for the AI, such as how to make slides or analyse data. The AI sees only its name and description, and reads the rest when a task needs it.\n\nSkills come with plugins, can be imported, or can be written by the AI.",
      ),
      caution: t(
        "AI 会按 Skill 的内容行事，只导入来源可信的。",
        "The AI does what a Skill says. Import only from a source you trust.",
      ),
      begin: [
        t(
          "在输入框里输入「/」，选一个技能，写下任务并发送。",
          "Type / in the message box, pick a Skill, write the task and send it.",
        ),
        t(
          "需要更多时，打开「插件市场」，选一个带技能的插件，点「安装」。",
          "For more, open Plugins, pick a plugin that carries Skills and select Install.",
        ),
        t(
          "导入：在 Agent 设置的「插件」里选「技能」，点「导入技能」。",
          "To import one: in the Agent's settings select Plugins, then Skills, then Import skill.",
        ),
      ],
      wires: [
        "package:skills",
        "skill:agent-development/agent-initialization",
        "extensions/skills/skill-porting/skill-porting",
      ],
      code: [
        at(
          "packages/core/src/state/agent-state.ts",
          "安装、列出与删除",
          "Installs, lists and removes",
          "installSkill",
        ),
        at(
          "library/plugin/src/routes/skills.ts",
          "Agent 的 Skill 的 HTTP 接口",
          "The HTTP routes for an Agent's Skills",
        ),
        at("library/agent/src/web/skills", "对话里的选择列表", "The pick list in a chat"),
        disk("skillsDir", "每个 Skill 一个文件夹", "one folder per Skill"),
      ],
      links: [doc("skills", "Skill 与插件", "Skills and plugins")],
    },
  ),
  part(
    "skill/format",
    t("组成", "What it is made of"),
    t(
      "一个文件夹：一份 SKILL.md，可附参考和脚本。",
      "A folder with a SKILL.md, and any references and scripts it needs.",
    ),
    {
      code: [
        at("packages/core/src/plugin/skill-frontmatter.ts", "读取名称与简介", "Reads the metadata"),
      ],
    },
  ),
  part(
    "skill/import",
    t("导入与导出", "Import and export"),
    t(
      "让 AI 审查来源后安装，或直接上传 zip。",
      "The AI reviews a source and installs it, or you upload a zip.",
    ),
    {
      code: [
        at(
          "library/agent/src/web/agents/skill-import-source.ts",
          "交给 AI 的导入说明",
          "The request the AI gets",
        ),
        at("library/http/src/skill-import-limits.ts", "压缩包的上限", "The limits of a zip"),
      ],
    },
  ),
  part(
    "skill/switch",
    t("停止自动选用", "Turning the list off"),
    t(
      "关闭「启用技能」后，只使用你选中的。",
      "With Enable skills off, only the ones you pick are used.",
    ),
    {
      code: [
        at(
          "library/agent/src/web/agents/prompt-injection-controls.tsx",
          "开关与提示词",
          "The switch and its prompt",
        ),
      ],
    },
  ),
  part(
    "skill/folder",
    t("文件夹自带的 Skill", "Skills in a folder"),
    t(
      "新建 Agent 时，可以装上文件夹里已有的 Skill。",
      "A new Agent can take the Skills a folder already holds.",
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
    "sandbox",
    "builtin",
    t("沙箱", "Sandbox"),
    t("限制命令的访问范围", "Limits on commands"),
    {
      more: t(
        "开启后，AI 只能修改工作目录和临时目录，其他位置只读。还可以限制联网，或隐藏指定的路径。命令、文件工具、钩子脚本和本机启动的 MCP Server 受同一份限制。\n\n由管理员开启；单人使用时，管理员就是你。",
        "With it on, the AI changes files only in its working and temporary folders and reads the rest. It can also limit the network or hide paths. Commands, file tools, hook scripts and MCP servers started on this computer share one policy.\n\nAn admin turns it on; on your own, that is you.",
      ),
      caution: t(
        "默认关闭。远程的 MCP Server 不受它限制。",
        "Off by default. Remote MCP servers are not covered.",
      ),
      begin: [
        t(
          "打开「设置」，在「插件」一组选「Agent 运行沙箱」，打开「启用」。",
          "Open Settings, select Agent Sandbox under Plugins and turn on Enable.",
        ),
        t(
          "选好默认预设，点「保存」。之后新建的对话按它运行。",
          "Choose the default preset and select Save. Chats started afterwards use it.",
        ),
        t(
          "要为一段对话换预设，点输入框旁的「权限」按钮。",
          "For another preset in one chat, use the Permissions button by the message box.",
        ),
      ],
      code: [
        at(
          "library/sandbox/src/service.ts",
          "为每条命令挑选能执行的后端",
          "Picks a backend for every command",
        ),
        at(
          "packages/core/src/plugin/sandbox.ts",
          "策略与后端的类型",
          "The types of a policy and a backend",
        ),
        at(
          "packages/core/src/environment/tools/fs-worker.ts",
          "沙箱内的文件工具",
          "The file tools inside the sandbox",
        ),
      ],
      links: [doc("settings", "沙箱设置", "Sandbox settings")],
    },
  ),
  part(
    "sandbox/backends",
    t("隔离后端", "Backends"),
    t(
      "隔离由插件实现，各操作系统使用自己的后端。",
      "Plugins do the confining, each operating system with its own.",
    ),
    {
      more: t(
        "当前后端做不到的限制会直接报错，不会放行。",
        "What no backend here can enforce is refused, never let through.",
      ),
      code: [
        at("plugins/sandbox-bwrap/src", "Linux 后端", "The Linux backend"),
        at("plugins/sandbox-seatbelt/src", "macOS 后端", "The macOS backend"),
        at("plugins/sandbox-wsl/src", "Windows 后端", "The Windows backend"),
        at("plugins/sandbox-dsh/src", "通用后端", "The portable backend"),
      ],
    },
  ),
  part(
    "sandbox/masked-paths",
    t("屏蔽路径", "Masked paths"),
    t("列出的路径既不能写，也不能读。", "The paths you list can be neither written nor read."),
    {
      code: [
        at("library/sandbox/src/policy.ts", "从设置得出策略", "Turns the settings into a policy"),
      ],
    },
  ),
  part(
    "sandbox/ceiling",
    t("普通用户的上限", "The limit for others"),
    t(
      "管理员以外的人只能收紧，不能放宽。",
      "Anyone but an admin can only tighten it, never loosen it.",
    ),
    {
      code: [
        at(
          "library/session/src/sandbox-ceiling.ts",
          "与服务器设置比较",
          "Compares it with the server's settings",
        ),
      ],
    },
  ),

  capability("memory", "builtin", t("记忆", "Memory"), t("跨会话保留的信息", "Kept across chats"), {
    more: t(
      "AI 会记下以后还用得到的信息，例如你的偏好和项目约定，新的对话里不必重复说明。你也可以让它记住指定的内容。\n\n记忆是普通的文本文件，可以查看、修改、删除，也可以导出。每个 Agent 各有一份，互不共享。",
      "The AI notes what will matter later, such as your preferences and the conventions of a project, so a new chat does not need them explained again. You can also ask it to remember something.\n\nMemories are plain text files: read, change, delete or export them. Each Agent has its own and shares none.",
    ),
    caution: t(
      "Project 的成员都能查看，不要记录密码。沙箱开启时不能写入新的记忆。",
      "Every member of the Project can read them, so keep passwords out. With the sandbox on, no new ones are written.",
    ),
    begin: [
      t(
        "在对话里写「记住：」，接着写要保留的内容。",
        'In a chat, write "Remember:" and what to keep.',
      ),
      t("新建一段对话，问它记得什么。", "Start a new chat and ask what it remembers."),
      t(
        "查看或删除：打开 Agent 设置，选「记忆」。",
        "To read or delete them, open the Agent's settings and select Memory.",
      ),
    ],
    code: [
      at(
        "packages/core/src/state/memory.ts",
        "范围、索引与注入",
        "Scopes, indexes and what enters a chat",
      ),
      at(
        "library/agent/src/memory-service.ts",
        "查看、删除、导入与导出",
        "Reads, deletes, imports and exports",
      ),
      at("library/agent/src/web/agents/memory-tab.tsx", "「记忆」标签页", "The Memory tab"),
      disk("memoryDir", "记忆目录", "the memory folder"),
    ],
    links: [doc("agents", "Agent 指南：记忆", "Guide to Agents: memory")],
  }),
  part(
    "memory/scopes",
    t("适用范围", "Scopes"),
    t(
      "用户记忆处处可用，工作区记忆只用于一个文件夹。",
      "User memory counts everywhere, Workspace memory in one folder.",
    ),
    {
      more: t(
        "同一仓库的多个 Git worktree 共用一份工作区记忆。",
        "Git worktrees of one repository share the memory of its main checkout.",
      ),
      code: [
        at(
          "packages/core/src/state/memory.ts",
          "由文件夹路径得出名称",
          "Names a scope after the folder's path",
          "workspaceMemoryKey",
        ),
      ],
    },
  ),
  part(
    "memory/changes",
    t("本次改动", "What changed"),
    t("回答下方列出这次新增或修改的记忆。", "Below a reply: the memories it added or changed."),
    {
      code: [
        at(
          "library/session/src/web/chat/memory-changes-card.tsx",
          "改动卡片",
          "The card with the changes",
        ),
      ],
    },
  ),
  part(
    "memory/transfer",
    t("导入", "Import"),
    t(
      "导入时默认保留已有的记忆，覆盖需要确认。",
      "An import keeps what is there. Overwriting asks first.",
    ),
    {
      code: [
        at("library/agent/src/memory-archive.ts", "zip 的打包与检查", "Packs and checks the zip"),
      ],
    },
  ),

  capability("vault", "builtin", t("Vault", "Vault"), t("保管密钥", "Keeps secrets"), {
    more: t(
      "存放 Agent 访问其他服务所用的密钥，例如代码仓库的令牌。运行命令时它能使用这些密钥，提示词里只有名称。每个 Agent 各有一份，界面上叫「密钥保险柜」。\n\n模型的密钥不放在这里，在「模型库」中设置。",
      "The keys an Agent needs for other services, such as a token for a code host. Its commands can use them; the prompt holds only their names. Each Agent has its own.\n\nThe keys of models do not belong here. Set those in Models.",
    ),
    caution: t(
      "以明文存在本机。不要把密钥写进对话，那会发给模型服务商。",
      "Stored as plain text on this computer. A key typed into a chat is sent to the model's provider.",
    ),
    begin: [
      t(
        "打开 Agent 设置，选「密钥保险柜」，点「手动创建」。",
        "Open the Agent's settings, select Vault, then Create manually.",
      ),
      t("填写键名和值，点「添加」。", "Enter the key name and the value, then select Add."),
      t(
        "新建对话，让它完成要用到这个密钥的事。",
        "Start a new chat and give it a task that needs the key.",
      ),
    ],
    wires: ["command:config vault", "skill:agent-development/penguin-config"],
    code: [
      at("packages/core/src/state/agent-vault.ts", "读写密钥", "Reads and writes the secrets"),
      at(
        "library/project/src/vault-routes.ts",
        "密钥的 HTTP 接口",
        "The HTTP routes for the secrets",
      ),
      at("library/agent/src/web/agents/vault-tab.tsx", "「密钥保险柜」标签页", "The Vault tab"),
      at("library/project/src/cli/config.ts", "CLI：增删与列出", "CLI: set, list and remove"),
      disk(
        "agentVaultPath",
        "只有本人可读的密钥文件",
        "the secrets file, readable by its owner only",
      ),
    ],
    links: [doc("agents", "Agent 指南：密钥保险柜", "Guide to Agents: the Vault")],
  }),
  part(
    "vault/who",
    t("谁能修改", "Who can change it"),
    t(
      "只有 Project 所有者；成员看到的值是遮盖的。",
      "The Project's owner. Members see the values masked.",
    ),
    {
      code: [
        at(
          "library/agent/src/agent-config-service.ts",
          "读取时遮盖，整表保存",
          "Masks on reading, saves the whole table",
        ),
      ],
    },
  ),
  part(
    "vault/trace",
    t("导出对话时", "In exported chats"),
    t(
      "随 Agent 导出的 Trace 里，密钥的值换成名称。",
      "In a Trace exported with its Agent, the name replaces the value.",
    ),
    {
      code: [at("library/agent/src/agent-export.ts", "替换密钥的值", "Replaces the values")],
    },
  ),

  capability(
    "agent-api",
    "builtin",
    t("Agent API", "Agent API"),
    t("通过 HTTP 调用 Agent", "Agents over HTTP"),
    {
      more: t(
        "让其他程序调用你的 Agent，例如网站、脚本或内部系统。程序发送一条消息，回答逐段返回，可以在同一段对话中继续。\n\n每个 Agent 单独开启。产生的对话在「设置」的「已归档对话」里查看。",
        "Lets another program call your Agent: a website, a script, an internal system. It sends a message, the answer streams back, and it can go on in the same chat.\n\nEach Agent is opened on its own. Find these chats in Settings, under Archived chats.",
      ),
      caution: t(
        "默认放行全部工具调用，开启前先选好审批模式。每次调用都有模型费用。",
        "By default every tool call is approved, so choose the approval mode first. Each call costs model use.",
      ),
      begin: [
        t(
          "打开 Agent 设置，选「API」，打开「开启 API 访问」。",
          "Open the Agent's settings, select API and turn on Enable API access.",
        ),
        t(
          "点「新建密钥」，填名称并复制。密钥只显示一次。",
          "Select New key, name it and copy the key. It is shown once.",
        ),
        t(
          "在「试一试」里点「运行」，再把「示例」里的代码交给你的程序。",
          "Under Try it select Run, then use the code under Examples in your program.",
        ),
      ],
      wires: ["library:agent-api", "command:agent api", "skill:agent-development/penguin-sdk"],
      code: [
        at("packages/server/src/amsp/routes.ts", "对外的 HTTP 接口", "The public HTTP routes"),
        at("packages/server/src/amsp/gate.ts", "判断是否放行", "Decides who may enter"),
        at(
          "library/agent-api/src/agent-api.ts",
          "每个 Agent 的开关与密钥",
          "The switch and keys of each Agent",
        ),
      ],
      links: [doc("agent-api", "Agent API", "Agent API")],
    },
  ),
  part(
    "agent-api/keys",
    t("密钥", "Keys"),
    t(
      "一个密钥只能调用一个 Agent，删除后立即失效。",
      "A key opens one Agent. Delete it and it stops working at once.",
    ),
    {
      code: [at("packages/server/src/amsp/keys.ts", "生成与校验", "Makes and checks them")],
    },
  ),
  part(
    "agent-api/approvals",
    t("审批", "Approvals"),
    t("由程序回答，或由你在界面里回答。", "Answered by the program, or by you in the app."),
    {
      code: [at("packages/server/src/amsp/approvals.ts", "等待回答的调用", "The calls that wait")],
    },
  ),
  part(
    "agent-api/client",
    t("客户端", "Client"),
    t(
      "TypeScript 有现成的包，其他语言直接用 HTTP。",
      "A package for TypeScript; any other language uses HTTP.",
    ),
    {
      code: [
        at("packages/amsp/src/client.ts", "发起运行并读取回答", "Runs it and reads the answer"),
      ],
    },
  ),
  part(
    "agent-api/limits",
    t("并发", "Concurrency"),
    t(
      "对话正忙或达到上限时直接拒绝，不排队。",
      "A busy chat or a full Agent is refused, never queued.",
    ),
    {
      code: [at("packages/server/src/amsp/admission.ts", "接受或拒绝", "Accepts or refuses")],
      facts: [
        {
          label: t("默认同时运行", "Runs at once by default"),
          from: "value:library/agent-api/src/agent-api.ts#DEFAULT_API_CONCURRENT_RUNS",
        },
      ],
    },
  ),
  part(
    "agent-api/server-switch",
    t("总开关", "The server's switch"),
    t(
      "管理员可以关闭整台服务器的 Agent API。",
      "An admin can turn the Agent API off for the whole server.",
    ),
    {
      code: [
        at(
          "library/setting/src/web/agent-api-section.tsx",
          "「设置」里的开关",
          "The switch in Settings",
        ),
      ],
    },
  ),

  capability(
    "trigger",
    "builtin",
    t("定时任务", "Trigger"),
    t("按计划自动执行任务", "Scheduled task runs"),
    {
      more: t(
        "对它说「每天早上八点写一份行业简报」，它就会按时动手，结果写在对话里。只做一次的事也可以定时间。",
        'Tell it "write an industry brief at eight every morning" and it starts on time, with the result in the chat. You can also set something for one date only.',
      ),
      caution: t(
        "到点时电脑没开或程序没运行，这次就跳过，不会补做。每次运行都要花模型费用。",
        "If the computer or PenguinHarness is off at that time, the run is skipped and not made up. Each run costs model use.",
      ),
      begin: [
        t(
          "打开一段已经开始的对话，点右上角的「右侧栏」，选「定时任务」。",
          "In a chat you have already started, select Right sidebar at the top right, then Scheduled tasks.",
        ),
        t(
          "点「用 AI 创建」，写明做什么、什么时候做，再点「在本对话中编辑」。",
          "Select Create with AI, say what to do and when, then select Edit in this conversation.",
        ),
        t(
          "看一遍输入框里的内容，按发送。AI 会建好，并告诉你定的时间。",
          "Read what is now in the message box and send it. The AI sets it up and tells you the time.",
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
];

const tools: MapNodeInput[] = [
  group(
    "tools",
    t("工具", "Tools"),
    t("能搜，也能看、画、说。", "It can search, see, draw and speak."),
  ),
  capability(
    "search",
    "tools",
    t("搜索", "Search"),
    t("联网搜索，附来源", "Web search with sources"),
    {
      more: t(
        "新闻、价格、软件的最新版本，AI 自己记不住，它会先上网查，再告诉你，并附上看过的网页。\n\n问题大一些，就说「深入研究一下」：它会查很多网页，写成一份带出处的报告。",
        "The AI does not know today's news, prices or software versions by heart. It looks them up first, then answers and shows the pages it read.\n\nFor a bigger question, ask it to research in depth: it reads many pages and writes a report with its sources.",
      ),
      caution: t(
        "每次搜索单独计费，深入研究会搜很多次。要紧的事，点开出处看一眼。",
        "Every search is billed on its own, and a report takes many. For anything important, open the sources yourself.",
      ),
      begin: [
        t(
          "打开「模型库」的「默认模型设置」，在「工具」下选好网页搜索和读取网页的模型。",
          "Open Models, then Default model settings, and choose a model for web search and one for reading a web page.",
        ),
        t(
          "在对话里说：搜一下这周末上海有什么展览。",
          "Ask in a chat: search for exhibitions in London this weekend.",
        ),
      ],
      wires: [
        "command:tools search",
        "command:tools fetch",
        "repository:model-message-stream-protocol",
        "repository:penguin-harness-apps",
      ],
      code: [
        at(
          "plugins/multimodal-tools/src/operations.ts",
          "搜索和读网页的定义",
          "Defines search and fetch",
          "OPERATIONS",
        ),
        at(
          "plugins/multimodal-tools/src/accepts.ts",
          "哪些模型能搜索",
          "Which models can search",
          "ACCEPTS",
        ),
        at(
          "plugins/multimodal-tools/skills/deep-research/SKILL.md",
          "多次搜索，写成带来源的报告",
          "Many searches, one report with its sources",
        ),
      ],
      links: [doc("models", "模型与供应商", "Models and providers")],
    },
  ),
  capability(
    "multimodal",
    "tools",
    t("多模态", "Multimodal"),
    t("图像、视频与语音", "Images, video, speech"),
    {
      more: t(
        "聊天用的模型不一定会看图或画图。它可以把这样的事交给擅长的模型：看图、画图、做视频、朗读、把录音变成文字，每件事用哪个模型由你选。\n\n想专门画图，打开「图像工作室」。",
        "The model you chat with may not see or draw. It can hand such a job to one that does: reading a picture, drawing, making a video, reading aloud, or turning a recording into text. You choose the model for each.\n\nTo work on pictures alone, open Image Studio.",
      ),
      caution: t(
        "每次使用单独计费，图片和视频通常比文字贵得多。",
        "Each use is billed on its own. Pictures and video usually cost far more than text.",
      ),
      begin: [
        t(
          "打开「模型库」的「默认模型设置」，在「多模态」下给要用的各选一个模型。",
          "Open Models, then Default model settings, and choose a model for each job you want.",
        ),
        t(
          "在对话里直接说：画一只在台灯下看书的企鹅。",
          "Then just ask in a chat: draw a penguin reading under a desk lamp.",
        ),
        t(
          "想用说的，点输入框旁的话筒。",
          "To speak instead of typing, select the microphone beside the message box.",
        ),
      ],
      wires: [
        "file:projects/<project>/.multimodal-tools",
        ...["i2t", "t2i", "t2v", "t2s", "s2t", "t2t", "list", "status", "cancel"].map(
          (name) => `command:tools ${name}`,
        ),
        "repository:model-message-stream-protocol",
        "repository:penguin-harness-apps",
      ],
      code: [
        at("plugins/multimodal-tools/src/tools.ts", "执行每个工具", "Runs each tool"),
        at("plugins/multimodal-tools/src/runs.ts", "保存每次运行和结果", "Keeps each run"),
        at("plugins/multimodal-tools/workbenches/images/index.ts", "图像工作室", "Image Studio"),
      ],
      links: [doc("models", "模型与供应商", "Models and providers")],
    },
  ),
];

const extensions: MapNodeInput[] = [
  group(
    "extensions",
    t("插件", "Plugins"),
    t("要用哪个就打开哪个，各管一件事。", "Open the one you need. Each does one job."),
  ),

  capability(
    "model",
    "extensions",
    t("模型库", "Model"),
    t("模型接入与参数配置", "Providers and settings"),
    {
      more: t(
        "用哪家的模型由你决定。DeepSeek、OpenAI、Google 这样的公司会给你一个密钥，填进来就能用。TokenDance 和 Penguin Go 点一下登录就行，装在自己电脑上的模型也能接。\n\n能力强的通常更贵。小事选便宜的，对话进行到一半也能换。",
        "You decide whose model the AI runs on. Companies such as DeepSeek, OpenAI and Google give you a key: enter it here and their models work. TokenDance and Penguin Go only need you to sign in, and a model on your own computer works too.\n\nThe most capable ones usually cost more. Take a cheaper one for small jobs, and change it in the middle of a chat if you like.",
      ),
      caution: t(
        "用哪家的模型，对话内容就会发给哪家，费用也由它向你收。",
        "Your chats are sent to the company whose model you use, and that company bills you.",
      ),
      begin: [
        t(
          "打开「应用中心」里的「模型库」。有「未连接」字样的几家，点它登录就行，不用密钥。",
          "Open Models in the App Center. Where a company shows Not connected, select that and sign in; you need no key.",
        ),
        t(
          "别家点齿轮、「分组设置…」、「前往密钥管理」，注册后把密钥复制回来保存。",
          "For the others: the gear, Group settings…, Manage keys. Sign up there, copy the key back and save.",
        ),
        t(
          "点「默认模型设置」选一个，新对话就会用它。",
          "Select Default model settings and pick one. New chats will use it.",
        ),
      ],
      wires: [
        "command:config model",
        "file:projects/<project>/.project_config.toml",
        "skill:agent-development/penguin-config",
        "skill:agent-development/unified-llm-api",
        "skill:model-development/ollama",
        "skill:model-development/vllm",
        "repository:model-message-stream-protocol",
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
    },
  ),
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
    "extensions",
    t("插件市场", "Plugins"),
    t("插件的安装与更新", "Install and update"),
    {
      more: t(
        "想让 AI 做幻灯片、分析数据或搜索网页，装上对应的插件就行。自带的默认 Agent 已经装好大部分；你自己新建的 Agent，要另外给它装。\n\n装错了不要紧，在插件详情里点「卸载」就能拿掉，它做出来的东西会留下。",
        "To have the AI make slides, analyse data or search the web, install the plugin for it. The default Agent already has most of them. An Agent you make yourself needs its own.\n\nA wrong choice is easy to undo: select Uninstall in the plugin's details. What you made with its app stays.",
      ),
      caution: t(
        "有些插件会在电脑上运行程序。从别处导入时，只装信得过的。",
        "Some plugins run programs on your computer. When you import one from elsewhere, install only what you trust.",
      ),
      begin: [
        t(
          "点左侧的「插件市场」，挑一个，点「安装」。",
          "Open Plugins on the left, pick one and select Install.",
        ),
        t(
          "看一眼「安装到」后面是哪个 Agent，不对就点「更改」，再点「安装」。",
          "Check the Agent after Install to, select Change if it is the wrong one, then Install.",
        ),
        t(
          "装好后点「打开」，它会带你到这个应用或一个新对话。",
          "When it is done, select Open. It takes you to the app or a new chat.",
        ),
      ],
      wires: [
        "command:exec",
        "command:agent plugin",
        "library:toolchain",
        "package:web-plugin",
        "file:projects/<project>/agents/<agent>/agent_state/hooks",
        "file:plugins",
        "file:.cache",
        "skill:agent-development/penguin-plugin",
        "extensions/skills/skill-porting/plugin-porting",
        "plugin:penguin-testing-electron",
        "repository:penguin-harness-plugins",
        "repository:penguin-harness-apps",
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
    "extensions",
    t("应用中心", "App Center"),
    t("应用的统一入口", "One entry to all apps"),
    {
      more: t(
        "和手机桌面一样，点图标就打开。自带的有模型库、插件市场和成本中心，插件带来的有 AI PPT、图像工作室。缺什么，也可以让 AI 现做一个。\n\n应用打开后可以最小化，它会继续运行；再点一次图标就回来。",
        "It works like the home screen of a phone: select an icon to open the app. Models, Plugins and the Cost Center are built in; plugins bring others, such as AI Slides and Image Studio. If one is missing, have the AI make it.\n\nMinimize an open app and it keeps running. Select its icon to come back to it.",
      ),
      begin: [
        t("点左侧的「应用中心」，再点一个图标。", "Select App Center on the left, then an icon."),
        t(
          "拖动图标换位置，把一个拖到另一个上，就成了一组。",
          "Drag an icon to move it, or drop it on another to make a folder of the two.",
        ),
        t(
          "想要新的，点「用 AI 创建」，说说你要什么。",
          "For a new one, select Create with AI and say what you need.",
        ),
      ],
      wires: [
        "file:projects/<project>/agents/<agent>/agent_state.git",
        "file:projects/<project>/agents/<agent>/app",
        "file:app",
        "file:run/<project>/<agent>/<app>",
        "plugin:agent-state-gix",
        "plugin:agent-state-gitcl",
        "skill:agent-development/penguin-plugin",
        "repository:penguin-harness-apps",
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

  capability(
    "cost",
    "extensions",
    t("成本中心", "Cost"),
    t("Token 用量与费用", "Token usage and cost"),
    {
      more: t(
        "今天、最近 7 天和更久花了多少，一眼就能看到，也能只看某个 Agent 或某个模型。\n\n想少花一点，先看哪个模型花得最多，给小事换个便宜的。",
        "See at a glance what today, the last 7 days or a longer time cost, for everything or for one Agent or model.\n\nTo spend less, look for the model that costs most and give small jobs a cheaper one.",
      ),
      caution: t(
        "金额是按价格估算的，以模型公司的账单为准。没填价格的模型不会算进去。普通对话没有花费上限。",
        "Amounts are estimates; the model company's bill counts. Models without a price are left out. Chats have no limit.",
      ),
      begin: [
        t("打开「应用中心」里的「成本中心」。", "Open Cost Center in the App Center."),
        t(
          "在上面选一个 Agent、一个模型或一段时间。",
          "Choose an Agent, a model or a time range at the top.",
        ),
      ],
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
    },
  ),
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
    "extensions",
    t("任务管理器", "Resources"),
    t("任务与磁盘占用", "Tasks and disk usage"),
    {
      more: t(
        "电脑变慢了，或者磁盘快满了，来这里看。「任务管理器」列出正在跑的对话和它们启动的程序，不需要的可以停掉。「存储空间」告诉你什么最占地方，哪些能放心删。",
        "Come here when the computer is slow or the disk is filling up. Task Manager lists the chats that are running and the programs they started, and lets you stop one. Storage shows what takes the most space and what is safe to delete.",
      ),
      caution: t(
        "删掉的对话找不回来，需要的话先备份。",
        "A deleted chat cannot be brought back. If you may need it, make a backup first.",
      ),
      begin: [
        t(
          "看谁在跑：打开「应用中心」里的「任务管理器」。",
          "To see what is running, open Task Manager in the App Center.",
        ),
        t(
          "腾空间：打开「设置」里的「存储空间」，点「清理临时文件」，勾选后再删。",
          "To free space, open Settings, then Storage, and use Clean up temporary files. You tick what goes.",
        ),
      ],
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

  capability(
    "backup",
    "extensions",
    t("备份", "Backup"),
    t("导出与恢复数据", "Save and restore data"),
    {
      more: t(
        "把 Project 的模型与设置、插件列表、Agent 和对话记录存成一个文件，也可以只存其中一部分。重装或换电脑后，用它恢复。\n\n恢复前会列出每一项怎样处理。本机已有的内容默认保留；新安装自带默认的 Project 和 Agent，要换成备份里的，请选「用备份替换」。恢复的定时任务处于关闭状态，恢复的对话在「已归档对话」中。",
        "Saves each Project's models and settings, the plugin list, the Agents and the conversations in one file, or only one of these parts. Restore it after a new installation or on another computer.\n\nBefore anything is restored you see what happens to each item. What is already here is kept. A new installation has a default Project and Agents of its own: choose Replace with the backup to get yours. Scheduled tasks arrive switched off, and conversations go to Archived chats.",
      ),
      caution: t(
        "不含密钥和工作文件夹里的文件，需另行保存；文件里有对话内容，请妥善保管。",
        "It holds no keys and no files of your folders: keep those yourself. It does hold your chats, so store it safely.",
      ),
      begin: [
        t(
          "用管理员账号打开「设置」里的「备份与迁移」。",
          "With an admin account, open Settings, then Backup & move.",
        ),
        t(
          "在「全部」一行点「备份」，保存文件。",
          "In the row Everything, select Back up and save the file.",
        ),
        t(
          "需要恢复时，在同一页点「恢复…」并选择文件，看过列表后确认。",
          "To restore, select Restore… on the same page, pick the file, read the list and confirm.",
        ),
      ],
      code: [
        at(
          "plugins/backup/src/server/module.ts",
          "注册备份与恢复的 HTTP 接口",
          "Registers the HTTP routes to back up and restore",
        ),
        at("plugins/backup/src/cli/index.ts", "CLI：penguin backup", "CLI: penguin backup"),
        at("plugins/backup/src/web", "「备份与迁移」设置页", "The Backup & move page"),
      ],
      links: [doc("cli", "CLI：penguin backup", "CLI: penguin backup")],
    },
  ),
  part(
    "backup/parts",
    t("四个部分", "Four parts"),
    t("可以分别备份，也可以放进一个文件。", "Saved one by one, or all in one file."),
    {
      more: t(
        "Project 的模型与设置、插件列表、Agent、对话记录。账号、消息机器人、工作文件夹和用量记录不在其中。",
        "Each Project's models and settings, the plugin list, the Agents and the conversations. Accounts, messaging bots, working folders and usage records are not among them.",
      ),
      code: [
        at("plugins/backup/src/parts", "各部分的读取与写回", "Reads and writes back each part"),
      ],
    },
  ),
  part(
    "backup/without-keys",
    t("不含密钥", "No keys"),
    t(
      "API key 和 Vault 的值都会去掉，只记下名称。",
      "API keys and Vault values are taken out; only their names stay.",
    ),
    {
      more: t(
        "恢复之后会列出要重新填写的几项。",
        "A restore ends with the list of what to enter again.",
      ),
      code: [
        at(
          "plugins/backup/src/parts/strip-config.ts",
          "从 Project 配置中去掉密钥",
          "Takes the keys out of a Project's settings",
        ),
      ],
    },
  ),
  part(
    "backup/restore",
    t("逐项恢复", "Restored item by item"),
    t(
      "先列出计划，确认后逐项写入，失败的单独列出。",
      "Shows the plan, writes item by item, and names what failed.",
    ),
    {
      more: t(
        "损坏或不完整的文件会被拒绝。选择替换时，本机已填的 API key 保留，Agent 先存一个快照。",
        "A damaged or incomplete file is refused. If you choose to replace, API keys entered here stay and an Agent is saved as a snapshot first.",
      ),
      code: [
        at(
          "plugins/backup/src/restore-driver.ts",
          "网页与 CLI 共用的恢复过程",
          "The restore that the page and the CLI share",
        ),
        at(
          "plugins/backup/src/format/format.ts",
          "备份文件的格式与检查",
          "The format of the file and its checks",
        ),
      ],
    },
  ),

  capability(
    "file-browser",
    "extensions",
    t("文件浏览", "File Browser"),
    t("类似 VS Code 的本地编辑器", "A local VS Code"),
    {
      more: t(
        "AI 刚写好的东西，在对话旁边马上能看：文档、图片、PDF、代码、视频都行，文字文件可以当场改。\n\n选中一段内容加进对话，就能请它照着改。",
        "See what the AI has just made without leaving the chat: documents, pictures, PDFs, code and video. Text files can be edited on the spot.\n\nSelect a passage and add it to the chat to say what should change.",
      ),
      caution: t(
        "在这里删除的文件不会进回收站。",
        "A file you delete here does not go to a trash folder.",
      ),
      begin: [
        t(
          "在对话里点右上角的「右侧栏」，选「文件浏览」。",
          "In a chat, select Right sidebar at the top right, then Files.",
        ),
        t(
          "在左边的列表里点一个文件；回答里提到的文件，点一下也会在这里打开。",
          "Pick a file in the list on the left. A file named in an answer opens here too when you select it.",
        ),
        t(
          "想让 AI 改哪里，就选中那段文字，点右键，选「将选中内容添加到对话」。",
          "To have a passage changed, select it, right-click and choose Add selection to conversation.",
        ),
      ],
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
          from: "value:library/workspace/src/workspace-file-policy.ts#MAX_UPLOAD_BYTES",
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
    "extensions",
    t("Terminal", "Terminal"),
    t("与对话并列的终端", "A shell beside the chat"),
    {
      more: t(
        "会用命令行的人，可以直接在对话旁边输入命令，不用另开窗口。关掉网页，正在运行的命令也不会停。\n\n它是给你用的，AI 看不到这里，也不能在这里输入。不会命令行也没关系，不影响用别的功能。",
        "If you know your way around a command line, type here beside the chat instead of opening another window. A command keeps running after you close the page.\n\nIt is yours: the AI cannot see it or type in it. If you never use a command line, you can leave it alone.",
      ),
      caution: t(
        "在这里输入的命令直接作用于运行 PenguinHarness 的那台电脑，没有撤销。",
        "What you type acts directly on the computer that runs PenguinHarness. There is no undo.",
      ),
      begin: [
        t(
          "打开一段已经开始的对话，点右上角的「右侧栏」，选「命令行终端」。",
          "In a chat you have already started, select Right sidebar at the top right, then Terminal.",
        ),
        t(
          "直接输入命令；要再开一个，点上面的「+」。",
          "Type your command. Select + above it to open another one.",
        ),
      ],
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
    "browser",
    "extensions",
    t("Browser", "Browser"),
    t("Agent 可操控的浏览器", "A browser Agents drive"),
    {
      more: t(
        "查订单、填表格、整理网页上的信息，都可以交给它。你看得见它在点哪里，随时能接过来自己操作。需要登录或付款时，它会请你来，不会自己输入密码。\n\n桌面应用自带浏览器；装上扩展，也可以用你自己的 Chrome。",
        "Let it look up orders, fill in forms or collect information from pages. You see where it clicks and can take over at any time. When a page needs a sign-in or a payment, it asks you, and never types your password.\n\nThe desktop app has a browser built in. With an extension it can use your own Chrome.",
      ),
      caution: t(
        "它用的是你的账号，网站会当成是你本人在操作。",
        "It works in your accounts, so a website takes what it does as done by you.",
      ),
      begin: [
        t(
          "在桌面应用里打开一段对话，点右上角的「右侧栏」，选「浏览器」。",
          "In the desktop app, open a chat, select Right sidebar at the top right, then Browser.",
        ),
        t(
          "打开要用的网站，自己登录一次。",
          "Go to the website you need and sign in yourself, once.",
        ),
        t(
          "在对话里说要做什么。想自己来时点「接管」，做完点「交还给 Agent」。",
          "Say in the chat what you want done. To step in, select Take control, then Hand back to Agent when you are finished.",
        ),
      ],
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
    "extensions",
    t("消息渠道", "World"),
    t("接入飞书、微信等平台", "Work from chat apps"),
    {
      more: t(
        "把一段对话接到微信、飞书、QQ 或 Telegram 的机器人上，在手机里就能派活、收结果，写好的文件也会一起发来。\n\n这个功能在应用里叫「远程控制」。这段对话所在的电脑要开着。",
        "Connect a chat to a bot in Telegram, WeChat, Feishu or QQ, then give it work and get the results on your phone, files included.\n\nIn the app this is called Remote control. The computer the chat runs on has to be on.",
      ),
      caution: t(
        "谁能给机器人发消息，谁就能指挥这段对话；别把它放进有陌生人的群。",
        "Whoever can message the bot controls this chat. Keep it out of groups with people you do not trust.",
      ),
      begin: [
        t(
          "在一段已经开始的对话上点右键，选「远程控制」。",
          "In Telegram, send /newbot to @BotFather and follow it. It answers with a long code, the Bot Token.",
        ),
        t(
          "选「微信」，点「扫码连接」，用手机微信扫一扫并确认。",
          "Right-click a chat you have started, choose Remote control, then Telegram. Paste the token and select Save.",
        ),
        t(
          "打开「启用连接」，然后在微信里给机器人发一句话。",
          "Turn on Enable connection, then write to your bot in Telegram.",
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

/** Not built yet. */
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
  ...manage,
  ...talk,
  ...builtin,
  ...tools,
  ...extensions,
  ...ideas,
];

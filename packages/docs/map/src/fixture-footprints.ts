/** What the fixture's capabilities consist of. The numbers are examples, like the rest of it. */
import type { Footprint, Guide, MapDocument, Reader, Text, Tree, TreeEntry } from "./types";

const t = (zh: string, en: string): Text => ({ zh, en });
/** The same example for each component. */
const PRINCIPLE = t(
  "保存时不覆盖别人刚写的内容",
  "A save never overwrites what somebody just wrote",
);
const REPOSITORY = "https://github.com/Prism-Shadow/penguin-harness/blob/main/";

const page = (slug: string, zh: string, en: string, size: number): MapDocument => ({
  title: t(zh, en),
  href: t(`/docs/${slug}/`, `/docs/${slug}/`),
  size,
});
const section = (slug: string, title: Text, anchor: Text, size: number): MapDocument => ({
  title,
  section: { zh: title.zh.replace(/^.+：/, ""), en: title.en.replace(/^.+: /, "") },
  href: t(`/docs/${slug}/#${anchor.zh}`, `/docs/${slug}/#${anchor.en}`),
  size,
});
const file = (path: string, title: string, size: number): MapDocument => ({
  title: t(title, title),
  href: t(REPOSITORY + path, REPOSITORY + path),
  size,
});
const guide = (path: string, size: number): Guide => ({
  href: t(REPOSITORY + path, REPOSITORY + path),
  size: { zh: size, en: size },
  path,
});
/** In tokens; the documents above are in characters. */
const skill = (plugin: string, name: string, always: number, used: number, further = 0) => ({
  id: `extensions/skills/${plugin}/${name}`,
  name,
  always,
  used,
  further,
});
const frontend = file(
  ".agents/skills/penguin-harness-frontend/SKILL.md",
  "penguin-harness-frontend",
  21_480,
);

interface Row extends Pick<Footprint, "usage"> {
  code: Record<string, number>;
  commands?: string[];
  skills?: Footprint["skills"];
  /** Paths of the data folder; the tree is made of them. */
  data?: string[];
  documents?: Partial<Record<Reader, MapDocument[]>>;
}

const ROWS: Record<string, Row> = {
  chat: {
    code: { "library/session/src/web/chat": 41_900, "packages/core/src/engine": 9_640 },
    commands: ["chat", "run"],
    data: ["uploads/"],
    usage: {
      person: t("侧栏 → 新建对话", "Sidebar → New chat"),
      agent: t("penguin run", "penguin run"),
    },
    documents: {
      person: [
        page("chat", "对话", "Chat", 24_310),
        page("goal-mode", "目标模式", "Goal mode", 8_120),
      ],
      developer: [frontend],
    },
  },
  a2ui: {
    code: { "library/a2ui": 5_210, "plugins/a2ui": 640 },
    skills: [skill("a2ui", "a2ui", 47, 5_959, 3_405)],
    usage: {
      person: t("对话里直接点选", "Click in the chat"),
      agent: t("Skill：a2ui", "Skill: a2ui"),
    },
    documents: {
      person: [
        section(
          "chat",
          t("对话：富输出组件", "Chat: Rich output blocks"),
          t("富输出组件", "rich-output-blocks"),
          2_040,
        ),
      ],
      agent: [file("plugins/a2ui/skills/a2ui/SKILL.md", "a2ui", 9_870)],
    },
  },
  search: {
    code: {},
    commands: ["tools search", "tools fetch"],
    usage: {
      person: t("在对话里问", "Ask in a chat"),
      agent: t("penguin tools search", "penguin tools search"),
    },
  },
  multimodal: {
    code: { "plugins/multimodal-tools": 3_003 },
    commands: ["tools i2t", "tools t2i"],
    skills: [skill("multimodal-tools", "multimodal-tools", 69, 1_169)],
    usage: {
      person: t("在对话里说", "Ask in a chat"),
      agent: t("penguin tools t2i", "penguin tools t2i"),
    },
  },
  machines: {
    code: { "library/machine": 20_400 },
    commands: ["machine add", "machine list", "machine remove"],
    data: ["machines/"],
    usage: { person: t("设置 → 远程机器", "Settings → Machines"), agent: null },
    documents: { person: [page("remote-control", "远程机器", "Machines", 11_700)] },
  },
  project: {
    code: { "library/project": 11_800 },
    commands: ["project create", "project list"],
    data: ["projects/<project>/", "projects/<project>/.project_config.toml"],
    usage: {
      person: t("左上角 → 切换 Project", "Top left → switch Project"),
      agent: t("penguin project list", "penguin project list"),
    },
  },
  agent: {
    code: { "library/agent": 27_900, "packages/core/src/state": 8_800 },
    commands: ["agent create", "agent export", "agent import", "agent list"],
    skills: [skill("agent-development", "agent-initialization", 88, 3_508, 1_643)],
    data: ["projects/<project>/agents/<agent>/", "projects/<project>/agents/<agent>/agent_state/"],
    usage: {
      person: t("侧栏 → Agent", "Sidebar → Agents"),
      agent: t("penguin agent create", "penguin agent create"),
    },
    documents: {
      person: [page("agents", "Agent", "Agents", 14_020)],
      agent: [
        file(
          "plugins/agent-development/skills/agent-initialization/SKILL.md",
          "agent-initialization",
          15_220,
        ),
      ],
      developer: [file("library/agent/README.md", "library/agent", 1_930)],
    },
  },
  workspace: {
    code: { "library/workspace": 13_300 },
    data: ["projects/<project>/workspaces/"],
    usage: { person: t("新建对话 → 选文件夹", "New chat → choose a folder"), agent: null },
  },
  session: {
    code: { "library/session": 33_200, "library/trace": 16_100 },
    commands: ["session fork", "session list", "session show", "trace show"],
    skills: [skill("trace-lookup", "trace-lookup", 68, 867)],
    data: [
      "projects/<project>/agents/<agent>/traces/",
      "projects/<project>/agents/<agent>/scratchpad/",
    ],
    usage: {
      person: t("侧栏 → 对话列表", "Sidebar → chat list"),
      agent: t("penguin session list", "penguin session list"),
    },
    documents: {
      person: [page("sessions-and-traces", "Session 与 Trace", "Sessions and Traces", 12_640)],
      agent: [file("plugins/trace-lookup/skills/trace-lookup/SKILL.md", "trace-lookup", 3_209)],
    },
  },
  model: {
    code: { "library/model": 28_700, "packages/core/src/llm": 12_300 },
    commands: ["config model add", "config model list", "config model remove"],
    skills: [skill("agent-development", "unified-llm-api", 52, 6_915)],
    data: ["model-cache.json"],
    usage: {
      person: t("侧栏 → 模型库", "Sidebar → Models"),
      agent: t("penguin config model add", "penguin config model add"),
    },
    documents: { person: [page("models", "模型", "Models", 31_050)] },
  },
  plugins: {
    code: { "library/plugin": 42_600, "packages/core/src/plugin": 5_400 },
    commands: ["agent plugin add", "agent plugin list", "plugin check", "plugin pack"],
    skills: [skill("agent-development", "penguin-plugin", 143, 18_071, 13_833)],
    data: ["plugins/"],
    usage: {
      person: t("侧栏 → 插件市场", "Sidebar → Plugins"),
      agent: t("Skill：penguin-plugin", "Skill: penguin-plugin"),
    },
    documents: {
      person: [
        page("plugins", "插件", "Plugins", 18_400),
        page("skills", "Skills", "Skills", 13_260),
      ],
      agent: [
        file("plugins/agent-development/skills/penguin-plugin/SKILL.md", "penguin-plugin", 74_876),
      ],
      developer: [file("library/plugin/README.md", "library/plugin", 4_410)],
    },
  },
  "app-center": {
    code: { "library/workbench": 15_700 },
    data: ["projects/<project>/agents/<agent>/workbenches/"],
    usage: { person: t("侧栏 → 应用中心", "Sidebar → App Center"), agent: null },
  },
  cost: {
    code: { "library/cost": 6_900 },
    commands: ["cost"],
    usage: {
      person: t("侧栏 → 成本中心", "Sidebar → Cost"),
      agent: t("penguin cost", "penguin cost"),
    },
    documents: { person: [page("usage", "用量与成本", "Usage and cost", 7_880)] },
  },
  resources: {
    code: { "library/observability": 5_600, "plugins/task-manager": 1_120 },
    commands: ["ps"],
    skills: [skill("task-manager", "task-manager", 75, 804)],
    usage: {
      person: t("侧栏 → 任务管理器", "Sidebar → Task manager"),
      agent: t("penguin ps", "penguin ps"),
    },
    documents: {
      agent: [file("plugins/task-manager/skills/task-manager/SKILL.md", "task-manager", 3_923)],
    },
  },
  backup: {
    code: { "plugins/backup": 2_600 },
    commands: ["backup all", "backup restore"],
    usage: {
      person: t("设置 → 备份与迁移", "Settings → Backup & move"),
      agent: null,
    },
    documents: {
      person: [
        section(
          "cli",
          t("CLI：penguin backup", "CLI: penguin backup"),
          t("penguin-backup", "penguin-backup"),
          2_700,
        ),
      ],
    },
  },
  "file-browser": {
    code: { "library/workspace/src/web/files": 8_300 },
    usage: { person: t("右侧栏 → 文件", "Side panel → Files"), agent: null },
    documents: { person: [page("files", "文件", "Files", 9_300)] },
  },
  terminal: {
    code: { "library/terminal": 7_700 },
    data: ["shell-startup/"],
    usage: {
      person: t("右侧栏 → 终端", "Side panel → Terminal"),
      agent: t("工具 exec_command", "Tool exec_command"),
    },
    documents: {
      person: [
        section(
          "chat",
          t("对话：使用终端", "Chat: Use a terminal"),
          t("使用终端", "use-a-terminal"),
          1_310,
        ),
      ],
    },
  },
  mcp: {
    code: { "packages/core/src/environment/mcp": 1_100, "library/agent/src/web/agents": 900 },
    usage: {
      person: t("Agent → 设置 → 工具", "Agents → Settings → Tools"),
      agent: t("改 system_config.yaml", "Edits system_config.yaml"),
    },
    documents: {
      person: [
        section(
          "agents",
          t("Agent：添加 MCP Server", "Agents: Add an MCP server"),
          t("添加-mcp-server", "add-an-mcp-server"),
          3_100,
        ),
      ],
    },
  },
  skill: {
    code: { "packages/skills": 700, "library/agent/src/web/skills": 600 },
    skills: [skill("agent-development", "agent-initialization", 88, 3_508, 1_643)],
    data: ["projects/<project>/agents/<agent>/agent_state/skills/"],
    usage: {
      person: t("输入「/」→ 选择技能", "Type / → pick a Skill"),
      agent: t("自动读取 SKILL.md", "Reads the SKILL.md by itself"),
    },
    documents: { person: [page("skills", "Skill 与插件", "Skills and plugins", 21_300)] },
  },
  sandbox: {
    code: { "library/sandbox": 2_300, "plugins/sandbox-bwrap": 1_200 },
    usage: {
      person: t("设置 → Agent 运行沙箱", "Settings → Agent Sandbox"),
      agent: null,
    },
  },
  memory: {
    code: { "library/agent/src/memory-service.ts": 900, "packages/core/src/state/memory.ts": 500 },
    data: ["projects/<project>/agents/<agent>/agent_state/memory/"],
    usage: {
      person: t("在对话里写「记住：…」", 'Write "Remember: …" in a chat'),
      agent: t("读写 agent_state/memory", "Files in agent_state/memory"),
    },
  },
  vault: {
    code: { "packages/core/src/state/agent-vault.ts": 160 },
    commands: ["config vault list", "config vault remove", "config vault set"],
    data: ["projects/<project>/agents/<agent>/agent_state/.vault.toml"],
    usage: {
      person: t("Agent → 设置 → 密钥保险柜", "Agents → Settings → Vault"),
      agent: t("penguin config vault set", "penguin config vault set"),
    },
  },
  "agent-api": {
    code: { "library/agent-api": 600, "packages/server/src/amsp": 1_700 },
    commands: ["agent api keys create", "agent api status"],
    usage: {
      person: t("Agent → 设置 → API", "Agents → Settings → API"),
      agent: t("penguin agent api status", "penguin agent api status"),
    },
    documents: { person: [page("agent-api", "Agent API", "Agent API", 18_200)] },
  },
  trigger: {
    code: { "library/schedule": 6_400 },
    commands: ["schedule add", "schedule list", "schedule remove"],
    data: ["projects/<project>/agents/<agent>/agent_state/schedule/"],
    usage: {
      person: t("右侧栏 → 定时任务", "Side panel → Scheduled tasks"),
      agent: t("penguin schedule add", "penguin schedule add"),
    },
    documents: { person: [page("schedules", "定时任务", "Scheduled tasks", 6_720)] },
  },
  browser: {
    code: { "plugins/browser-automation": 24_800 },
    commands: ["browser click", "browser open", "browser read"],
    skills: [skill("browser-automation", "browser-automation", 186, 4_140, 3_071)],
    data: ["builtin-browser/"],
    usage: {
      person: t("右侧栏 → 浏览器", "Side panel → Browser"),
      agent: t("penguin browser open", "penguin browser open"),
    },
    documents: {
      person: [page("builtin-browser", "内置浏览器", "Built-in browser", 10_150)],
      agent: [
        file(
          "plugins/browser-automation/skills/browser-automation/SKILL.md",
          "browser-automation",
          16_767,
        ),
      ],
    },
  },
  world: {
    code: { "library/messaging": 21_300 },
    commands: ["messaging bind", "messaging list"],
    data: ["messaging/"],
    usage: { person: t("右侧栏 → 消息渠道", "Side panel → Channels"), agent: null },
    documents: { developer: [file("library/messaging/README.md", "library/messaging", 2_750)] },
  },
};

const idOf = (path: string) =>
  `engine/disk/${path.replace(/[^a-z_]+/g, "-").replace(/^-|-$/g, "")}`;

export const fixtureFootprints: Record<string, Footprint> = Object.fromEntries(
  Object.entries(ROWS).map(([id, { code, commands, skills, data, usage, documents }]) => [
    `capabilities/${id}`,
    {
      lines: Object.values(code).reduce((all, lines) => all + lines, 0),
      code: Object.entries(code).map(([path, lines]) => ({ path, lines })),
      commands: commands ?? [],
      skills: skills ?? [],
      data: (data ?? []).map(idOf),
      usage,
      principle: PRINCIPLE,
      guides: {
        person: {
          href: t(`/map/capabilities/${id}/`, `/map/capabilities/${id}/`),
          size: { zh: 210, en: 120 },
        },
        agent: guide(
          `plugins/agent-development/skills/penguin-orchestration/reference/${id}.md`,
          2_400,
        ),
        developer: guide(`.agents/skills/penguin-harness-dev/reference/components/${id}.md`, 3_900),
      },
      documents: { person: [], agent: [], developer: [], ...documents },
    },
  ]),
);

const owned = Object.values(fixtureFootprints).reduce((all, { lines }) => all + lines, 0);
export const fixtureLines = { shared: 168_000, all: owned + 168_000 };

const entries = Object.values(ROWS).flatMap(({ data = [] }) =>
  data.map((path): TreeEntry => ({ id: idOf(path), name: path })),
);
/** The entries the footprints name, side by side. */
export const fixtureData: Tree = {
  id: "data",
  entries,
};

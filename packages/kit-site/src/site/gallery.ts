/**
 * The Gallery's data: the app's surfaces as the gallery app lists them
 * (packages/ui-gallery/src/app/surfaces.ts, read as it is: a pure module), their copy in both
 * languages, the framed app's address and the still images scripts/capture-gallery.mjs writes.
 *
 * The framed app is the gallery's own document (packages/ui-gallery/app.html: the real Web App
 * against the in-browser demo API), built into the site's `app/` folder (scripts/build-app.mjs)
 * and served there by the dev server (`galleryApp()` in vite.config.ts). It reads its route, mode
 * and language from the URL (packages/ui-gallery/src/app/frame.ts); everything else starts at the
 * app's defaults.
 */
import {
  SURFACE_GROUPS,
  SURFACES,
  type Surface,
  type SurfaceGroupId,
  type SurfaceId,
} from "../../../ui-gallery/src/app/surfaces"

export { SURFACE_GROUPS, SURFACES, type Surface, type SurfaceId }

type L = { en: string; zh: string }

export const groupTitles: Record<SurfaceGroupId, L> = {
  conversation: { en: "Conversation", zh: "对话" },
  workbench: { en: "Workbench", zh: "工作台" },
  resources: { en: "Resources", zh: "资源" },
  measure: { en: "Measure", zh: "度量" },
  system: { en: "System", zh: "系统" },
  company: { en: "Company", zh: "公司" },
}

export const surfaceCopy: Record<SurfaceId, { title: L; description: L }> = {
  chat: {
    title: { en: "Chat", zh: "对话" },
    description: {
      en: "A finished task: thinking, three tool calls, a diff, and an answer with a table and code.",
      zh: "一次完成的任务：思考、三次工具调用、一处差异，以及带表格和代码的回答。",
    },
  },
  "chat-running": {
    title: { en: "Chat · tool running", zh: "对话 · 工具运行中" },
    description: {
      en: "A command is running, and its tool row shows the status and a timer.",
      zh: "一条命令正在执行，工具行显示运行状态和计时。",
    },
  },
  "chat-thinking": {
    title: { en: "Chat · thinking", zh: "对话 · 思考中" },
    description: {
      en: "The model is thinking, and the thinking row grows as it goes.",
      zh: "模型正在思考，思考行随之增长。",
    },
  },
  "chat-streaming": {
    title: { en: "Chat · streaming", zh: "对话 · 流式输出" },
    description: {
      en: "The answer streams in, then plays again after a pause.",
      zh: "回答正在流式到达，停留片刻后重新播放。",
    },
  },
  "chat-approval": {
    title: { en: "Chat · awaiting approval", zh: "对话 · 待审批" },
    description: {
      en: "A command waits for approval. Allow or deny it and the task finishes.",
      zh: "一条命令等待审批，允许或拒绝之后任务继续并结束。",
    },
  },
  "chat-harness": {
    title: { en: "Chat · system rows", zh: "对话 · 系统写入的行" },
    description: {
      en: "Every row the app itself adds: handoffs, Skills, MCP, background tasks, schedules, reconnects, errors, compaction and goal mode.",
      zh: "应用自己写入的每一种行：交接、Skill、MCP、后台任务、定时触发、重连、报错、压缩与目标模式。",
    },
  },
  "chat-org": {
    title: { en: "Chat · organization trigger", zh: "对话 · 组织触发" },
    description: {
      en: "A desk session the organization’s scheduler opened, its trigger folded to one line.",
      zh: "组织调度器为员工工位开启的会话，触发块折叠成一行。",
    },
  },
  "chat-rsi": {
    title: { en: "Chat · self-evolution round", zh: "对话 · 自进化一轮" },
    description: {
      en: "One Agent improves another against a benchmark and keeps the higher-scoring version.",
      zh: "一个 Agent 按 Benchmark 优化另一个 Agent，保留分数更高的版本。",
    },
  },
  "company-overview": {
    title: { en: "Company · overview", zh: "公司 · 概览" },
    description: {
      en: "The organization at a glance: today’s events, what waits on you, the board, the budget and the latest all-hands messages.",
      zh: "组织的概览：今天的日程、待你处理的事、看板、预算和全员频道的最新消息。",
    },
  },
  "company-channel": {
    title: { en: "Company · channel", zh: "公司 · 频道" },
    description: {
      en: "The all-hands channel: messages from employees and members, @mentions, system notices and the composer.",
      zh: "全员频道：员工和成员的消息、@ 提及、系统通知和输入框。",
    },
  },
  "company-chart": {
    title: { en: "Company · org chart", zh: "公司 · 组织架构" },
    description: {
      en: "The org chart: the CEO and the employees under it, with each one’s state, duties and budget.",
      zh: "组织架构：CEO 和下属，各自的状态、职责和预算。",
    },
  },
  "company-calendar": {
    title: { en: "Company · calendar", zh: "公司 · 日程" },
    description: {
      en: "The employees’ timed events: weekly and daily triggers, their last outcome and a paused one.",
      zh: "员工的定时事件：每周和每天的触发、上次结果和暂停的事件。",
    },
  },
  "company-tickets": {
    title: { en: "Company · tickets", zh: "公司 · 工单" },
    description: {
      en: "The ticket board: five columns, with a running, a blocked and a review ticket.",
      zh: "工单看板：五列，含运行中、受阻和待审核的工单。",
    },
  },
  "company-finance": {
    title: { en: "Company · finance", zh: "公司 · 财务" },
    description: {
      en: "This month’s spend: the daily curve, the spend by employee and by ticket, and a paused budget.",
      zh: "本月花费：每日曲线、按员工和工单的花费，以及暂停的预算。",
    },
  },
  "company-handbook": {
    title: { en: "Company · handbook", zh: "公司 · 手册" },
    description: {
      en: "The organization’s handbook: the documents every run reads first.",
      zh: "组织手册：每次运行先读的文档。",
    },
  },
  "chat-new": {
    title: { en: "New chat", zh: "新对话" },
    description: {
      en: "The draft: pick the Agent, workspace, approval mode and model, then send.",
      zh: "草稿页：选择 Agent、工作区、审批模式和模型，然后发送。",
    },
  },
  agents: {
    title: { en: "Agents", zh: "Agent" },
    description: {
      en: "Every Agent with its activity, chats, tools, Skills and schedules.",
      zh: "每个 Agent 的活动、对话、工具、Skill 与定时任务。",
    },
  },
  "agent-settings": {
    title: { en: "Agent settings", zh: "Agent 设置" },
    description: {
      en: "One Agent’s overview, prompt, memory, runtime, tools, Skills, hooks, Vault and schedules.",
      zh: "一个 Agent 的概览、提示词、记忆、运行时、工具、Skill、钩子、Vault 与定时任务。",
    },
  },
  schedules: {
    title: { en: "Schedules", zh: "定时任务" },
    description: {
      en: "An Agent’s schedules: period, next run, bound session and model.",
      zh: "Agent 的定时任务：周期、下次触发、绑定的会话与模型。",
    },
  },
  apps: {
    title: { en: "App Center", zh: "应用中心" },
    description: {
      en: "The Project’s apps as tiles, with their build states and a group.",
      zh: "Project 的应用图块，含构建状态与分组。",
    },
  },
  plugins: {
    title: { en: "Plugins", zh: "插件" },
    description: {
      en: "Every plugin by category, to regroup or search.",
      zh: "按分类列出的插件，可换分组、可搜索。",
    },
  },
  models: {
    title: { en: "Models", zh: "模型" },
    description: {
      en: "Models by provider: default, credentials, pricing, context window and usage.",
      zh: "按供应商分组的模型：默认模型、凭据、价格、上下文窗口与用量。",
    },
  },
  machines: {
    title: { en: "Machines", zh: "机器" },
    description: {
      en: "This machine and remote ones: install state, connection and probes.",
      zh: "本机与远程机器：安装状态、连接与探测结果。",
    },
  },
  usage: {
    title: { en: "Cost center", zh: "成本中心" },
    description: {
      en: "Thirty days of tokens, spend, requests and success rate, grouped as you choose.",
      zh: "三十天的 Token、花费、请求数与成功率，可按需分组。",
    },
  },
  tasks: {
    title: { en: "Task Manager", zh: "任务管理器" },
    description: {
      en: "The running task tree: pages, the sessions they opened, and each process’s CPU and memory.",
      zh: "正在运行的任务树：页面、页面开出的会话，以及每个进程的 CPU 与内存。",
    },
  },
  benchmark: {
    title: { en: "Self-Evolution Workbench", zh: "自进化工作台" },
    description: {
      en: "The default Agent’s benchmarks: state, cases and score trend.",
      zh: "默认 Agent 的 Benchmark 列表：状态、用例数与分数走势。",
    },
  },
  "benchmark-detail": {
    title: { en: "Benchmark detail", zh: "Benchmark 详情" },
    description: {
      en: "One benchmark: score curve, per-case scores, case files and the tasks started from it.",
      zh: "一个 Benchmark：分数曲线、各用例得分、用例文件，以及从这里发起的任务。",
    },
  },
  settings: {
    title: { en: "Settings", zh: "设置" },
    description: {
      en: "Settings: account, app, administration and extensions, each category a page.",
      zh: "设置：账户、应用、管理与扩展，每个分类一页。",
    },
  },
  "settings-appearance": {
    title: { en: "Appearance settings", zh: "外观设置" },
    description: {
      en: "Settings open at Appearance: mode, accent, text size and fonts.",
      zh: "设置停在「外观」：明暗、强调色、字号与字体。",
    },
  },
  "settings-storage": {
    title: { en: "Storage", zh: "存储空间" },
    description: {
      en: "Settings open at Storage: disk use by category, Project and folder, and cleanup.",
      zh: "设置停在「存储空间」：按分类、Project 与文件夹的占用，以及清理。",
    },
  },
  "desktop-window": {
    title: { en: "Desktop window", zh: "桌面窗口" },
    description: {
      en: "The desktop app’s main window on Windows, with its title band and window buttons.",
      zh: "Windows 上桌面端的主窗口，带标题栏和窗口按钮。",
    },
  },
  login: {
    title: { en: "Sign in", zh: "登录" },
    description: {
      en: "The sign-in page. Any password signs in to the demo account.",
      zh: "登录页，任意密码都能登录演示账户。",
    },
  },
}

/** The frames, as scripts/capture-gallery.mjs shoots them: CSS size and device pixel ratio. */
export const VIEWS = {
  desktop: { width: 1440, height: 900, scale: 1 },
  phone: { width: 390, height: 844, scale: 2 },
} as const
export type View = keyof typeof VIEWS

export type CaptureSet = "before" | "after"

const base = import.meta.env.BASE_URL.replace(/\/$/, "")

/** The framed app's address for a surface, in a mode and language. */
export function appSrc(surface: Surface, mode: "light" | "dark", lang: "en" | "zh") {
  const q = new URLSearchParams({ route: surface.route, mode, lang })
  if (surface.signedOut) q.set("auth", "out")
  if (surface.open) q.set("open", surface.open)
  if (surface.window) q.set("window", surface.window)
  if (surface.company) q.set("company", "1")
  return `${base}/app/?${q}`
}

export function stillSrc(set: CaptureSet, view: View, id: SurfaceId, mode: "light" | "dark", lang: "en" | "zh") {
  return `${base}/gallery/${set}/${view}/${mode}-${lang}/${id}.webp`
}

/**
 * What a card of the index shows of its surface: the phone's picture from this far down, in px of its
 * 844. A phone's window is as wide as a card, so its words can be read there.
 */
export const subjects: Record<SurfaceId, number> = {
  "agent-settings": 85,
  agents: 300,
  apps: 195,
  "benchmark-detail": 545,
  benchmark: 560,
  "chat-approval": 222,
  "chat-harness": 252,
  "chat-new": 200,
  "chat-org": 50,
  "chat-rsi": 45,
  "chat-running": 32,
  "chat-streaming": 215,
  "chat-thinking": 32,
  chat: 120,
  "company-calendar": 255,
  "company-channel": 140,
  "company-chart": 105,
  "company-finance": 240,
  "company-handbook": 30,
  "company-overview": 395,
  "company-tickets": 222,
  "desktop-window": 0,
  login: 270,
  machines: 205,
  models: 260,
  plugins: 405,
  schedules: 100,
  "settings-appearance": 425,
  "settings-storage": 115,
  settings: 140,
  tasks: 230,
  usage: 540,
}

/** Every surface in index order, for the pager. */
export const surfaceSequence: readonly Surface[] = SURFACE_GROUPS.flatMap((g) => g.surfaces)

import type { Lang } from "../site/prefs"

type State = "running" | "waiting" | "done"

const en = {
  sessions: {
    title: "Sessions",
    description: "What your agents are working on.",
    active: "Active",
    all: "All",
    items: [
      { title: "Migrate settings forms to Field", meta: "penguin-harness · Opus", time: "2m", state: "running" as State },
      { title: "Fix flaky e2e in session list", meta: "penguin-harness · Sonnet", time: "8m", state: "waiting" as State },
      { title: "Draft release notes for 0.3", meta: "docs · Haiku", time: "1h", state: "done" as State },
      { title: "Audit theme-pack importer", meta: "theme-pack · Opus", time: "3h", state: "done" as State },
    ],
  },
  approval: {
    title: "Run a shell command?",
    description: "The agent wants to run this in penguin-harness.",
    command: "pnpm --filter @prismshadow/penguin-kit test -- --update",
    reason: "Updates the snapshot files after the Button change. Writes to packages/kit/test only.",
    deny: "Deny",
    allow: "Allow once",
  },
  usage: {
    title: "Model usage",
    description: "This week, all sessions.",
    total: "1.84M",
    totalLabel: "tokens",
    bars: [
      { label: "Context window", value: 62 },
      { label: "Weekly budget", value: 38 },
    ],
  },
  composer: {
    title: "New session",
    description: "Describe the task. The agent asks before it writes outside the project.",
    placeholder: "Refactor the settings page to use the new Field component…",
    attach: "Attach a file",
    send: "Send",
    model: "Model",
    models: ["Claude Opus 5.5", "Claude Sonnet 5.5", "Claude Haiku 5.5"],
    hintSend: "send",
    hintNewline: "new line",
  },
  machines: {
    title: "Machines",
    description: "Where sessions run.",
    items: [
      { name: "This Mac", meta: "macOS 27 · 12 cores", status: "Online", online: true, local: true },
      { name: "build-box-02", meta: "Ubuntu 26.04 · SSH", status: "Online", online: true, local: false },
      { name: "gpu-runner", meta: "Last seen 2 days ago", status: "Offline", online: false, local: false },
    ],
  },
  permissions: {
    title: "Permissions",
    description: "What agents may do without asking.",
    items: [
      { label: "Read files in the project", description: "Always allowed.", on: true },
      { label: "Run tests and linters", description: "Commands listed in the project config.", on: true },
      { label: "Install dependencies", description: "Asks every time when off.", on: false },
    ],
  },
  controls: {
    run: "Run",
    stop: "Stop",
    plan: "Plan",
    search: "Search sessions",
    note: "Note for the agent",
    badge: "Opus",
    badgeAlt: "Waiting",
    review: "Review changes",
    sessionMenu: "Session",
  },
  activity: {
    title: "Sessions this week",
    description: "Runs started per day",
    days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    series: "Sessions",
    up: "18% more than last week",
  },
  changes: {
    title: "Changes",
    description: "Waiting for your review.",
    items: [
      { path: "packages/kit/src/components/field.tsx", added: 128, removed: 41 },
      { path: "packages/web/src/settings/page.tsx", added: 64, removed: 97 },
      { path: "packages/kit/test/field.test.tsx", added: 52, removed: 0 },
    ],
    review: "Review",
    commit: "Commit",
  },
  agent: {
    title: "New agent",
    description: "A preset for sessions you start often.",
    name: "Name",
    namePlaceholder: "Release notes writer",
    model: "Model",
    instructions: "Instructions",
    instructionsPlaceholder: "Read the merged pull requests since the last tag and draft the notes…",
    create: "Create agent",
    cancel: "Cancel",
  },
  budget: {
    title: "Spend by project",
    description: "This month, by agent.",
    agents: ["Coder", "Reviewer", "Planner"],
    projects: [
      { name: "penguin-harness", parts: [42, 18, 6] },
      { name: "northwind-api", parts: [12, 20, 2] },
      { name: "docs-site", parts: [3, 1, 0.4] },
    ],
  },
  workspace: {
    title: "Workspace",
    items: ["Sessions", "Workbenches", "Machines", "Models", "Settings"],
  },
}

export type CardContent = typeof en

const zh: CardContent = {
  sessions: {
    title: "会话",
    description: "Agent 们正在做的事。",
    active: "进行中",
    all: "全部",
    items: [
      { title: "把设置页表单迁移到 Field 组件", meta: "penguin-harness · Opus", time: "2 分钟", state: "running" },
      { title: "修复会话列表里不稳定的 e2e", meta: "penguin-harness · Sonnet", time: "8 分钟", state: "waiting" },
      { title: "起草 0.3 版本的发布说明", meta: "docs · Haiku", time: "1 小时", state: "done" },
      { title: "审查主题包导入逻辑", meta: "theme-pack · Opus", time: "3 小时", state: "done" },
    ],
  },
  approval: {
    title: "允许运行这条命令吗？",
    description: "Agent 想在 penguin-harness 里运行它。",
    command: "pnpm --filter @prismshadow/penguin-kit test -- --update",
    reason: "Button 改动后更新快照文件，只会写入 packages/kit/test。",
    deny: "拒绝",
    allow: "允许一次",
  },
  usage: {
    title: "模型用量",
    description: "本周，所有会话。",
    total: "184 万",
    totalLabel: "Token",
    bars: [
      { label: "上下文窗口", value: 62 },
      { label: "每周额度", value: 38 },
    ],
  },
  composer: {
    title: "新会话",
    description: "描述任务。Agent 要写项目以外的文件前会先问你。",
    placeholder: "把设置页重构成新的 Field 组件……",
    attach: "添加附件",
    send: "发送",
    model: "模型",
    models: ["Claude Opus 5.5", "Claude Sonnet 5.5", "Claude Haiku 5.5"],
    hintSend: "发送",
    hintNewline: "换行",
  },
  machines: {
    title: "机器",
    description: "会话在哪里运行。",
    items: [
      { name: "这台 Mac", meta: "macOS 27 · 12 核", status: "在线", online: true, local: true },
      { name: "build-box-02", meta: "Ubuntu 26.04 · SSH", status: "在线", online: true, local: false },
      { name: "gpu-runner", meta: "2 天前在线", status: "离线", online: false, local: false },
    ],
  },
  permissions: {
    title: "权限",
    description: "Agent 不用问就能做的事。",
    items: [
      { label: "读取项目里的文件", description: "始终允许。", on: true },
      { label: "运行测试和 lint", description: "限项目配置里列出的命令。", on: true },
      { label: "安装依赖", description: "关闭时每次都会询问。", on: false },
    ],
  },
  controls: {
    run: "运行",
    stop: "停止",
    plan: "计划",
    search: "搜索会话",
    note: "给 Agent 的备注",
    badge: "Opus",
    badgeAlt: "等待中",
    review: "审查改动",
    sessionMenu: "会话",
  },
  activity: {
    title: "本周会话",
    description: "每天开始的运行次数",
    days: ["周一", "周二", "周三", "周四", "周五", "周六", "周日"],
    series: "会话",
    up: "比上周多 18%",
  },
  changes: {
    title: "改动",
    description: "等你审查。",
    items: [
      { path: "packages/kit/src/components/field.tsx", added: 128, removed: 41 },
      { path: "packages/web/src/settings/page.tsx", added: 64, removed: 97 },
      { path: "packages/kit/test/field.test.tsx", added: 52, removed: 0 },
    ],
    review: "审查",
    commit: "提交",
  },
  agent: {
    title: "新建 Agent",
    description: "把常用的会话设置存成预设。",
    name: "名称",
    namePlaceholder: "发布说明撰写",
    model: "模型",
    instructions: "指令",
    instructionsPlaceholder: "读一遍上个标签以来合并的拉取请求，起草发布说明……",
    create: "创建 Agent",
    cancel: "取消",
  },
  budget: {
    title: "各项目花费",
    description: "本月，按 Agent 统计。",
    agents: ["编码", "审查", "规划"],
    projects: [
      { name: "penguin-harness", parts: [42, 18, 6] },
      { name: "northwind-api", parts: [12, 20, 2] },
      { name: "docs-site", parts: [3, 1, 0.4] },
    ],
  },
  workspace: {
    title: "工作区",
    items: ["会话", "工作台", "机器", "模型", "设置"],
  },
}

const LONG_ZH = "把整个设置中心从旧的表单系统迁移到新的组件库并且保持所有现有行为不变同时补上缺失的测试用例"
const LONG_EN = "Migrate-the-entire-settings-center-from-the-legacy-form-system-to-the-new-kit-without-behavior-changes"

/** Worst-case content: long unbreakable strings, huge numbers, an empty list. */
function worstCase(base: CardContent, lang: Lang): CardContent {
  const long = lang === "zh" ? LONG_ZH : LONG_EN
  return {
    ...base,
    sessions: {
      ...base.sessions,
      items: base.sessions.items.map((s, i) =>
        i === 0 ? { ...s, title: long, meta: `${long} · ${s.meta}` } : s
      ),
    },
    approval: {
      ...base.approval,
      command: `${base.approval.command} && find . -name "*.snap" -newer package.json -exec git add {} + && echo ${long}`,
      reason: `${base.approval.reason} ${long}`,
    },
    usage: { ...base.usage, total: "98,765,432,101", bars: base.usage.bars.map((b) => ({ ...b, value: 100 })) },
    machines: {
      ...base.machines,
      items: base.machines.items.map((m, i) => (i === 1 ? { ...m, name: long, meta: long } : m)),
    },
    permissions: {
      ...base.permissions,
      items: base.permissions.items.map((p, i) => (i === 0 ? { ...p, label: long, description: long } : p)),
    },
    changes: {
      ...base.changes,
      items: base.changes.items.map((c, i) => (i === 0 ? { ...c, path: `packages/${long}/index.tsx`, added: 98765 } : c)),
    },
    budget: {
      ...base.budget,
      projects: base.budget.projects.map((p, i) => (i === 0 ? { ...p, name: long } : p)),
    },
  }
}

export function content(lang: Lang, worst: boolean): CardContent {
  const base = lang === "zh" ? zh : en
  return worst ? worstCase(base, lang) : base
}

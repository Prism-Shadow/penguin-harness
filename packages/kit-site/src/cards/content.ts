import type { Lang } from "../site/prefs"
import {
  activeSessions,
  machines as m,
  models,
  sessionAge,
  sessionModels,
  sessions as allSessions,
  spendByProject,
  tokensLabel,
  waitingSessions,
  week,
  weekday,
  weeklyBudgetPercent,
} from "../blocks/demo-data"

// The machines, models, tokens and budget are the blocks' own (src/blocks/demo-data.ts), so the
// home cards and the blocks tell one story. So are the sessions: their titles, models and ages.
const modelNames = sessionModels.map((x) => x.name)

// The waiting approval is the one the dashboard counts and the bento shows: its session's command.
const waiting = waitingSessions[0]

// The last seven days, Wednesday to today (Tuesday), as the dashboard's 7 days count them.
function activity(lang: Lang) {
  const change = Math.round(Math.abs(((week.sessions - week.previous.sessions) / week.previous.sessions) * 100))
  const up = week.sessions > week.previous.sessions
  return {
    data: week.daily.map((d) => ({ day: weekday(d.day, lang), sessions: d.sessions })),
    up,
    change,
  }
}

type State = "running" | "waiting" | "done" | "failed"

function sessionItems(list: typeof allSessions[keyof typeof allSessions][], lang: Lang) {
  return list.map((s) => ({
    title: s.title[lang],
    meta: `${s.project} · ${models[s.model].short}`,
    time: sessionAge(s, lang),
    state: s.status as State,
  }))
}

// Active: every running or waiting session, the four the machines count. All: the latest four of any state.
const recent = [allSessions.migrate, allSessions.fixFlaky, allSessions.releaseNotes, allSessions.auditImporter]
function recentSessions(lang: Lang) {
  return { active: sessionItems(activeSessions, lang), all: sessionItems(recent, lang) }
}

const en = {
  sessions: {
    title: "Sessions",
    active: "Active",
    states: { running: "Running", waiting: "Waiting", done: "Done", failed: "Failed" },
    all: "All",
    items: recentSessions("en"),
  },
  approval: {
    title: "Run a shell command?",
    description: "The agent wants to run this in penguin-harness.",
    command: waiting.waitingFor!.command,
    // `code` marks a path or command, set in the code face (cards/index.tsx).
    reason: waiting.waitingFor!.reason.en,
    deny: "Deny",
    allow: "Allow once",
  },
  usage: {
    title: "Model usage",
    description: "Last 7 days, all sessions.",
    total: tokensLabel(week.tokens, "en"),
    totalLabel: "tokens",
    bars: [
      { label: "Cached input", value: 62 },
      { label: "Weekly budget", value: weeklyBudgetPercent },
    ],
  },
  composer: {
    title: "New session",
    description: "The agent asks before it writes outside the project.",
    placeholder: "Refactor the settings page to use the new Field component…",
    attach: "Attach a file",
    send: "Send",
    model: "Model",
    models: modelNames,
    hintSend: "send",
    hintNewline: "new line",
  },
  machines: {
    title: "Machines",
    offline: "{n} offline",
    allOnline: "All online",
    items: [
      { name: m.local.name.en, meta: m.local.meta.en, status: "Online", online: m.local.online, local: true },
      { name: m.buildBox.name, meta: m.buildBox.meta.en, status: "Online", online: m.buildBox.online, local: false },
      { name: m.gpuRunner.name, meta: `Last seen ${m.gpuRunner.lastSeen.en}`, status: "Offline", online: m.gpuRunner.online, local: false },
    ],
  },
  permissions: {
    title: "Allowed without asking",
    items: [
      { label: "Read files in the project", description: "", on: true },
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
    title: "Sessions in the last 7 days",
    ...activity("en"),
    series: "Sessions",
    trendText: (up: boolean, n: number) => `${n}% ${up ? "more" : "fewer"} than last week`,
  },
  changes: {
    title: "Changes to review",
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
    description: "This month",
    agents: ["Coder", "Reviewer", "Planner"],
    projects: spendByProject,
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
    active: "进行中",
    states: { running: "运行中", waiting: "等待中", done: "已完成", failed: "失败" },
    all: "全部",
    items: recentSessions("zh"),
  },
  approval: {
    title: "允许运行这条命令吗？",
    description: "Agent 想在 penguin-harness 里运行它。",
    command: waiting.waitingFor!.command,
    reason: waiting.waitingFor!.reason.zh,
    deny: "拒绝",
    allow: "仅本次允许",
  },
  usage: {
    title: "模型用量",
    description: "近 7 天，所有会话。",
    total: tokensLabel(week.tokens, "zh"),
    totalLabel: "Token",
    bars: [
      { label: "缓存命中的输入", value: 62 },
      { label: "每周额度", value: weeklyBudgetPercent },
    ],
  },
  composer: {
    title: "新会话",
    description: "Agent 写项目以外的文件前会先问你。",
    placeholder: "把设置页重构成新的 Field 组件…",
    attach: "添加附件",
    send: "发送",
    model: "模型",
    models: modelNames,
    hintSend: "发送",
    hintNewline: "换行",
  },
  machines: {
    title: "机器",
    offline: "{n} 台离线",
    allOnline: "全部在线",
    items: [
      { name: m.local.name.zh, meta: m.local.meta.zh, status: "在线", online: m.local.online, local: true },
      { name: m.buildBox.name, meta: m.buildBox.meta.zh, status: "在线", online: m.buildBox.online, local: false },
      { name: m.gpuRunner.name, meta: `${m.gpuRunner.lastSeen.zh}在线`, status: "离线", online: m.gpuRunner.online, local: false },
    ],
  },
  permissions: {
    title: "无需询问即可执行",
    items: [
      { label: "读取项目里的文件", description: "", on: true },
      { label: "运行测试和代码检查", description: "限项目配置里列出的命令。", on: true },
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
    title: "近 7 天的会话",
    ...activity("zh"),
    series: "会话",
    trendText: (up: boolean, n: number) => `比上周${up ? "多" : "少"} ${n}%`,
  },
  changes: {
    title: "待审查的改动",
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
    name: "名称",
    namePlaceholder: "发布说明撰写",
    model: "模型",
    instructions: "指令",
    instructionsPlaceholder: "读一遍上个标签以来合并的拉取请求，起草发布说明…",
    create: "创建 Agent",
    cancel: "取消",
  },
  budget: {
    title: "各 Project 花费",
    description: "本月",
    agents: ["编码", "审查", "规划"],
    projects: spendByProject,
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
      items: {
        active: base.sessions.items.active.map((s, i) =>
          i === 0 ? { ...s, title: long, meta: `${long} · ${s.meta}` } : s
        ),
        all: base.sessions.items.all.map((s, i) =>
          i === 0 ? { ...s, title: long, meta: `${long} · ${s.meta}` } : s
        ),
      },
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

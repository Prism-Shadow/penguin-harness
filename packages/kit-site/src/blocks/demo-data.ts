/**
 * The facts the blocks and the home cards share, so every screen tells the same story: one person,
 * the same three machines in the same states, the same model names, and totals that add up. A block
 * reads its numbers from here instead of writing its own; its copy (labels, sentences) stays in the
 * block. Not a block itself: src/site/blocks.ts globs only `*.tsx`.
 */

export type Lang = "en" | "zh"

/**
 * Versions: the app runs 0.2.19 and is downloading 0.2.20 (the status page); 0.3 is the next
 * release, whose notes and checklist are sessions below. The tools are the ones the repo pins.
 */
export const versions = { app: "0.2.19", update: "0.2.20", nextRelease: "0.3", pnpm: "10.18.0", vite: "7.3.7" }

/** The person signed in. */
export const person = { name: "Mia Lin", initials: "ML", email: "mia@example.com" }

/**
 * The models, by provider name. `brandMark` (site/brand-mark.tsx) maps a provider to its mark.
 * `rate` is dollars per million tokens, input and output blended: at these rates the month's tokens
 * by model cost the month's spend by project, $104.40.
 */
export const models = {
  opus: { id: "opus", name: "Claude Opus 5.5", short: "Opus", provider: "Anthropic", rate: 9 },
  sonnet: { id: "sonnet", name: "Claude Sonnet 5.5", short: "Sonnet", provider: "Anthropic", rate: 3.8 },
  haiku: { id: "haiku", name: "Claude Haiku 5.5", short: "Haiku", provider: "Anthropic", rate: 1 },
  gpt: { id: "gpt", name: "GPT-5", short: "GPT-5", provider: "OpenAI", rate: 3.21 },
  gptMini: { id: "gpt-mini", name: "GPT-5 mini", short: "GPT-5 mini", provider: "OpenAI" },
  gemini: { id: "gemini", name: "Gemini 2.5 Pro", short: "Gemini", provider: "Google" },
} as const

/** The models a session can pick, the default first. */
export const sessionModels = [models.opus, models.sonnet, models.haiku]

type ModelKey = keyof typeof models

/** Rounds dollars to the cent, half up (4.815 is 4.82, which floating point alone would miss). */
const cents = (n: number) => Math.round(n * 100 + 1e-6) / 100
type MachineKey = "local" | "buildBox" | "gpuRunner"

/** The three projects. Spend, sessions and the dashboard's scope all count these. */
export const projects = ["penguin-harness", "theme-pack", "docs"] as const
type Project = (typeof projects)[number]

export type SessionStatus = "running" | "waiting" | "done" | "failed"

/**
 * Every session a block or a home card shows, so the same session has the same title, model,
 * machine, state and age on every screen. It is Tuesday, June 30, 11:16. `ago` is minutes since the
 * session last did something (started, for a running one; asked, for a waiting one; finished,
 * for the rest); a session from an earlier day gives its day instead. `tokensK` is thousands of
 * tokens, for the sessions the dashboard lists; their cost follows from the model's rate.
 */
export type Session = {
  title: Record<Lang, string>
  project: Project
  model: ModelKey
  machine: MachineKey
  status: SessionStatus
  when: { ago: number } | { yesterday: string } | { day: Record<Lang, string>; daysAgo: number }
  tokensK?: number
  /** The files it changed, with lines added and removed: every count of its changes adds these up. */
  files?: { path: string; added: number; removed: number }[]
  /** What it did, in a sentence or two, where a screen shows more than the title. */
  summary?: Record<Lang, string>
  /** For a waiting session, the command it asks to run and why, the same on every screen. */
  waitingFor?: { command: string; reason: Record<Lang, string> }
  unread?: boolean
  scheduled?: boolean
  channel?: boolean
}

const sessionData = {
  migrate: {
    title: { en: "Migrate settings forms to Field", zh: "把设置表单迁移到 Field" },
    project: "penguin-harness", model: "opus", machine: "buildBox", status: "running", when: { ago: 14 }, tokensK: 412,
    files: [
      { path: "packages/kit/src/components/field.tsx", added: 128, removed: 41 },
      { path: "packages/web/src/settings/page.tsx", added: 64, removed: 97 },
      { path: "packages/kit/test/field.test.tsx", added: 52, removed: 0 },
    ],
  },
  fixFlaky: {
    title: { en: "Fix flaky e2e in session list", zh: "修复会话列表里不稳定的 e2e" },
    project: "penguin-harness", model: "sonnet", machine: "local", status: "waiting", when: { ago: 8 }, tokensK: 188,
    files: [
      { path: "packages/web/src/session-list.tsx", added: 24, removed: 9 },
      { path: "packages/web/test/session-list.spec.ts", added: 12, removed: 3 },
      { path: "packages/kit/src/components/sidebar.tsx", added: 2, removed: 1 },
    ],
    waitingFor: {
      command: "git push origin fix/session-list",
      reason: {
        en: "Pushes the fixed test to `fix/session-list` on origin. Nothing is merged.",
        zh: "把修好的测试推到 origin 的 `fix/session-list`，不会合并任何改动。",
      },
    },
  },
  uploadTest: {
    title: { en: "Fix the flaky upload test", zh: "修复不稳定的上传测试" },
    project: "penguin-harness", model: "opus", machine: "local", status: "running", when: { ago: 0 },
  },
  bumpVite: {
    title: { en: "Bump Vite and fix the build", zh: "升级 Vite 并修好构建" },
    project: "penguin-harness", model: "sonnet", machine: "buildBox", status: "running", when: { ago: 3 },
    summary: {
      en: "The upgrade made the HMR test flaky; it now waits for the reload before it checks the page.",
      zh: "升级后 HMR 测试变得不稳定，现在它会等页面重新加载完再检查。",
    },
  },
  releaseNotes: {
    title: { en: "Draft release notes for 0.3", zh: "起草 0.3 的发布说明" },
    project: "docs", model: "haiku", machine: "local", status: "done", when: { ago: 60 }, tokensK: 54,
  },
  auditImporter: {
    title: { en: "Audit theme-pack importer", zh: "审查主题包导入器" },
    project: "theme-pack", model: "opus", machine: "local", status: "done", when: { ago: 180 }, tokensK: 306,
  },
  windowsInstaller: {
    title: {
      en: "Investigate why the Windows installer leaves an empty program folder behind after an upgrade from 0.2.18",
      zh: "排查 Windows 安装程序从 0.2.18 升级后为什么会留下一个空的程序文件夹，以及卸载时是否也会出现同样的问题",
    },
    project: "penguin-harness", model: "opus", machine: "local", status: "done", when: { ago: 45 }, unread: true, channel: true,
    files: [{ path: "packages/desktop/build/windows-program-directory.nsh", added: 18, removed: 6 }],
    summary: {
      en: "The upgrade removes the old files but not the folder, because the uninstaller of 0.2.18 still holds a handle on it. The new installer waits for that process to exit, then deletes the folder, and logs the path it removed so support can check it.",
      zh: "升级会删掉旧文件，却留下文件夹，因为 0.2.18 的卸载程序还占着它。新的安装程序会等这个进程退出后再删除文件夹，并把删除的路径写进日志，方便支持人员核对。",
    },
  },
  releaseChecklist: {
    title: { en: "Release checklist for 0.3", zh: "0.3 版本发布清单" },
    project: "penguin-harness", model: "haiku", machine: "local", status: "done", when: { ago: 124 }, scheduled: true,
  },
  blogCaching: {
    title: { en: "Draft the blog post on prompt caching", zh: "起草关于提示词缓存的博客文章" },
    project: "docs", model: "sonnet", machine: "local", status: "done", when: { ago: 181 },
  },
  dependencyAudit: {
    title: { en: "Nightly dependency audit", zh: "每晚依赖审计" },
    project: "penguin-harness", model: "haiku", machine: "buildBox", status: "done", when: { ago: 556 }, scheduled: true,
  },
  bumpBaseUi: {
    title: { en: "Bump Base UI to 1.6", zh: "把 Base UI 升到 1.6" },
    project: "penguin-harness", model: "sonnet", machine: "buildBox", status: "failed", when: { yesterday: "18:40" }, tokensK: 97,
  },
  telegramProxies: {
    title: { en: "Answer the Telegram question about proxies", zh: "回复 Telegram 上关于代理服务器的问题" },
    project: "docs", model: "haiku", machine: "local", status: "done", when: { yesterday: "16:05" }, channel: true,
  },
  translateDocs: {
    title: { en: "Translate the docs landing page", zh: "翻译文档首页" },
    project: "docs", model: "sonnet", machine: "local", status: "done", when: { day: { en: "Sun", zh: "周日" }, daysAgo: 2 },
  },
  profileTrace: {
    title: { en: "Profile the trace view", zh: "分析 Trace 视图的性能" },
    project: "penguin-harness", model: "opus", machine: "local", status: "done", when: { day: { en: "Jun 12", zh: "6 月 12 日" }, daysAgo: 18 },
  },
  dockBlank: {
    title: { en: "Why is the dock blank on Linux?", zh: "为什么 Linux 上的 Dock 是空的？" },
    project: "penguin-harness", model: "opus", machine: "local", status: "done", when: { day: { en: "Jun 2", zh: "6 月 2 日" }, daysAgo: 28 },
  },
} satisfies Record<string, Session>
export type SessionId = keyof typeof sessionData

/**
 * The run the Agent pattern pictures follow (Tool calls, Plan, Streaming, Interrupting, Review and
 * undo, Cost, Background tasks, Provenance): the agent fixes the token refresh in penguin-harness.
 * It is the conversation those pictures zoom into, not a row of the session lists, so it is not in
 * `sessions` and no count includes it. `reads` are the files it reads; `files` the three it changes,
 * the same three with the same counts on every picture.
 */
export const tokenRefresh = {
  title: { en: "Fix token refresh", zh: "修复令牌刷新" },
  project: "penguin-harness" as Project,
  model: "opus" as ModelKey,
  /** The test that fails until the fix, and the tests under src/auth, all passing once it is fixed. */
  failure: "FAIL src/auth/refresh.test.ts\n  ✕ refreshes 30 s before expiry\n    Expected 1 call, received 0",
  tests: 24,
  /** How long the run took, in minutes, and how many steps its trace holds. */
  minutes: 14,
  steps: 86,
  /** The branch it works on, and the pull request it opens. */
  branch: "fix/refresh",
  pr: 482,
  /** What it cost, against the session's limit, in dollars: the Cost and Subagents pictures split
   *  the same $1.64 by kind (0.71 + 0.38 + 0.24 + 0.31) and by agent (0.20 + 0.31 + 0.98 + 0.15). */
  cost: { spent: 1.64, limit: 2 },
  reads: ["src/auth/refresh.ts", "src/auth/session.ts", "src/auth/token.ts", "src/auth/refresh.test.ts", "src/api/client.ts", "src/api/retry.ts"],
  files: [
    { path: "src/auth/refresh.ts", added: 2, removed: 1 },
    { path: "src/api/client.ts", added: 9, removed: 2 },
    { path: "src/auth/refresh.test.ts", added: 42, removed: 0 },
  ],
}
export const sessions: Record<SessionId, Session> = sessionData

const NOW = 11 * 60 + 16

/** Minutes since a session last did something, for sorting: yesterday at 18:40 is 16h36m ago. */
export function minutesAgo(s: Session) {
  const w = s.when
  if ("ago" in w) return w.ago
  if ("yesterday" in w) {
    const [h, m] = w.yesterday.split(":").map(Number)
    return NOW + 24 * 60 - (h * 60 + m)
  }
  return w.daysAgo * 24 * 60
}

/** A list of sessions, newest first. Every list a block or card shows is sorted this way. */
export const newestFirst = <T extends Session>(list: T[]) => [...list].sort((a, b) => minutesAgo(a) - minutesAgo(b))

/** Every session, newest first. */
export const sessionList: Session[] = newestFirst(Object.values(sessions))

/** Running or waiting for the person: what a machine is busy with. */
export const isActive = (s: Session) => s.status === "running" || s.status === "waiting"
export const activeSessions = sessionList.filter(isActive)
/** The files a session changed, summed: 3 files, +38 −13. */
export function sessionChanges(s: Session) {
  const files = s.files ?? []
  return {
    files: files.length,
    added: files.reduce((a, f) => a + f.added, 0),
    removed: files.reduce((a, f) => a + f.removed, 0),
  }
}
/** The sessions waiting for an approval. */
export const waitingSessions = sessionList.filter((s) => s.status === "waiting")
/** The sessions running now, not waiting: 3. */
export const runningSessions = sessionList.filter((s) => s.status === "running")
const activeOn = (machine: MachineKey) => activeSessions.filter((s) => s.machine === machine).length

/** Which day a session belongs to, for lists grouped by day. */
export function sessionDay(s: Session): "today" | "yesterday" | "earlier" {
  return "ago" in s.when ? "today" : "yesterday" in s.when ? "yesterday" : "earlier"
}

/**
 * How long ago, short: now, 14m, 3h, Yesterday, Sun / 刚刚, 14 分钟, 3 小时, 昨天, 周日. `long` spells
 * the English units out for a sentence: 14 min, 3 hr.
 */
export function sessionAge(s: Session, lang: Lang, long = false) {
  const w = s.when
  if ("yesterday" in w) return lang === "zh" ? "昨天" : "Yesterday"
  if ("day" in w) return w.day[lang]
  if (w.ago === 0) return lang === "zh" ? "刚刚" : "now"
  if (w.ago < 60) return lang === "zh" ? `${w.ago} 分钟` : long ? `${w.ago} min` : `${w.ago}m`
  const h = Math.round(w.ago / 60)
  return lang === "zh" ? `${h} 小时` : long ? `${h} hr` : `${h}h`
}

/** The clock time of its last activity (11:02), or its day when that was before yesterday. */
export function sessionClock(s: Session, lang: Lang) {
  const w = s.when
  if ("yesterday" in w) return w.yesterday
  if ("day" in w) return w.day[lang]
  const t = NOW - w.ago
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`
}

/** A session's cost: its tokens at its model's rate, in dollars, to the cent. */
export function sessionCost(s: Session) {
  const m = models[s.model]
  return "rate" in m ? cents(((s.tokensK ?? 0) * m.rate) / 1000) : 0
}

/**
 * The machines and their state. Online is the success dot and offline the stopped dot everywhere
 * (`machineStatus`); gpu-runner is offline, so nothing runs on it. `sessions` counts the active
 * sessions on each, from the list above.
 */
export const machines = {
  local: { name: { en: "This Mac", zh: "这台 Mac" }, address: "127.0.0.1", online: true, sessions: activeOn("local"), meta: { en: "macOS 27 · 12 cores", zh: "macOS 27 · 12 核" } },
  buildBox: { name: "build-box-02", address: "10.0.4.18", online: true, sessions: activeOn("buildBox"), meta: { en: "Ubuntu 26.04 · SSH", zh: "Ubuntu 26.04 · SSH" } },
  gpuRunner: { name: "gpu-runner", address: "10.0.4.31", online: false, sessions: activeOn("gpuRunner"), lastSeen: { en: "2 days ago", zh: "2 天前" } },
}

export function machineName(m: { name: string | Record<Lang, string> }, lang: Lang) {
  return typeof m.name === "string" ? m.name : m.name[lang]
}

/**
 * Joins Chinese text around a name, with one space wherever Han meets Latin or a digit:
 * zhSpaced("在", "这台 Mac", "上") is 「在这台 Mac 上」, and build-box-02 gives 「在 build-box-02 上」.
 * AutoCorrect checks the literal strings in the source, so it cannot see a gap made by `${}`.
 */
export function zhSpaced(...parts: string[]) {
  return parts.reduce((a, b) => {
    const gap = (/\p{Script=Han}$/u.test(a) && /^[A-Za-z0-9]/.test(b)) || (/[A-Za-z0-9]$/.test(a) && /^\p{Script=Han}/u.test(b))
    return a + (gap ? " " : "") + b
  })
}

/** The status-dot value for a machine: green when online, grey when not. */
export function machineStatus(online: boolean) {
  return online ? ("success" as const) : ("stopped" as const)
}

/**
 * Tokens over the last 30 days by model, in millions: 18.4M in all. `cost` is those tokens at the
 * model's rate: $73.80 + $23.18 + $2.60 + $4.82 = $104.40, the month's cost.
 */
export const tokensByModel = [models.opus, models.sonnet, models.haiku, models.gpt].map((m, i) => {
  const tokens = [8.2, 6.1, 2.6, 1.5][i]
  return { model: m.short, tokens, cost: cents(tokens * m.rate) }
})
export const tokensTotalM = Math.round(tokensByModel.reduce((a, b) => a + b.tokens, 0) * 10) / 10

/**
 * Thirty days of tokens, in thousands, and of sessions: a steady climb in tokens and a slow fall in
 * sessions (fewer, longer runs), with a weekday rhythm (weekends run lighter), computed rather than
 * random. The tokens are scaled so the thirty days add up to `tokensTotalM`, the sessions to about
 * 1,284. Day 1 is Monday, June 1; day 30 is today, Tuesday, June 30.
 */
const shape = Array.from({ length: 30 }, (_, i) => {
  const weekday = Math.cos(((i - 2) / 7) * 2 * Math.PI)
  const input = 480 + i * 16 + weekday * 70
  return { input, output: input * 0.38 + weekday * 12, sessions: 46 - i * 0.25 + weekday * 13 }
})
const shapeTotal = shape.reduce((a, d) => a + d.input + d.output, 0)
const scale = (tokensTotalM * 1000) / shapeTotal
const sessionScale = 1284 / shape.reduce((a, d) => a + d.sessions, 0)
export const dailyTokensK = shape.map((d, i) => ({
  day: i + 1,
  input: Math.round(d.input * scale),
  output: Math.round(d.output * scale),
  sessions: Math.round(d.sessions * sessionScale),
}))
type Day = (typeof dailyTokensK)[number]

const weekdays = { en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], zh: ["周一", "周二", "周三", "周四", "周五", "周六", "周日"] }
/** A day of the series as a weekday: day 24 is Wed / 周三, day 30 (today) is Tue / 周二. */
export const weekday = (day: number, lang: Lang) => weekdays[lang][(day - 1) % 7]

/** Spend this month by project, in dollars, split by agent (Coder, Reviewer, Planner). */
export const spendByProject: { name: string; parts: number[] }[] = [
  { name: projects[0], parts: [42, 18, 6] },
  { name: projects[1], parts: [12, 20, 2] },
  { name: projects[2], parts: [3, 1, 0.4] },
]
/** The month's cost: the same spend, summed ($104.40). */
export const monthCost = cents(spendByProject.reduce((a, p) => a + p.parts.reduce((x, y) => x + y, 0), 0))

/** The thirty days before the series, which it does not reach: the month's trends compare with these. */
const previousMonth = { tokens: 16_400_000, cost: 96.6, sessions: 1340 }

const sumK = (days: Day[]) => days.reduce((a, d) => a + d.input + d.output, 0)
const sumSessions = (days: Day[]) => days.reduce((a, d) => a + d.sessions, 0)
const costOf = (days: Day[]) => cents((monthCost * sumK(days)) / sumK(dailyTokensK))

/**
 * One period of the dashboard: the last 7 or 30 days of the series, with its tokens, cost and
 * sessions. A period's cost is the month's cost by its share of the month's tokens. `previous` is the
 * period before it, for the trends: the week before, from the series, or the month before.
 */
export function usagePeriod(days: 7 | 30) {
  const slice = dailyTokensK.slice(-days)
  const before = dailyTokensK.slice(-14, -7)
  return {
    days,
    daily: slice,
    tokens: sumK(slice) * 1000,
    cost: costOf(slice),
    byModel: tokensByModel.map((m) => ({ model: m.model, tokens: Math.round(((m.tokens * sumK(slice)) / sumK(dailyTokensK)) * 100) / 100 })),
    sessions: sumSessions(slice),
    previous: days === 7 ? { tokens: sumK(before) * 1000, cost: costOf(before), sessions: sumSessions(before) } : previousMonth,
  }
}
export type UsagePeriod = ReturnType<typeof usagePeriod>

/** The last seven days, ending today: the dashboard's 7 days and every "last 7 days" card. */
export const week = usagePeriod(7)
/** The last seven days of tokens: what the home Model usage card counts. */
export const weekTokens = week.tokens

/** Today's cost: the month's cost by today's share of its tokens ($4.85). */
export const todayCost = costOf(dailyTokensK.slice(-1))

/** The last thirty days: the month the dashboard's 30 days and the month's trends count. */
export const month = usagePeriod(30)

/** How long the median session ran this month, in minutes: the dashboard's "Median run". */
export const medianRunMin = 6.4

/** The weekly budget: the last seven days' cost against $50 ($30.62, 61%). */
export const weeklyBudget = { spent: week.cost, limit: 50 }
export const weeklyBudgetPercent = Math.round((weeklyBudget.spent / weeklyBudget.limit) * 100)

/** A change against the period before, as a signed percent with a true minus: +14.3%, −4.1%. */
export function percentChange(now: number, before: number, digits = 1) {
  const p = ((now - before) / before) * 100
  return `${p < 0 ? "\u2212" : "+"}${Math.abs(p).toFixed(digits)}%`
}

/** "$104.40" */
export const usd = (n: number) => `$${n.toFixed(2)}`

/** A token count in the page language: 4.39M / 439 万. */
export function tokensLabel(n: number, lang: Lang) {
  return lang === "zh" ? `${Math.round(n / 10_000)} 万` : `${(n / 1_000_000).toFixed(2).replace(/0$/, "")}M`
}

// Facts added by the round 7 demo-data audit of the components plan–video pages, one block per auditor.
// audit-A facts
/** The per-session budget a run pauses at, and where it warns: the costliest session, Migrate settings forms to Field, is at $3.71 and 412K tokens, under both. */
export const sessionBudget = { cost: 5, tokens: 500_000, warnPercent: 80 }
/** How far the 0.2.20 download has got: the status page's "Downloading 0.2.20, 64%". */
export const updateDownloadPercent = 64
/** The context the composer demos show: Claude Opus 5.5's 200K window, 42.6K of it used by messages, tools and the system prompt. */
export const composerContext = { max: 200_000, messages: 31_200, tools: 9_800, system: 1_600 }
// audit-B facts
/** Where the penguin-harness project lives on This Mac: the workspace its sessions run in. */
export const workspacePath = "~/Developer/penguin-harness"
/** The latest reply in the Field migration (Claude Opus 5.5): its input and output tokens and its speed in tokens a second. */
export const lastReply = { session: "migrate" as SessionId, input: 12_400, output: 1_208, tokensPerSecond: 84 }
/** That reply's cost: its tokens at its model's rate ($0.12). */
export const lastReplyCost = cents(((lastReply.input + lastReply.output) * models.opus.rate) / 1_000_000)
/** How long the flaky-e2e session thought before it settled on fixing the test, in seconds: Thought for 12s. */
export const fixFlakyThoughtSeconds = 12
// audit-C facts
/** Today's date, for a `dateTime` attribute: Tuesday, June 30, 2026. */
export const todayISO = "2026-06-30"
/** The three agents the month's spend splits by, in `spendByProject`'s order. */
export const agentNames = ["Coder", "Reviewer", "Planner"] as const
/** The month's spend by agent, summed over the projects: $57.00, $39.00, $8.40 ($104.40 in all). */
export const agentMonthSpend = agentNames.map((name, i) => ({ name, spent: cents(spendByProject.reduce((a, p) => a + (p.parts[i] ?? 0), 0)) }))
/** The Field migration (started 11:02 on build-box-02): when it asked to run `pnpm test`, which Mia approved, and when it had changed its 3 files. */
export const migrateEvents = { askedToTest: "11:05", changedFiles: "11:09" }
/** The Vite bump's tool calls in its first 90 seconds, in seconds from its start; its subagent was still running at 90 s. */
export const bumpViteTools = [
  { name: "plan", spans: [{ from: 0, to: 6, variant: "secondary" as const }] },
  { name: "read_file", spans: [{ from: 6, to: 9 }, { from: 31, to: 33 }] },
  { name: "bash", spans: [{ from: 10, to: 28 }, { from: 52, to: 61, variant: "destructive" as const }] },
  { name: "edit_file", spans: [{ from: 34, to: 50 }] },
  { name: "subagent", spans: [{ from: 62, to: 90, variant: "live" as const }] },
]
/** What PenguinHarness keeps on This Mac, in GB, against the 64 GB it may use: 33.5 GB in all. */
export const storageGB = { limit: 64, sessions: 18.4, models: 9.1, worktrees: 4.7, logs: 1.2, cache: 0.08 }
/** The Windows-installer session's id, for a demo that shows one. */
export const windowsInstallerSessionId = "sess_01HZX8M4Q2K9WZ7RTV3B6N"
/**
 * The flaky-e2e session's agents: its lead and the subagents it started, each with a short tag and
 * what it cost. They add up to the session's cost, $0.71. The Coder waits for the push approval; the
 * Reviewer it started is reading the spec; the Planner took 48 s.
 */
export const fixFlakyAgents = {
  lead: { name: "Lead", cost: 0.18 },
  planner: { name: "Planner", tag: "a3f9", status: "done", cost: 0.06, seconds: 48 },
  coder: { name: "Coder", tag: "7c21", status: "waiting", cost: 0.31 },
  reviewer: { name: "Reviewer", tag: "e04b", status: "running", cost: 0.12 },
  failedCoder: { name: "Coder", tag: "19d2", status: "error", cost: 0.04 },
} as const
/** How long the tool calls the tool demos show took: the Field migration's `git status` and its `pnpm test` so far, an e2e run so far, and the command timeout in seconds. */
export const toolTimes = { gitStatus: "0.4s", pnpmTest: "12s", e2e: "4m 12s", timeoutSeconds: 120 }
// audit-D facts
/** The Node.js the repo runs on, as `node --version` prints it without the v: the trace demos run it. */
export const nodeVersion = "24.18.0"
/** The commit the flaky-e2e session made before it asked to push: its spec and sidebar changes. */
export const fixFlakyCommit = { hash: "4f9c2e1" }

/**
 * The facts the blocks and the home cards share, so every screen tells the same story: one person,
 * the same three machines in the same states, the same model names, and totals that add up. A block
 * reads its numbers from here instead of writing its own; its copy (labels, sentences) stays in the
 * block. Not a block itself: src/site/blocks.ts globs only `*.tsx`.
 */

export type Lang = "en" | "zh"

/** The person signed in. */
export const person = { name: "Mia Lin", email: "mia@example.com", username: "mia_lin", avatar: "avatars/02.png" }

/**
 * Her teammates. None of them is in a Project yet (the invite rows say "3 teammates"); Leo and Ada
 * have pictures and Mira shows the kit's person glyph. `handle` is how a chat mentions them.
 */
export type Teammate = { name: string; email: string; handle: string; avatar?: string; lastActive?: Record<Lang, string> }
export const teammates = {
  mira: { name: "Mira Chen", email: "mira@example.com", handle: "mira" },
  leo: { name: "Leo Park", email: "leo@example.com", handle: "leo", avatar: "avatars/03.png" },
  ada: {
    name: "Ada Wu", email: "ada@example.com", handle: "ada", avatar: "avatars/10.png",
    lastActive: { en: "5 months ago", zh: "5 个月前" },
  },
} satisfies Record<string, Teammate>
export const teammateList: Teammate[] = Object.values(teammates)

/** The three agents, each with its default model. Spend by project splits by these. */
export const agents = {
  coder: { name: "Coder", model: "opus" },
  reviewer: { name: "Reviewer", model: "sonnet" },
  planner: { name: "Planner", model: "haiku" },
} as const
export const agentList = Object.values(agents)

/**
 * The plugins on the Plugins page. Three installed ones have an update waiting (`pluginUpdates`);
 * Charts is up to date and every agent uses it.
 */
export const plugins = {
  charts: { name: "Charts", version: "2.4.1", installed: true, update: false },
  github: { name: "GitHub", version: "1.6.0", installed: true, update: true },
  webSearch: { name: "Web search", version: "3.0.2", installed: true, update: true },
  shell: { name: "Shell", version: "1.8.0", installed: true, update: true },
  notes: { name: "Notes", version: "0.9.4", installed: false, update: false },
  docs: { name: "Docs", version: "2.1.0", installed: false, update: false },
}
export const pluginUpdates = Object.values(plugins).filter((p) => p.update).length

/**
 * The machine the setup forms add next, on the same network as build-box-02. It isn't connected,
 * so no list of machines shows it.
 */
export const newMachine = { name: "build-box-03", address: "10.0.4.12", user: "mia", port: 22 }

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
/** Where a project lives on this machine: ~/Developer/penguin-harness. */
export const projectPath = (p: Project) => `~/Developer/${p}`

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
  /** What fills its context window now, in tokens; cached input is counted apart. */
  context?: { input: number; output: number; reasoning: number; cached: number }
  /** The context a compaction took it from and to, in tokens. */
  compaction?: { before: number; after: number }
  /** What it did, in a sentence or two, where a screen shows more than the title. */
  summary?: Record<Lang, string>
  /** For a waiting session, the command it asks to run and why, the same on every screen. */
  waitingFor?: { command: string; reason: Record<Lang, string> }
  /** How many messages and checkpoints it holds: what deleting it loses. */
  history?: { messages: number; checkpoints: number }
  unread?: boolean
  scheduled?: boolean
  channel?: boolean
  /** The session's id, as a share link or a table's ID column shows it. */
  id: string
}

const sessionData = {
  migrate: {
    id: "ses_7q4n2",
    title: { en: "Migrate settings forms to Field", zh: "把设置表单迁移到 Field" },
    project: "penguin-harness", model: "opus", machine: "buildBox", status: "running", when: { ago: 14 }, tokensK: 412,
    files: [
      { path: "packages/kit/src/components/field.tsx", added: 128, removed: 41 },
      { path: "packages/web/src/settings/page.tsx", added: 64, removed: 97 },
      { path: "packages/kit/test/field.test.tsx", added: 52, removed: 0 },
    ],
    compaction: { before: 182_400, after: 23_900 },
  },
  fixFlaky: {
    id: "ses_3m9x7",
    title: { en: "Fix flaky e2e in session list", zh: "修复会话列表里不稳定的 e2e" },
    project: "penguin-harness", model: "sonnet", machine: "local", status: "waiting", when: { ago: 8 }, tokensK: 188,
    context: { input: 61_200, output: 14_900, reasoning: 6_400, cached: 1_800 },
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
    id: "ses_8f2k1",
    title: { en: "Fix the flaky upload test", zh: "修复不稳定的上传测试" },
    project: "penguin-harness", model: "opus", machine: "local", status: "running", when: { ago: 0 },
    files: [
      { path: "e2e/upload.spec.ts", added: 6, removed: 2 },
      { path: "e2e/fixtures/files.ts", added: 14, removed: 0 },
      { path: "playwright.config.ts", added: 1, removed: 1 },
    ],
  },
  bumpVite: {
    id: "ses_9t2r5",
    title: { en: "Bump Vite and fix the build", zh: "升级 Vite 并修好构建" },
    project: "penguin-harness", model: "sonnet", machine: "buildBox", status: "running", when: { ago: 3 },
    files: [{ path: "package.json", added: 2, removed: 2 }],
    summary: {
      en: "The upgrade made the HMR test flaky; it now waits for the reload before it checks the page.",
      zh: "升级后 HMR 测试变得不稳定，现在它会等页面重新加载完再检查。",
    },
  },
  releaseNotes: {
    id: "ses_5h0p3",
    title: { en: "Draft release notes for 0.3", zh: "起草 0.3 的发布说明" },
    project: "docs", model: "haiku", machine: "local", status: "done", when: { ago: 60 }, tokensK: 54,
    history: { messages: 48, checkpoints: 3 },
  },
  auditImporter: {
    id: "ses_4b8w6",
    title: { en: "Audit theme-pack importer", zh: "审查主题包导入器" },
    project: "theme-pack", model: "opus", machine: "local", status: "done", when: { ago: 180 }, tokensK: 306,
  },
  windowsInstaller: {
    id: "ses_2d7j4",
    title: {
      en: "Investigate why the Windows installer leaves an empty program folder behind after an upgrade from 0.2.18",
      zh: "排查 Windows 安装程序从 0.2.18 升级后为什么会留下一个空的程序文件夹，以及卸载时是否也会出现同样的问题",
    },
    project: "penguin-harness", model: "opus", machine: "local", status: "done", when: { ago: 45 }, unread: true, channel: true,
    // Three long paths in one folder: a list that cuts them at the end can't tell them apart.
    files: [
      { path: "packages/desktop/build/windows/program-directory.nsh", added: 18, removed: 6 },
      { path: "packages/desktop/build/windows/program-inventory.cjs", added: 24, removed: 3 },
      { path: "packages/desktop/build/windows/remove-program.ps1", added: 11, removed: 2 },
    ],
    summary: {
      en: "The upgrade removes the old files but not the folder, because the uninstaller of 0.2.18 still holds a handle on it. The new installer waits for that process to exit, then deletes the folder, and logs the path it removed so support can check it.",
      zh: "升级会删掉旧文件，却留下文件夹，因为 0.2.18 的卸载程序还占着它。新的安装程序会等这个进程退出后再删除文件夹，并把删除的路径写进日志，方便支持人员核对。",
    },
  },
  releaseChecklist: {
    id: "ses_6k1m8",
    title: { en: "Release checklist for 0.3", zh: "0.3 版本发布清单" },
    project: "penguin-harness", model: "haiku", machine: "local", status: "done", when: { ago: 124 }, scheduled: true,
  },
  blogCaching: {
    id: "ses_0w5e3",
    title: { en: "Draft the blog post on prompt caching", zh: "起草关于提示词缓存的博客文章" },
    project: "docs", model: "sonnet", machine: "local", status: "done", when: { ago: 181 },
  },
  dependencyAudit: {
    id: "ses_3r8u1",
    title: { en: "Nightly dependency audit", zh: "每晚依赖审计" },
    project: "penguin-harness", model: "haiku", machine: "buildBox", status: "done", when: { ago: 556 }, scheduled: true,
  },
  bumpBaseUi: {
    id: "ses_1c6v8",
    title: { en: "Bump Base UI to 1.6", zh: "把 Base UI 升到 1.6" },
    project: "penguin-harness", model: "sonnet", machine: "buildBox", status: "failed", when: { yesterday: "18:40" }, tokensK: 97,
  },
  telegramProxies: {
    id: "ses_7y2a9",
    title: { en: "Answer the Telegram question about proxies", zh: "回复 Telegram 上关于代理服务器的问题" },
    project: "docs", model: "haiku", machine: "local", status: "done", when: { yesterday: "16:05" }, channel: true,
  },
  translateDocs: {
    id: "ses_5n4b6",
    title: { en: "Translate the docs landing page", zh: "翻译文档首页" },
    project: "docs", model: "sonnet", machine: "local", status: "done", when: { day: { en: "Sun", zh: "周日" }, daysAgo: 2 },
  },
  profileTrace: {
    id: "ses_8g3f0",
    title: { en: "Profile the trace view", zh: "分析 Trace 视图的性能" },
    project: "penguin-harness", model: "opus", machine: "local", status: "done", when: { day: { en: "Jun 12", zh: "6 月 12 日" }, daysAgo: 18 },
  },
  dockBlank: {
    id: "ses_2x9c7",
    title: { en: "Why is the dock blank on Linux?", zh: "为什么 Linux 上的 Dock 是空的？" },
    project: "penguin-harness", model: "opus", machine: "local", status: "done", when: { day: { en: "Jun 2", zh: "6 月 2 日" }, daysAgo: 28 },
  },
} satisfies Record<string, Session>
export type SessionId = keyof typeof sessionData
/** A session's share link: penguin.ooo/s/ses_3m9x7. */
export const shareUrl = (s: Session) => `https://penguin.ooo/s/${s.id}`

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
  /** How it runs those tests (penguin-harness uses pnpm, as `testRun` does), and the rule that allows that in the project. */
  testCommand: "pnpm test src/auth",
  testRule: "Bash(pnpm test *)",
  /**
   * What was wrong, and what the fix does. `scheduleRefresh` waits for `expiresAt`, so the first
   * request after it fails with 401, and the retry in src/api/client.ts then signs the person out.
   * The fix starts the refresh 30 seconds early. (Feedback's “Not correct” retry blames a
   * middleware: that answer is wrong on purpose.)
   */
  cause: {
    en: "The refresh starts only at expiry, so the first request after it fails.",
    zh: "刷新要到过期时才开始，所以过期后的第一个请求会失败。",
  },
  fix: {
    en: "The refresh now starts 30 seconds before the token expires.",
    zh: "现在会在令牌过期前 30 秒开始刷新。",
  },
  /** How long an access token lives, in minutes: `TOKEN_TTL = 15 * 60` in src/auth/token.ts. The docs still say an hour. */
  ttlMinutes: 15,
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
  /** The files it changes, and who changed each: the agent wrote the test; the person also edited client.ts. */
  files: [
    { path: "src/auth/refresh.ts", added: 2, removed: 1, by: "agent" },
    { path: "src/api/client.ts", added: 9, removed: 2, by: "both" },
    { path: "src/auth/refresh.test.ts", added: 42, removed: 0, by: "agent" },
  ] as { path: string; added: number; removed: number; by: "agent" | "both" }[],
}
export const sessions: Record<SessionId, Session> = sessionData

const NOW = 11 * 60 + 16

/** Today in the demo world, Tuesday, June 30, 2026, at 11:16: calendars and date pickers open on it. */
export const today = new Date(2026, 5, 30, 11, 16)

/**
 * The upload-test story (sessions.uploadTest, running on this machine): the e2e upload test fails about
 * one run in five; the check runs it twenty times; the fix goes up as pull request #412.
 */
export const uploadStory = {
  spec: "e2e/upload.spec.ts",
  failsOneIn: 5,
  check: { command: "pnpm test e2e/upload.spec.ts --repeat-each 20", runs: 20, seconds: 41.3 },
  pr: { number: 412, title: { en: "Wait for the file input before upload", zh: "上传前先等待文件输入框就绪" } },
}

/**
 * The upload-test chat so far: when Mia asked, when its first run ended after `worked`, and the tokens that
 * run took. At its model's rate they cost $0.42 (`uploadCost`).
 */
export const uploadRun = { askedAt: "11:12", answeredAt: "11:14", worked: "2m 8s", tokens: 46_600 }
export const uploadCost = cents((uploadRun.tokens * models.opus.rate) / 1_000_000)

/** The last full `pnpm test` in penguin-harness, the same in every terminal, dock and log. */
export const testRun = { command: "pnpm test", passed: 128, skipped: 3, seconds: 14.2 }

/** The versions a terminal or config prints: pnpm, Node and the Vite that bumpVite moves to. */
export const toolchain = { pnpm: "10.18.0", node: "24.18.0", vite: "7.3.7" }

/**
 * The release out now, 0.2.19 (the status page's version; the Windows installer question upgrades
 * to it from 0.2.18); 0.2.20 is downloading, and 0.3 is still in draft.
 */
export const release = { current: "0.2.19", next: "0.3" }

/** The same versions by what reads them: the app, the update it downloads, the next release and the pinned tools. */
export const versions = { app: release.current, update: "0.2.20", nextRelease: release.next, pnpm: toolchain.pnpm, vite: toolchain.vite }

/** A model's context window, in thousands of tokens: every Claude 5.5 model has 200K. */
export const contextWindowK = 200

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
  local: { name: { en: "This machine", zh: "本机" }, address: "127.0.0.1", online: true, sessions: activeOn("local"), meta: { en: "macOS 27 · 12 cores", zh: "macOS 27 · 12 核" } },
  buildBox: { name: "build-box-02", address: "10.0.4.18", online: true, sessions: activeOn("buildBox"), meta: { en: "Ubuntu 26.04 · SSH", zh: "Ubuntu 26.04 · SSH" } },
  gpuRunner: { name: "gpu-runner", address: "10.0.4.31", online: false, sessions: activeOn("gpuRunner"), lastSeen: { en: "2 days ago", zh: "2 天前" } },
}

export function machineName(m: { name: string | Record<Lang, string> }, lang: Lang) {
  return typeof m.name === "string" ? m.name : m.name[lang]
}

/**
 * Joins Chinese text around a name, with one space wherever Han meets Latin or a digit:
 * zhSpaced("在", "本机", "上") is 「在本机上」, and build-box-02 gives 「在 build-box-02 上」.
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

/** The last thirty days, ending today: "this month" (1,283 sessions, $104.40). */
export const month = usagePeriod(30)

/** The last seven days, ending today: the dashboard's 7 days and every "last 7 days" card. */
export const week = usagePeriod(7)
/** The last seven days of tokens: what the home Model usage card counts. */
export const weekTokens = week.tokens

/** Today's cost: the month's cost by today's share of its tokens ($4.85). */
export const todayCost = costOf(dailyTokensK.slice(-1))

/** How long the median session ran this month, in minutes: the dashboard's "Median run". */
export const medianRunMin = 6.4

/** The limits a new session starts with, from the Project's settings: dollars, turns, minutes. */
export const sessionLimits = { budget: 20, turns: 50, timeoutMin: 30 }

/** The weekly budget: the last seven days' cost against $50 ($30.62, 61%). */
export const weeklyBudget = { spent: week.cost, limit: 50 }
export const weeklyBudgetPercent = Math.round((weeklyBudget.spent / weeklyBudget.limit) * 100)

/** The monthly budget, in dollars: runs pause when the month's spend reaches it ($104.40 so far). */
export const monthlyBudget = 250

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

/** The per-session budget a run pauses at, and where it warns: the dollars are `sessionLimits.budget`; the costliest session, Migrate settings forms to Field, is at $3.71 and 412K tokens, under both. */
export const sessionBudget = { cost: sessionLimits.budget, tokens: 500_000, warnPercent: 80 }
/** How far the 0.2.20 download has got: the status page's "Downloading 0.2.20, 64%". */
export const updateDownloadPercent = 64
/** The context the composer demos show: Claude Opus 5.5's 200K window, 42.6K of it used by messages, tools and the system prompt. */
export const composerContext = { max: contextWindowK * 1000, messages: 31_200, tools: 9_800, system: 1_600 }
/** Where the penguin-harness project lives on this machine: the workspace its sessions run in. */
export const workspacePath = projectPath("penguin-harness")
/** The latest reply in the Field migration (Claude Opus 5.5): its input and output tokens and its speed in tokens a second. */
export const lastReply = { session: "migrate" as SessionId, input: 12_400, output: 1_208, tokensPerSecond: 84 }
/** That reply's cost: its tokens at its model's rate ($0.12). */
export const lastReplyCost = cents(((lastReply.input + lastReply.output) * models.opus.rate) / 1_000_000)
/** How long the flaky-e2e session thought before it settled on fixing the test, in seconds: Thought for 12s. */
export const fixFlakyThoughtSeconds = 12
/** Today's date, for a `dateTime` attribute: Tuesday, June 30, 2026. */
export const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
/** The month's spend by agent, summed over the projects: $57.00, $39.00, $8.40 ($104.40 in all). */
export const agentMonthSpend = agentList.map(({ name }, i) => ({ name, spent: cents(spendByProject.reduce((a, p) => a + (p.parts[i] ?? 0), 0)) }))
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
/** What PenguinHarness keeps on this machine, in GB, against the 64 GB it may use: 33.5 GB in all. */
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
/** The Node.js the repo runs on, as `node --version` prints it without the v: the trace demos run it. */
export const nodeVersion = toolchain.node
/** The commit the flaky-e2e session made before it asked to push: its spec and sidebar changes. */
export const fixFlakyCommit = { hash: "4f9c2e1" }
// The site, pairing and release documents.
/** The product's site, which the share links and the install script also live on. */
export const siteUrl = "https://penguin.ooo"
/** The landing page's download page, for the desktop app. */
export const downloadUrl = `${siteUrl}/download`
/** Pairing a phone with this machine: the code it shows, and the one Refresh issues once that code expires. */
export const phonePairing = { code: "7F3A-9C2B", next: "8D1E-4F60", url: (code: string) => `${siteUrl}/pair?code=${code}` }
/** The two files the composer demos attach: the notes of the release out now and the checklist of the next, in bytes. */
export const releaseDocs = [
  { name: `release-notes-${versions.app}.md`, bytes: 6_200 },
  { name: `release-checklist-${versions.nextRelease}.md`, bytes: 2_400 },
]
// What sessions thought, and the app's settings and shortcuts.
/** What the flaky-e2e session found before it changed session-list.tsx and its spec: why the test fails, and the fix in both files. */
export const fixFlakyThought = {
  en: "The session list test fails only when a refresh lands between the click and the selection: the refresh rebuilds the list and drops the selected row. The list should keep its selection across a refresh, and the test should wait for the list to settle before it clicks.",
  zh: "会话列表的测试只在刷新恰好落在点击和选中之间时失败：刷新会重建列表，丢掉选中的那一行。列表应当在刷新后保留选中项，测试也应当等列表稳定后再点击。",
}
/** How long the upload-test session thought before it named the cause in `uploadStory`, in seconds: Thought for 4s. */
export const uploadThoughtSeconds = 4
/** The environment variables the penguin-harness Project passes to every command its agents run. */
export const projectEnv = ["NODE_ENV", "CI", "PNPM_HOME"]
/** The permission modes, least freedom first, as the Permission modes pattern lists them; Mia's settings use Allow edits. */
export const permissionModes = { names: ["Always ask", "Allow reads", "Allow edits", "Auto-review", "Allow all"], current: "Allow edits" }
/** The thinking level a new session starts with. */
export const defaultThinkingLevel = "High"
/** Where PenguinHarness can tell Mia a run finished: a desktop notification, an email to `person.email`, or the Telegram chat her channel sessions come from. */
export const notifyChannels = ["Desktop", "Email", "Telegram"]
/** The app's keyboard shortcuts, as the menu, command and sheet demos show them. */
export const appShortcuts = { searchSessions: "⌘K", newSession: "⌘N", resume: "⌘↵", archive: "⌘⌫", copyLink: "⌘L", rename: "F2" }
// Test failures, and the steps of connecting, setting up and updating machines.
/** The flaky-e2e spec's failing test, as the test results show it: it times out at 5000 ms on line 45 of `sessions.fixFlaky.files[1]`. */
export const fixFlakyFailure = { test: "keeps the selection after a refresh", line: 45, timeoutMs: 5000 }
/** The steps of connecting a machine by its address: connecting gpu-runner fails there, as it is offline. */
export const addMachineSteps = ["Enter the address", "Choose a name", "Connect"]
/** The steps of setting PenguinHarness up on a machine: build-box-03 (`newMachine`) is at the download of the 0.2.19 runtime. */
export const setupSteps = ["Check the machine", "Download the runtime", "Start the service", "Choose a default model"]
/** The stages of installing the 0.2.20 update on this machine: it is in the download, at `updateDownloadPercent`. */
export const updateStages = ["Checking", "Downloading", "Starting"]
/** How far the runtime download to gpu-runner got before the machine went offline, 2 days ago, in percent. */
export const gpuRunnerDownloadPercent = 62
// What each session's runs did.
/**
 * The Field migration on build-box-02, beyond `migrateEvents`. Its checks, in order: `pnpm lint` failed with 2 errors
 * in the settings page, the build after it transformed 1342 modules in 4.21 s, and `pnpm test` is the run it asked for.
 * Its turn on the settings page took 1m 12s, 8 s of it thinking; it found `FieldError` in 8 places; it first asked for
 * the settings page under a misspelt path; Mia denied `rm -rf node_modules`; and `pnpm dev` ran past the command timeout.
 */
export const migrateRun = {
  checks: ["pnpm install", "pnpm lint", "pnpm build", "pnpm test"],
  lintErrors: 2,
  build: { modules: 1342, seconds: 4.21 },
  settingsTurn: { worked: "1m 12s", thoughtSeconds: 8 },
  fieldErrorMatches: 8,
  misreadPath: "packages/web/src/setting/page.tsx",
  denied: "rm -rf node_modules",
  timedOut: "pnpm dev",
  /** The three tests it wrote in field.test.tsx; on an earlier run the second failed at line 31, before Field linked its error. */
  fieldTests: ["links the label to its control", "shows the error under the control", "marks a required field"],
  earlyFailure: { test: "shows the error under the control", at: "31:18" },
}
/** The flaky-e2e session's first turn on this machine: 2m 4s, then `pnpm install` and the spec on its own, which failed on `fixFlakyFailure`. */
export const fixFlakyTurn = { worked: "2m 4s", commands: ["pnpm install", "pnpm test session-list"] }
/** The title of the flaky-e2e session's commit, `fixFlakyCommit`. */
export const fixFlakyCommitTitle = "Wait for the session list before checking the selection"
/** The crash in session-list.tsx the stack-trace demos show: during a refresh a row renders before its session has loaded. */
export const sessionListCrash = {
  error: "TypeError: Cannot read properties of undefined (reading 'title')",
  frames: [{ name: "SessionRow", at: "42:31" }, { name: "SessionList", at: "18:12" }],
}
/**
 * The Vite bump on build-box-02: it read Vite's guide to migrating from v6 and pnpm's `minimumReleaseAge`, set in
 * pnpm-workspace.yaml, before `pnpm install`. Its first commit changed package.json (`sessions.bumpVite.files`) but not
 * pnpm-lock.yaml, so CI's frozen install stopped; asked why, the agent thought for 2 s before it checked.
 */
export const bumpViteStory = {
  fromMajor: 6,
  setting: "minimumReleaseAge",
  workspaceFile: "pnpm-workspace.yaml",
  ci: { command: "pnpm install --frozen-lockfile", error: "ERR_PNPM_OUTDATED_LOCKFILE", thoughtSeconds: 2 },
}
/** Files of the penguin-harness repo the file trees show around the sessions' changes, at the root and in packages/kit. */
export const repoFiles = { root: [".github/workflows/release.yml", "README.md", "install.sh", "pnpm-lock.yaml"], kit: ["package.json", "tsconfig.json"] }
/**
 * A Project's approval policy, as the 0.3 release notes describe it: `penguin init` writes it to .penguin/settings.json;
 * a session keeps the policy it started with.
 */
export const approvalPolicy = {
  init: "penguin init",
  file: ".penguin/settings.json",
  rules: [
    { tool: "Read files", policy: "Allow" },
    { tool: "Run commands", policy: "Ask once per session" },
    { tool: "Push to main", policy: "Always ask" },
  ],
}
/** The full e2e suite on this machine, `toolTimes.e2e` into its run when the tool demo offers to cancel it. */
export const e2eRun = { command: "pnpm test e2e", elapsed: toolTimes.e2e }
/** The command that adds a machine from a terminal; the machine then shows on the Machines page. */
export const connectCommand = "penguin connect"
// components-b r8 facts
/**
 * The upload story's files as a chat attaches them, by name, with their size in KB: the three files
 * sessions.uploadTest changes, and the screenshot the failing spec left.
 */
export const uploadFiles = [
  { name: "upload.spec.ts", kind: "TS", kb: 2, code: true },
  { name: "upload-failure.png", kind: "PNG", kb: 240, code: false },
  { name: "files.ts", kind: "TS", kb: 3, code: true },
  { name: "playwright.config.ts", kind: "TS", kb: 1, code: true },
]
/** Each model's context window, in thousands of tokens: the Claude 5.5 models share `contextWindowK`. */
export const modelContextK: Record<ModelKey, number> = {
  opus: contextWindowK, sonnet: contextWindowK, haiku: contextWindowK, gpt: 400, gptMini: 400, gemini: 1000,
}
/** A context window as a model list prints it: 200K, 1M. */
export const contextLabel = (k: number) => (k >= 1000 ? `${k / 1000}M` : `${k}K`)
/** How long the finished tool calls in the elapsed-time demos took, in milliseconds (`pnpm test` is `testRun`). */
export const toolDurationsMs = { readPackageJson: 412, buildSite: 185_000, indexRepository: 3_840_000 }
/** The most turns a Project lets a session's limit go to. */
export const maxTurnsLimit = 100
/** The shortest password an account takes, in characters. */
export const passwordMinLength = 12
/** How long a dropped connection waits before it retries, in seconds, and how many tries it makes. */
export const retryPolicy = { seconds: 12, attempts: 5 }
/** How long a name may be, in characters: a machine's, a username and a Project's. */
export const nameLimits = { machine: { min: 2, max: 40 }, username: { min: 3, max: 20 }, project: { min: 1, max: 40 } }
/** The range the monthly budget slider covers, in dollars. */
export const monthlyBudgetRange = { max: 1000, step: 10 }
/** What a chat takes as attachments: up to 5 files of 10 MB each; a profile picture up to 5 MB. */
export const uploadLimits = { files: 5, mb: 10, avatarMb: 5 }
/** The components in Penguin Kit, one docs page each. */
export const kitComponentCount = 133
/** How soon the team answers feedback sent from the app, in days. */
export const supportReplyDays = 2
/** The files the penguin-harness checkout indexes for search. */
export const repoFileCount = 1204
/** The most tokens a reply may write by default, and the ceiling a Project can raise it to. */
export const outputTokens = { default: 8000, max: 64_000, step: 1000 }
/** How long a Project's instructions may be, in characters. */
export const instructionsMaxChars = 2000
/** The most times a Project lets a failed tool call retry, and how many workers a test run uses. */
export const retryLimit = 10
export const parallelWorkers = 4
/**
 * A run of three of the kit's test files (Vitest): badge and markdown pass, and one test in diff
 * fails, the word diff splitting at a space.
 */
export const kitTestRun = {
  command: "pnpm --filter @prismshadow/penguin-kit test badge markdown diff",
  vitest: "4.1.12",
  passing: [
    { file: "test/badge.test.tsx", tests: 3, ms: 18 },
    { file: "test/markdown.test.tsx", tests: 12, ms: 64 },
  ],
  failing: { file: "test/diff.test.tsx", test: "joins changed words separated by spaces", tests: 4 },
}
/** The preview deploy of the docs site: the packages it installs, the files it uploads, its time in seconds. */
export const deployPreview = { packages: 412, files: 38, seconds: 36.8 }
/** The lines in this morning's server.log on this machine. */
export const serverLogLines = 100_000
/** The nightly dependency audit (sessions.dependencyAudit): the packages it found with a newer patch release, the skills it used and the log it attached. */
export const nightlyAudit = { patchUpdates: 2, skills: ["release-notes", "changelog"], log: { name: "build.log", mb: 2.4 } }
/** The failed Base UI bump (sessions.bumpBaseUi): the version the registry lacked, and the one it pins instead. */
export const baseUiBump = { missing: "1.6.1", pinned: "1.6.0" }
/** The login page fix: the phone width it broke at, in pixels, the file it changed and the diff it sent. */
export const loginFix = { widthPx: 390, file: "auth/login.tsx", diff: { name: "login-fix.diff", kb: 4 } }
/**
 * build-box-02's backup story: the nightly backup failed at 02:00 because the backup volume was full.
 * Snapshots went back 94 days against a 30-day retention, one a day, so 64 were out of policy; deleting
 * them freed 420 GB of the 1,000 GB volume, and tonight's 90 GB backup, run by hand, finished at 10:52.
 */
const backupVolumeGB = 1000
const backupBase = {
  failedAt: "02:00", error: "disk quota exceeded", oldestDays: 94, retentionDays: 30, oldGB: 420,
  backupGB: 90, releaseBuildGB: 20, alertPercent: 90, finishedAt: "10:52",
}
export const backupStory = {
  ...backupBase,
  oldSnapshots: backupBase.oldestDays - backupBase.retentionDays,
  percentAfterCleanup: Math.round(100 - (backupBase.oldGB / backupVolumeGB) * 100),
  percentAfterBackup: Math.round(100 - ((backupBase.oldGB - backupBase.backupGB) / backupVolumeGB) * 100),
}
/**
 * The rows in the server database's tables, as a schema migration copies them: every session and its
 * transcript since the start, the three machines, and one budget per Project.
 */
export const serverTables = {
  sessions: 18_204,
  machines: Object.keys(machines).length,
  approvals: 3_911,
  tool_calls: 96_550,
  transcripts: 18_204,
  budgets: projects.length,
}
/** The API key the key fields show: a demo key, not a real one. */
export const demoApiKey = "pk-demo-4f9a1c7e2b"
/** The theme the theme-pack project ships, as its card and its wallpaper name it. */
export const iceShelfTheme = "Ice Shelf"
/** The port the agent host listens on, on every machine. */
export const agentHostPort = 7391

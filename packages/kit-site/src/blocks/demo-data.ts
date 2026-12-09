/**
 * The facts the blocks and the home cards share, so every screen tells the same story: one person,
 * the same three machines in the same states, the same model names, and totals that add up. A block
 * reads its numbers from here instead of writing its own; its copy (labels, sentences) stays in the
 * block. Not a block itself: src/site/blocks.ts globs only `*.tsx`.
 */

export type Lang = "en" | "zh"

/** The person signed in. */
export const person = { name: "Mia Lin", initials: "ML", email: "mia@example.com" }

/** The models, by provider name. `brandMark` (site/brand-mark.tsx) maps a provider to its mark. */
export const models = {
  opus: { id: "opus", name: "Claude Opus 5.5", short: "Opus", provider: "Anthropic" },
  sonnet: { id: "sonnet", name: "Claude Sonnet 5.5", short: "Sonnet", provider: "Anthropic" },
  haiku: { id: "haiku", name: "Claude Haiku 5.5", short: "Haiku", provider: "Anthropic" },
  gpt: { id: "gpt", name: "GPT-5", short: "GPT-5", provider: "OpenAI" },
  gptMini: { id: "gpt-mini", name: "GPT-5 mini", short: "GPT-5 mini", provider: "OpenAI" },
  gemini: { id: "gemini", name: "Gemini 2.5 Pro", short: "Gemini", provider: "Google" },
} as const

/** The models a session can pick, the default first. */
export const sessionModels = [models.opus, models.sonnet, models.haiku]

/**
 * The machines and their state. Online is the success dot and offline the stopped dot everywhere
 * (`machineStatus`); gpu-runner is offline, so nothing runs on it.
 */
export const machines = {
  local: { name: { en: "This Mac", zh: "这台 Mac" }, address: "127.0.0.1", online: true, sessions: 2, meta: { en: "macOS 27 · 12 cores", zh: "macOS 27 · 12 核" } },
  buildBox: { name: "build-box-02", address: "10.0.4.18", online: true, sessions: 1, meta: { en: "Ubuntu 26.04 · SSH", zh: "Ubuntu 26.04 · SSH" } },
  gpuRunner: { name: "gpu-runner", address: "10.0.4.31", online: false, sessions: 0, lastSeen: { en: "2 days ago", zh: "2 天前" } },
}

export function machineName(m: { name: string | Record<Lang, string> }, lang: Lang) {
  return typeof m.name === "string" ? m.name : m.name[lang]
}

/** The status-dot value for a machine: green when online, grey when not. */
export function machineStatus(online: boolean) {
  return online ? ("success" as const) : ("stopped" as const)
}

/** The weekly budget: $19.00 of $50 spent, 38%. */
export const weeklyBudget = { spent: 19, limit: 50 }
export const weeklyBudgetPercent = Math.round((weeklyBudget.spent / weeklyBudget.limit) * 100)

/** Tokens over the last 30 days by model, in millions: 18.4M in all. */
export const tokensByModel = [
  { model: models.opus.short, tokens: 8.2 },
  { model: models.sonnet.short, tokens: 6.1 },
  { model: models.haiku.short, tokens: 2.6 },
  { model: models.gpt.short, tokens: 1.5 },
]
export const tokensTotalM = Math.round(tokensByModel.reduce((a, b) => a + b.tokens, 0) * 10) / 10

/**
 * Thirty days of tokens, in thousands: a steady climb with a weekday rhythm (weekends run lighter),
 * computed rather than random, and scaled so the thirty days add up to `tokensTotalM`.
 */
const shape = Array.from({ length: 30 }, (_, i) => {
  const weekday = Math.cos(((i - 2) / 7) * 2 * Math.PI)
  const input = 480 + i * 16 + weekday * 70
  return { input, output: input * 0.38 + weekday * 12 }
})
const shapeTotal = shape.reduce((a, d) => a + d.input + d.output, 0)
const scale = (tokensTotalM * 1000) / shapeTotal
export const dailyTokensK = shape.map((d, i) => ({ day: i + 1, input: Math.round(d.input * scale), output: Math.round(d.output * scale) }))

/** The last seven days of that series, in tokens: what the home card calls "this week". */
export const weekTokens = dailyTokensK.slice(-7).reduce((a, d) => a + d.input + d.output, 0) * 1000

/** Spend this month by project, in dollars, split by agent (Coder, Reviewer, Planner). */
export const spendByProject = [
  { name: "penguin-harness", parts: [42, 18, 6] },
  { name: "northwind-api", parts: [12, 20, 2] },
  { name: "docs-site", parts: [3, 1, 0.4] },
]
/** The month's cost: the same spend, summed ($104.40). */
export const monthCost = spendByProject.reduce((a, p) => a + p.parts.reduce((x, y) => x + y, 0), 0)
/** Sessions in the last 30 days. */
export const monthSessions = 1284

/** "$104.40" */
export const usd = (n: number) => `$${n.toFixed(2)}`

/** A token count in the page language: 4.39M / 439 万. */
export function tokensLabel(n: number, lang: Lang) {
  return lang === "zh" ? `${Math.round(n / 10_000)} 万` : `${(n / 1_000_000).toFixed(2).replace(/0$/, "")}M`
}

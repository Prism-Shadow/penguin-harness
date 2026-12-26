/**
 * The "no redundant UI text" rules as functions over plain strings (packages/kit/DESIGN.md §Voice,
 * R1–R12). scripts/check-copy.mjs feeds them the copy it finds in the kit and the site; the repo-wide
 * ai-slop scanner (.agents/skills/penguin-harness-dev/reference/ai-slop/copy-tells.mjs) keeps the
 * same lists in step for the original app.
 *
 * Check ids continue the ai-slop scanner's numbering (tells 01–35):
 *   36 echo       a description that restates its title or label            warning
 *   37 tooltip    a tooltip, title or aria-label equal to the visible text  blocking
 *   38 opener     "This page…", "Manage your…", "Welcome…" and zh 本页/管理你的/欢迎  blocking
 *   39 budget     length and sentence budget per kind                       warning
 *   40 density    more than half the cards in a file carry a description    warning
 *   41 repeat     the same description on sibling cards or charts           warning
 */

// <rules> (copied verbatim into the ai-slop scanner's copy-tells.mjs; check-copy.mjs fails if they differ)
export const zhRe = /[㐀-鿿]/

/** The language a string is written in: zh if it holds a CJK ideograph. */
export const langOf = (s) => (zhRe.test(s) ? "zh" : "en")

/** For equality: case, whitespace, punctuation and ellipses do not count. */
export const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "")
    .trim()

// ---- 38: openers that describe the screen instead of saying something on it -------------------

export const OPENERS_EN =
  /^(?:this (?:page|section|panel|tab|card|list|view|dialog|screen|form|area)\b|here(?:'s|’s| is| are| you can)\b|manage your\b|view and manage\b|welcome\b|use this (?:page|section|panel|form)\b)/i
export const OPENERS_ZH =
  /^(?:本页|此页|此处|此(?:对话框|面板|区域|分区|部分|卡片|列表|表单)|这个(?:页面|对话框|面板|分区|卡片|列表)|本(?:节|分区|对话框|面板)|在这里(?:你)?可以|这里(?:你)?可以|管理你的|管理您的|欢迎)/

export function opener(s) {
  const t = s.trim()
  const m = (langOf(t) === "zh" ? OPENERS_ZH : OPENERS_EN).exec(t)
  return m ? m[0] : null
}

// ---- 36: a description that echoes its title --------------------------------------------------

const STOP = new Set(
  "a an the and or of to in on for with by at from as is are be this that these those your you our my it its into about all any each per not no new".split(
    " ",
  ),
)
/** Crude stem: enough to match session/sessions, run/running, review/reviewed. */
const stem = (w) => w.replace(/(?:ing|ed|es|s)$/, "").replace(/(.)\1$/, "$1")
const words = (s) =>
  (s.toLowerCase().match(/[a-z][a-z0-9'-]*/g) ?? []).map((w) => w.replace(/'s$/, "")).filter((w) => w.length > 1 && !STOP.has(w))
const bigrams = (s) => {
  const t = s.replace(/[^㐀-鿿A-Za-z0-9]/g, "")
  const out = []
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2))
  return out
}

/**
 * A constraint word, a number or a unit: the description carries a fact the title can't, so it is
 * not an echo whatever it repeats (R3: format, range, units, defaults, irreversibility, audience).
 */
export const ESCAPE_EN =
  /\d|\b(?:not|never|only|cannot|can't|won't|doesn't|don't|isn't|always|must|press|until|unless|instead|leave (?:it )?empty|required|optional|at (?:least|most)|max(?:imum)?|min(?:imum)?|ms|px|kb|mb|gb|tokens?|chars?|characters?|seconds?|minutes?|hours?|days?|weeks?|months?|per|each)\b|%/i
export const ESCAPE_ZH = /\d|不|无法|未|没有|留空|仅|只|始终|总是|必须|可选|至少|最多|每|秒|分钟|小时|天|周|月|字符|个|位|％|%/

/**
 * How much of the title the description repeats, 0–1: content words in English, character bigrams
 * in Chinese. null when the title has nothing to compare (empty, one character).
 */
export function overlap(title, desc) {
  if (langOf(title) === "zh" || langOf(desc) === "zh") {
    const tb = [...new Set(bigrams(title))]
    if (!tb.length) return null
    const db = new Set(bigrams(desc))
    return tb.filter((b) => db.has(b)).length / tb.length
  }
  const tw = [...new Set(words(title).map(stem))]
  if (!tw.length) return null
  const dw = new Set(words(desc).map(stem))
  return tw.filter((w) => dw.has(w)).length / tw.length
}

export const ECHO_MIN = { en: 0.8, zh: 0.7 }

/** The echo verdict for a title and its description: { score } when it echoes, else null. */
export function echo(title, desc) {
  if (!title || !desc) return null
  const lang = langOf(desc)
  if ((lang === "zh" ? ESCAPE_ZH : ESCAPE_EN).test(desc)) return null
  if (normalize(title) === normalize(desc)) return { score: 1 }
  const score = overlap(title, desc)
  return score != null && score >= ECHO_MIN[lang] ? { score } : null
}

// ---- 39: length budgets -----------------------------------------------------------------------

/** Characters (en / zh) and sentences per kind of secondary text. */
export const BUDGETS = {
  card: { en: 90, zh: 45, sentences: 1, what: "card or section description, lead" },
  hint: { en: 80, zh: 40, sentences: 2, what: "field hint" },
  empty: { en: 90, zh: 45, sentences: 1, what: "empty-state body" },
  tooltip: { en: 60, zh: 30, sentences: 1, what: "tooltip" },
  info: { en: 160, zh: 80, sentences: 2, what: "info popover" },
}

/** Sentences, counted by their closing punctuation; a run with none is one. */
export function sentences(s) {
  const t = s.replace(/\b(?:e\.g|i\.e|etc|vs)\./gi, "x").replace(/\d\.\d/g, "0").replace(/\.{3}|…/g, "")
  const n = (t.match(/[.!?](?=\s|$)|[。！？]/g) ?? []).length
  return Math.max(1, n)
}

/** Over budget: a short reason, else null. */
export function overBudget(kind, s) {
  const b = BUDGETS[kind]
  if (!b) return null
  const lang = langOf(s)
  const len = [...s.trim()].length
  const n = sentences(s)
  const out = []
  if (len > b[lang]) out.push(`${len} chars > ${b[lang]}`)
  if (n > b.sentences) out.push(`${n} sentences > ${b.sentences}`)
  return out.length ? out.join(", ") : null
}

// ---- key names: what kind of secondary text a string table entry holds -------------------------

/**
 * The kind of a string by its key in a copy table (`fooHint`, `lead`, `emptyBody`…), or null for a
 * title, a label or anything that is not secondary text. Order matters: `emptyHint` is an empty
 * state, not a field hint.
 */
export function kindOfKey(key) {
  if (/^empty(?:Body|Hint|Desc|Description|Lead)?$|Empty(?:Body|Hint|Desc|Description|Lead)?$/.test(key)) return "empty"
  if (/^(?:tooltip|tip)$|(?:Tooltip|Tip)$/.test(key)) return "tooltip"
  if (/^info$|Info$/.test(key)) return "info"
  if (/^(?:hint|help|note|caption)$|(?:Hint|Help|Note|Caption)$/.test(key)) return "hint"
  if (/^(?:description|desc|subtitle|lead|intro|summary)$|(?:Description|Desc|Subtitle|Lead|Intro)$/.test(key)) return "card"
  if (/^body$|Body$/.test(key)) return "body"
  return null
}

/** The title a secondary-text key belongs to, as candidate sibling keys in order. */
export function partnerKeys(key) {
  if (/^(?:description|desc|subtitle|lead|intro|summary|caption|body)$/.test(key)) return ["title", "heading", "label", "name"]
  if (/^(?:hint|help|note|info|tooltip|tip)$/.test(key)) return ["label", "title", "name"]
  const base = key.replace(/(?:Description|Desc|Subtitle|Lead|Intro|Hint|Help|Note|Caption|Info|Tooltip|Tip|Body)$/, "")
  if (!base || base === key) return []
  return [base, `${base}Title`, `${base}Label`, `${base}Heading`]
}
// </rules>

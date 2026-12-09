/*
  Copy tells 36–41 for scan.mjs: secondary text that doesn't earn its place
  (packages/kit/DESIGN.md §Voice, R1–R12). Local to PenguinHarness, not part of
  the vendored kill-ai-slop catalogue; scan.mjs loads this file when it is
  beside it. Every tell here is a warning: a lead to read, never a gate.

    36 echo      a description, hint or info that restates its title or label
    37 tooltip   a tooltip, title or aria-label equal to the element's text
    38 opener    "This page…", "Manage your…", "Welcome…", 本页/此处/管理你的/欢迎…
    39 budget    over the length budget for its kind (hint, info, empty, tooltip, lead)
    40 density   a description, info or hint on most rows or cards of a file
    41 repeat    the same secondary text under several keys or cards of a file

  Dependency-free and line-based like scan.mjs: string tables are read as
  `key: "value"` entries grouped by their enclosing object (strings-en.ts,
  strings.ts, block copy), JSX as tags and their text. It sees literals and
  repeated expressions (`aria-label={S.x}>{S.x}<`), not values resolved across
  files; the kit's own gate (packages/kit-site/scripts/check-copy.mjs) reads the
  AST and blocks on 37 and 38.

  The rules between <rules> and </rules> are a verbatim copy of
  packages/kit-site/scripts/lib/copy-rules.mjs, held in step by check-copy.mjs.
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

// ---- reading a file ---------------------------------------------------------------------------

const CODE = /\.(?:[cm]?[jt]sx?)$/

/**
 * `key: "value"` entries, each with the offset of the object literal holding it, so siblings can be
 * paired. Strings and comments are skipped while counting braces; a value may be a string, a
 * template (its `${…}` read as "x") or an arrow returning one (`(n) => \`${n} files\``).
 */
function entries(text) {
  const out = []
  const stack = []
  const keyRe = /(?:([A-Za-z_$][\w$]*)|"([^"\n]+)"|'([^'\n]+)')\s*:\s*(?:\([^()]*\)\s*(?::\s*[\w<>[\]| ]+)?\s*=>\s*|[A-Za-z_$][\w$]*\s*=>\s*)?(?=["'`])/y
  const readString = (i) => {
    const q = text[i]
    let j = i + 1
    let s = ""
    while (j < text.length && text[j] !== q) {
      if (text[j] === "\\") {
        s += text[j + 1] === "n" ? " " : text[j + 1]
        j += 2
        continue
      }
      if (q === "`" && text[j] === "$" && text[j + 1] === "{") {
        let d = 1
        j += 2
        while (j < text.length && d) {
          if (text[j] === "{") d++
          else if (text[j] === "}") d--
          j++
        }
        s += "x"
        continue
      }
      if (q !== "`" && text[j] === "\n") return null
      s += text[j++]
    }
    return { s, end: j + 1 }
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === "/" && text[i + 1] === "/") {
      i = text.indexOf("\n", i)
      if (i < 0) break
      continue
    }
    if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1
      if (i <= 0) break
      continue
    }
    if (c === "{") stack.push(i)
    else if (c === "}") stack.pop()
    else if (c === '"' || c === "'" || c === "`") {
      const r = readString(i)
      if (r) i = r.end - 1
      continue
    }
    if (/[A-Za-z_$"']/.test(c) && !/[\w$]/.test(text[i - 1] ?? "")) {
      keyRe.lastIndex = i
      const m = keyRe.exec(text)
      if (m) {
        const at = keyRe.lastIndex
        const r = readString(at)
        if (r) {
          out.push({ key: m[1] ?? m[2] ?? m[3], s: r.s.replace(/\s+/g, " ").trim(), at, parent: stack[stack.length - 1] ?? -1 })
          i = r.end - 1
        }
      }
    }
  }
  return out
}

/** The attribute text of the tag opening at `i` (`<Name …>`), braces and quotes respected. */
function tagAt(text, i) {
  let d = 0
  let q = null
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j]
    if (q) {
      if (c === q && text[j - 1] !== "\\") q = null
      continue
    }
    if (c === '"' || c === "'" || c === "`") q = c
    else if (c === "{") d++
    else if (c === "}") d--
    else if (c === ">" && d === 0) return { attrs: text.slice(i + 1, j), end: j + 1, selfClosing: text[j - 1] === "/" }
  }
  return null
}
/** Attributes of this tag only: what sits inside `{…}` (a `render={<Button aria-label=… />}`) is blanked. */
const topLevel = (attrs) => {
  let d = 0
  let out = ""
  for (const c of attrs) {
    if (c === "}") d--
    out += d > 0 ? " " : c
    if (c === "{") d++
  }
  return out
}
const attrOf = (attrs, name) => {
  const at = new RegExp(`(?:^|\\s)${name}=`).exec(topLevel(attrs))
  if (!at) return null
  const m = new RegExp(`(?:^|\\s)${name}=(?:"([^"]*)"|'([^']*)'|\\{([^{}]*(?:\\{[^{}]*\\}[^{}]*)*)\\})`, "y")
  m.lastIndex = at.index
  const v = m.exec(attrs)
  if (!v) return null
  return v[3] != null ? { expr: v[3].trim() } : { s: v[1] ?? v[2] }
}

/** The element's own text: its content up to `</Name>` with tags and icons dropped. */
function innerText(text, start, name) {
  const close = text.indexOf(`</${name}>`, start)
  if (close < 0 || close - start > 2000) return null
  // Text only a screen reader gets is not visible text.
  const inner = text.slice(start, close).replace(/<(\w+)\b[^>]*\bsr-only\b[^>]*>[\s\S]*?<\/\1>/g, " ")
  // A nested element that renders its own text (<SelectValue />, <Count n={…} />) is unknown.
  if (/<[A-Z][\w.]*(?<!Icon)\b[^>]*\/>/.test(inner.replace(/<\w*Icon\b[^>]*\/>/g, ""))) return null
  const t = inner.replace(/<[^<>]*>/g, " ").replace(/\{\/\*[\s\S]*?\*\/\}/g, " ").replace(/\s+/g, " ").trim()
  if (!t) return null
  const expr = t.match(/^\{([^{}]+)\}$/)
  if (expr) return { expr: expr[1].trim() }
  if (/[{}]/.test(t)) return null
  return { s: t }
}

const lineAt = (starts, at) => {
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (starts[mid] <= at) lo = mid
    else hi = mid - 1
  }
  return lo + 1
}
const clip = (s) => (s.length > 90 ? `${s.slice(0, 87)}…` : s)

// ---- the tells --------------------------------------------------------------------------------

/** Every copy finding in one file: [{ id, line, text }]. */
function copyHits(text, path) {
  if (!CODE.test(path) || /\.(?:test|spec)\.|\.d\.ts$/.test(path)) return []
  const starts = [0]
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) starts.push(i + 1)
  const hits = []
  const add = (id, at, s, why) => hits.push({ id, line: lineAt(starts, at), text: `${why}: ${JSON.stringify(clip(s))}` })

  // String tables and object literals.
  const all = entries(text)
  const byParent = new Map()
  for (const e of all) {
    if (!byParent.has(e.parent)) byParent.set(e.parent, new Map())
    byParent.get(e.parent).set(e.key, e)
  }
  const repeats = new Map()
  for (const e of all) {
    const kind = kindOfKey(e.key)
    if (!kind || !/\p{L}/u.test(e.s)) continue
    const o = opener(e.s)
    if (o) add("38", e.at, e.s, `opens with "${o}"`)
    const siblings = byParent.get(e.parent)
    const pk = partnerKeys(e.key).find((k) => siblings.has(k))
    if (pk && kind !== "tooltip" && kind !== "body") {
      const v = echo(siblings.get(pk).s, e.s)
      if (v) add("36", e.at, e.s, `restates ${pk} "${clip(siblings.get(pk).s)}" (${Math.round(v.score * 100)}%)`)
    }
    const b = overBudget(kind === "card" && pk && /label/i.test(pk) ? "hint" : kind, e.s)
    if (b) add("39", e.at, e.s, `${kind}: ${b}`)
    const k = normalize(e.s)
    if (k.length > 12) {
      if (!repeats.has(k)) repeats.set(k, [])
      repeats.get(k).push(e)
    }
  }
  for (const list of repeats.values()) {
    if (new Set(list.map((e) => e.key)).size >= 2) add("41", list[0].at, list[0].s, `under ${list.length} keys (${[...new Set(list.map((e) => e.key))].slice(0, 4).join(", ")})`)
  }

  // JSX: tags, their attributes and their own text.
  if (!/\.[jt]sx$/.test(path)) return hits
  const rows = { total: 0, described: 0, at: 0 }
  const descs = new Map()
  const tagRe = /<([A-Za-z][\w.]*)(?=[\s/>])/g
  let m
  while ((m = tagRe.exec(text))) {
    const name = m[1]
    const tag = tagAt(text, m.index)
    if (!tag) continue
    const { attrs } = tag
    const inner = tag.selfClosing ? null : innerText(text, tag.end, name)
    const same = (a) =>
      a && inner && ((a.s != null && inner.s != null && normalize(a.s) && normalize(a.s) === normalize(inner.s)) || (a.expr && inner.expr === a.expr))
    const truncated = /\b(?:truncate|line-clamp-\d+|text-ellipsis)\b/.test(attrs)
    const checks = [
      ["aria-label", attrOf(attrs, "aria-label")],
      ["title", /^[a-z]/.test(name) && !truncated ? attrOf(attrs, "title") : null],
      ["tooltip", name !== "SidebarMenuButton" ? attrOf(attrs, "tooltip") : null],
      ["label", /Tooltip$/.test(name) ? attrOf(attrs, "label") ?? attrOf(attrs, "content") : null],
    ]
    for (const [what, a] of checks) if (same(a)) add("37", m.index, a.s ?? `{${a.expr}}`, `${what} on <${name}> repeats its text`)

    if (/^(?:Card|PrefRow|SettingRow|SettingsRow|SettingsSection|Section)$/.test(name)) {
      rows.total++
      if (!rows.at) rows.at = m.index
      const end = tag.selfClosing ? tag.end : text.indexOf(`</${name}>`, tag.end)
      const body = end > 0 ? text.slice(tag.end, end) : ""
      if (/\s(?:info|hint|description|lead|subtitle)=/.test(attrs) || /<\w*Description\b/.test(body)) rows.described++
    }
    for (const attr of ["description", "hint", "info", "lead", "subtitle"]) {
      const a = attrOf(attrs, attr)
      if (a?.s && /\p{L}/u.test(a.s)) {
        const o = opener(a.s)
        if (o) add("38", m.index, a.s, `opens with "${o}"`)
        const t = attrOf(attrs, "title") ?? attrOf(attrs, "label")
        const v = t?.s && echo(t.s, a.s)
        if (v) add("36", m.index, a.s, `restates "${clip(t.s)}" (${Math.round(v.score * 100)}%)`)
      }
    }
    if (/Description$/.test(name) && inner?.s) {
      const o = opener(inner.s)
      if (o) add("38", m.index, inner.s, `opens with "${o}"`)
      const k = normalize(inner.s)
      if (!descs.has(k)) descs.set(k, [])
      descs.get(k).push({ at: m.index, s: inner.s })
    }
  }
  if (rows.total >= 3 && rows.described / rows.total > 0.5) add("40", rows.at, `${rows.described} of ${rows.total}`, "a description, info or hint on most rows or cards")
  for (const list of descs.values()) if (list.length >= 2) add("41", list[0].at, list[0].s, `${list.length} times in this file`)
  return hits
}

// scan.mjs asks once per tell; read each file once.
let last = { path: null, hits: [] }
const hitsOf = (text, path) => {
  if (last.path !== path) last = { path, hits: copyHits(text, path) }
  return last.hits
}
const tell = (id, name, fix) => ({ id, group: "copy", name, fix, copy: true, warn: true, patterns: [], check: (text, path) => hitsOf(text, path).filter((h) => h.id === id) })

export default [
  tell("36", "description echoes its title", "delete it, or carry scope, state, a unit or a consequence (R1, R3)"),
  tell("37", "tooltip repeats the visible text", "drop it; tooltips only on icon-only or truncated controls (R5)"),
  tell("38", "description opens by describing the screen", "delete the opener, or the line (R2)"),
  tell("39", "secondary text over its length budget", "one sentence; mechanism goes to docs (R6, R8)"),
  tell("40", "a description on most rows or cards", "keep only the ones that carry a fact (R1, R4)"),
  tell("41", "the same secondary text repeated", "say it once, or once per screen (R9)"),
]

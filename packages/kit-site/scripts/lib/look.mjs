/**
 * What a page's style sheet gives an element, worked out without a browser: Tailwind compiles the
 * sheet as Vite has it do, and the cascade (layers, specificity, order) and `var()` are followed
 * here. Enough for the root, the body and single classes; a selector that looks at an element's
 * surroundings counts as not matching. For scripts/check-look.mjs.
 */
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { pathToFileURL } from "node:url"
import vm from "node:vm"

/** The kit's own Tailwind, the one its sheet is built with. */
const fromKit = createRequire(new URL("../../../kit/package.json", import.meta.url))
const tailwind = await import(pathToFileURL(fromKit.resolve("@tailwindcss/node")).href)

/** The compiled sheet as rules in order, each with its layer, its conditions met on a wide screen. */
export async function readSheet(file) {
  const input = [{ kind: "at-rule", name: "@import", params: JSON.stringify(file), nodes: [] }]
  const compiler = await tailwind.compileAst(input, { base: path.dirname(file), onDependency() {} })
  const layers = { children: new Map() }
  const rules = []
  const fonts = []
  const layerKey = (names) => {
    let at = layers
    const key = names.map((name) => {
      if (!at.children.has(name)) at.children.set(name, { index: at.children.size, children: new Map() })
      at = at.children.get(name)
      return at.index
    })
    // What a layer holds itself comes after the layers inside it, and what is in no layer after all.
    return [...key, Infinity]
  }
  const walk = (nodes, layer, selector) => {
    const declarations = []
    for (const node of nodes) {
      if (node.kind === "declaration") declarations.push([node.property, node.value ?? "", node.important])
      else if (node.kind === "context") walk(node.nodes, layer, selector)
      else if (node.kind === "rule") {
        walk(node.nodes, layer, selector === null ? node.selector : node.selector.replaceAll("&", `:is(${selector})`))
      } else if (node.kind === "at-rule") {
        if (node.name === "@layer") {
          const names = split(node.params, ",").map((name) => name.split("."))
          if (node.nodes.length === 0) for (const name of names) layerKey([...layer, ...name])
          else walk(node.nodes, [...layer, ...names[0]], selector)
        } else if (node.name === "@font-face") {
          const face = Object.fromEntries(node.nodes.map((d) => [d.property, d.value]))
          fonts.push({ family: unquote(face["font-family"]), key: `${face["font-weight"]} ${path.basename(face.src.match(/url\(["']?([^"')]+)/)?.[1] ?? face.src)}` })
        } else if ((node.name === "@media" && holds(node.params)) || (node.name === "@supports" && !node.params.startsWith("not"))) {
          walk(node.nodes, layer, selector)
        }
      }
    }
    if (selector !== null && declarations.length) rules.push({ selector, layer: layerKey(layer), order: rules.length, declarations })
  }
  walk(compiler.build([]), [], null)
  return { rules, fonts }
}

/** A media query on a wide screen with a mouse and no preference set. */
const holds = (query) =>
  split(query, ",").some((one) => {
    const not = /^not\b/.test(one)
    const yes = split(one.replace(/^not\s+/, ""), " and ").every((part) => {
      const width = part.match(/width\s*(>=|>|<=|<)\s*([\d.]+)(rem|px)/) ?? part.match(/(min|max)-width:\s*([\d.]+)(rem|px)/)
      if (width) return /^(>|min)/.test(width[1]) === 1440 >= Number(width[2]) * (width[3] === "rem" ? 16 : 1)
      return /^(screen|all)$|hover:\s*hover|pointer:\s*fine|no-preference/.test(part.trim())
    })
    return yes !== not
  })

const unquote = (text) => text.trim().replace(/^["']|["']$/g, "")

/** Splits outside brackets and quotes. */
function split(text, by) {
  const parts = [""]
  let depth = 0
  let quote = ""
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) quote = c === quote ? "" : quote
    else if (c === '"' || c === "'") quote = c
    else if (c === "(" || c === "[") depth++
    else if (c === ")" || c === "]") depth--
    if (!quote && depth === 0 && text.startsWith(by, i)) {
      parts.push("")
      i += by.length - 1
    } else parts[parts.length - 1] += c
  }
  return parts.map((part) => part.trim())
}

const PART = /^(?:(\*|[a-z][\w-]*)|\.((?:\\.|[\w-])+)|\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]|(::?[\w-]+))/i

/** The specificity with which a selector fits the element, or null. */
function fits(selector, element) {
  let best = null
  for (const one of split(selector, ",")) {
    const weight = fitsOne(one, element)
    if (weight && (!best || compare(weight, best) > 0)) best = weight
  }
  return best
}

function fitsOne(selector, element) {
  const weight = [0, 0]
  let rest = selector
  while (rest) {
    const found = rest.match(PART)
    if (!found) return null
    rest = rest.slice(found[0].length)
    const [, type, className, attribute, value, pseudo] = found
    if (type) {
      if (type === "*") continue
      if (type !== element.type) return null
      weight[1]++
    } else if (className) {
      if (!element.classes.includes(className.replaceAll("\\", ""))) return null
      weight[0]++
    } else if (attribute) {
      if (!(attribute in element.attributes) || (value !== undefined && element.attributes[attribute] !== value)) return null
      weight[0]++
    } else {
      let inside = ""
      if (rest.startsWith("(")) {
        let depth = 0
        let end = 0
        do {
          if (rest[end] === "(") depth++
          if (rest[end] === ")") depth--
          end++
        } while (depth)
        inside = rest.slice(1, end - 1)
        rest = rest.slice(end)
      }
      if (pseudo === ":root" ? element.type === "html" : pseudo === ":lang" ? element.lang.startsWith(unquote(inside)) : false) weight[0]++
      else if (pseudo === ":is" || pseudo === ":where") {
        const inner = fits(inside, element)
        if (!inner) return null
        if (pseudo === ":is") inner.forEach((n, i) => (weight[i] += n))
      } else if (pseudo === ":not") {
        if (fits(inside, element)) return null
        weight[0] += /[.[:]/.test(inside) ? 1 : 0
      } else return null
    }
  }
  return weight
}

function compare(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d) return Object.is(d, NaN) ? 0 : d
  }
  return 0
}

/** Every property the sheet sets on the element: name → value, `var()` not followed yet. */
export function cascade(sheet, element) {
  const won = new Map()
  for (const { selector, layer, order, declarations } of sheet.rules) {
    const weight = fits(selector, element)
    if (!weight) continue
    for (const [name, value, important] of declarations) {
      const rank = [important ? 1 : 0, ...layer.map((n) => (n === Infinity ? 1e6 : n)).concat(Array(4).fill(0)).slice(0, 4), ...weight, order]
      const old = won.get(name)
      if (!old || compare(rank, old.rank) >= 0) won.set(name, { value, rank })
    }
  }
  return new Map([...won].map(([name, { value }]) => [name, value]))
}

/** A value with every variable replaced by what `variables` holds; one that is set nowhere stays. */
export function follow(value, variables, seen = []) {
  let out = ""
  for (let i = 0; i < value.length; ) {
    if (!value.startsWith("var(", i)) {
      out += value[i++]
      continue
    }
    let end = i + 4
    for (let depth = 1; depth; end++) depth += value[end] === "(" ? 1 : value[end] === ")" ? -1 : 0
    const [name, ...fallback] = split(value.slice(i + 4, end - 1), ",")
    const set = variables.get(name)
    if (set !== undefined && set !== "initial" && !seen.includes(name)) out += follow(set, variables, [...seen, name])
    else if (fallback.length) out += follow(fallback.join(", "), variables, seen)
    else out += value.slice(i, end)
    i = end
  }
  return out
    .replace(/#([\da-f])([\da-f])([\da-f])(?![\da-f])/gi, "#$1$1$2$2$3$3")
    .replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim()
}

/** The root element a page has at its first paint: what the document says, then its own script. */
export function firstPaint(htmlFile, { dark = false, lang, query = "" } = {}) {
  const html = fs.readFileSync(htmlFile, "utf8")
  const dataset = {}
  const classes = new Set()
  const tag = html.match(/<html\b([^>]*)>/)[1]
  for (const [, name, value] of tag.matchAll(/\bdata-([\w-]+)(?:="([^"]*)")?/g)) dataset[camel(name)] = value ?? ""
  const root = {
    dataset,
    lang: "",
    style: { fontSize: "", setProperty() {} },
    classList: { add: (c) => classes.add(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
  }
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]
  vm.runInNewContext(script, {
    document: { documentElement: root },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    matchMedia: (q) => ({ matches: dark && q.includes("dark") }),
    location: { search: query },
    URLSearchParams,
  })
  const attributes = Object.fromEntries(Object.entries(root.dataset).map(([name, value]) => [`data-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, value]))
  return { type: "html", classes: [...classes], attributes, lang, fontSize: root.style.fontSize || "16px" }
}
const camel = (name) => name.replace(/-(\w)/g, (_, c) => c.toUpperCase())

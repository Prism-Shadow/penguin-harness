/**
 * After a `:has()`, a part named only by its slot (`.a:has(…) > [data-slot="b"]`) is found through
 * the attribute's name: the browser then restyles every element that has a data-slot, in a long
 * conversation thousands, each time anything there is added or removed. Name the part by its class.
 */
import { globSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const css = readFileSync(new URL("../src/styles/style-penguin.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")

/** The kit's sheets and the Web App's own. `site-content.css` is for the sites; `packages/ui` is kept as on
 * main and comes only with an older plugin. */
const packages = fileURLToPath(new URL("../../", import.meta.url))
const sheets = globSync("{kit,web}/src/**/*.css", { cwd: packages }).filter((file) => !file.endsWith("site-content.css")).map((file) => ({
  file,
  selectors: [...readFileSync(packages + file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]+)\{/g)]
    .map((match) => match[1]!)
    .filter((prelude) => !prelude.trim().startsWith("@"))
    .flatMap(alternatives),
}))
/** The rules of all sheets, those inside utilities (`[&_p+p]:mt-2`) too, for which `is` holds. */
const inAnySheet = (is: (selector: string) => boolean) => [
  ...sheets.flatMap(({ file, selectors }) => selectors.filter(is).map((selector) => `${file}: ${selector.trim()}`)),
  ...[...css.matchAll(/\[&([^\s;]+)\]:/g)].map((match) => `.a${match[1]!.replaceAll("_", " ")}`).filter(is),
]

/** Splits a selector into its compounds, brackets kept whole. */
function compounds(selector: string): string[] {
  const parts = [""]
  let depth = 0
  for (const char of selector.replace(/\s*([>+~])\s*/g, "$1").trim()) {
    if ("([".includes(char)) depth++
    if (")]".includes(char)) depth--
    if (depth === 0 && /[\s>+~]/.test(char)) parts.push("")
    else parts[parts.length - 1] += char
  }
  return parts
}

/** Splits at the commas that are not inside brackets. */
function alternatives(list: string): string[] {
  const parts = [""]
  let depth = 0
  for (const char of list) {
    if ("([".includes(char)) depth++
    if (")]".includes(char)) depth--
    if (depth === 0 && char === ",") parts.push("")
    else parts[parts.length - 1] += char
  }
  return parts
}

function reachesFar(selector: string): boolean {
  const parts = compounds(selector)
  const subject = parts.pop() ?? ""
  return parts.some((part) => part.includes(":has(")) && subject.includes("[data-slot") && !/\.[a-z]/.test(subject)
}

/** `* + *`: an element without a name styled by a sibling without a name. */
function reachesEverybody(selector: string): boolean {
  const parts = selector.replace(/::?(before|after)\b/g, "").trim()
  return /(^|[\s>+~])\*\s*[+~]\s*\*?$/.test(parts)
}

/** `p + p`: two siblings, the first told only by its tag or its state, the second without a class. */
function takesAnySibling(selector: string): boolean {
  const parts = selector.replace(/\s*([>+~])\s*/g, "$1").trim().split(/(?<![([][^)\]]*)([\s>+~])/)
  const named = (part: string) => /[.#[]/.test(part.replace(/:(not|has)\((?:[^()]|\([^()]*\))*\)/g, ""))
  const subject = parts.at(-1)!
  return !/\.[a-z]/i.test(subject) && parts.some((part, i) => /^[+~]$/.test(part) && !named(parts[i - 1]!))
}

/** `[data-slot="a"] + [data-slot="b"]`: the later sibling told only by its slot, whatever comes before. */
const SLOT_BESIDE_SLOT = /\[data-slot[^\]]*\](?::[\w-]+(?:\([^)]*\))?)*[\s_]*[~+][\s_]*\[data-slot[^\]]*\](?![.[])/
function takesEverySlot(selector: string): boolean {
  return SLOT_BESIDE_SLOT.test(selector.replace(/:has\((?:[^()]|\([^()]*\))*\)/g, ""))
}

/** `ul:has(+ .a) > li`: what is inside an element told by the sibling after it, by its tag alone. */
function takesEveryTag(selector: string): boolean {
  const parts = compounds(selector.replace(/::?(before|after)\b/g, ""))
  const subject = parts.pop() ?? ""
  return parts.some((part) => /:has\([+~]/.test(part)) && !/[.[]/.test(subject)
}

describe("rules that look at a sibling", () => {
  // The browser finds the later sibling through the attribute's name. Each table or code block that
  // joined a long reply, itself a slot, had every slot in the reply styled again: 160,000 elements
  // for one pull of the scrollbar through it, 13,000 without these rules.
  it("give the later one more than its slot", () => {
    expect(takesEverySlot('.a > [data-slot="b"] + [data-slot="c"]')).toBe(true)
    expect(takesEverySlot('.a :where([data-slot="b"] + [data-slot="b"])')).toBe(true)
    expect(takesEverySlot('.a > [data-slot="b"]:is([data-x="1"], [data-x="2"]) ~ [data-slot="c"]')).toBe(true)
    expect(takesEverySlot("[&>[data-slot]~[data-slot]]:border-0")).toBe(true)
    expect(takesEverySlot('.a > [data-slot="b"] ~ .c')).toBe(false)
    expect(takesEverySlot('.a > [data-slot="b"]:has(+ [data-slot="c"])')).toBe(false)
    expect(inAnySheet(takesEverySlot)).toEqual([])
    const written = globSync("kit/src/{components/*.tsx,styles/layout.css}", { cwd: packages })
    expect(written.length).toBeGreaterThan(50)
    expect(written.filter((file) => takesEverySlot(readFileSync(packages + file, "utf8")))).toEqual([])
  })

  it("name what they style inside the earlier one", () => {
    expect(takesEveryTag(".a > ul:has(+ .b) > li:last-child::after")).toBe(true)
    expect(takesEveryTag(".a > p:has(+ .b)")).toBe(false)
    expect(inAnySheet(takesEveryTag)).toEqual([])
  })

  // The browser keeps one list for all rules whose first sibling has no class, id or attribute, and
  // goes through it for whatever is added anywhere: one element put first into the body had 700
  // others styled again, one message put first into a conversation 350.
  it("name the first one, or give what they style a class", () => {
    expect(takesAnySibling(".a p + p")).toBe(true)
    expect(takesAnySibling('.a > :is(ul, ol) + [data-slot="b"]')).toBe(true)
    expect(takesAnySibling(".a > button:hover ~ span")).toBe(true)
    expect(takesAnySibling('.a > :is(ul, ol) + .b[data-slot="b"]')).toBe(false)
    expect(takesAnySibling(".a > .b + p")).toBe(false)
    expect(takesAnySibling(".a p:not(:first-child)")).toBe(false)
    expect(sheets.length).toBeGreaterThan(20)
    expect(inAnySheet(takesAnySibling)).toEqual([])
  })

  // Any element is such a sibling, anywhere: with one rule of this kind, taking a page out of the
  // page area restyled the whole conversation beside it (some 1,500 elements, 10 ms).
  it("name one of the two", () => {
    expect(reachesEverybody(".a > * + *::before")).toBe(true)
    expect(reachesEverybody(".a > * ~ *")).toBe(true)
    expect(reachesEverybody(".a > .b + *")).toBe(false)
    expect(reachesEverybody(".a > :not(:first-child)::before")).toBe(false)
    const preludes = [...css.matchAll(/([^{};]+)\{/g)].map((match) => match[1]!).filter((prelude) => !prelude.trim().startsWith("@"))
    expect(preludes.flatMap(alternatives).filter(reachesEverybody)).toEqual([])
  })
})

/** `.a tr:last-child > *`: whatever is inside an element told only by its place among its siblings. */
function reachesWithin(selector: string): boolean {
  const parts = compounds(selector.replace(/::?(before|after)\b/g, ""))
  const subject = parts.pop() ?? ""
  return /^(\*|:(where|is)\(\*\))?(:not\([^)]*\))*$/.test(subject) && parts.some((part) => /:(first|last|only|nth)-/.test(part))
}

describe("rules that look at an element's place", () => {
  // The browser keeps one list for `:last-child`, whoever the rule means. With `*` as what is styled,
  // every element that becomes a last child, or stops being one, has all that is in it styled again:
  // a whole conversation (681 elements, 3 to 7 ms) for an empty element put beside its page.
  it("name what they style inside it", () => {
    expect(reachesWithin(".a tr:last-child > *")).toBe(true)
    expect(reachesWithin(".a > :first-child *::before")).toBe(true)
    expect(reachesWithin(".a tr:last-child > :where(*)")).toBe(true)
    expect(reachesWithin(".a tr:last-child > :not(caption)")).toBe(true)
    expect(reachesWithin(".a tr:last-child > :where(td, th)")).toBe(false)
    expect(reachesWithin(".a > *:last-child")).toBe(false)
    expect(inAnySheet(reachesWithin)).toEqual([])
    // As utilities: `last:[&>*]:p-0`, `[&>tr:last-child]:[&_*]:p-0`.
    const utilities = [...css.matchAll(/@apply ([^;]+);/g)].flatMap((match) => match[1]!.split(/\s+/))
    expect(utilities.filter((utility) => /(^|:)(first|last|only|odd|even|nth-[^:]+|\[&[^\]]*-child[^\]]*\]):\[&[>_]\*\]:/.test(utility))).toEqual([])
  })
})

describe("rules that look inside an element", () => {
  // Tailwind writes `*:p-0` as `:is(.\\*\\:p-0 > *)`: a rule that names nothing, tried on every element, three
  // times as dear as `[&>*]:p-0`. The style lint says it for the sheets, this for the parts' own classes.
  it("write [&>*]: and [&_*]:, not *: and **:", () => {
    const layout = readFileSync(packages + "kit/src/styles/layout.css", "utf8")
    expect(layout.match(/inline\("(?:[^"]*:)?\*\*?:[^"]*"\)/g) ?? []).toEqual([])
  })

  // `group-data-open/x:` becomes `.y:is(.group\\/x[data-open] *)`: whatever opens or closes, a dialog too, then
  // has all it holds styled anew. `in-data-panel-open:` and `in-[…[data-open]]:` name the part instead.
  it("ask for an open parent with in-, not with group-data-open", () => {
    const layout = readFileSync(packages + "kit/src/styles/layout.css", "utf8")
    expect((css + layout).match(/group-(?:not-)?data-(?:open|closed)\b[^\s"]*/g) ?? []).toEqual([])
  })

  it("tells the two forms apart", () => {
    expect(reachesFar('.a:has(> input:disabled) > :is([data-slot="b"], [data-slot="c"])')).toBe(true)
    expect(reachesFar(".a:has(> input:disabled) > :is(.b, .c)")).toBe(false)
    expect(reachesFar('.a > [data-slot="b"]:has(+ input)')).toBe(false)
  })

  it("name the part they style by its class", () => {
    const preludes = [...css.matchAll(/([^{};]+)\{/g)].map((match) => match[1]!).filter((prelude) => !prelude.trim().startsWith("@"))
    expect(preludes.length).toBeGreaterThan(500)
    expect(preludes.flatMap(alternatives).filter(reachesFar)).toEqual([])
  })

  it("do so in utilities as well", () => {
    const utilities = [...css.matchAll(/@apply ([^;]+);/g)].flatMap((match) => match[1]!.split(/\s+/))
    expect(utilities.filter((utility) => /^(\S+:)?has-\S+:\[&[>_+~]\[data-slot/.test(utility))).toEqual([])
  })
})

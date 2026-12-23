/**
 * After a `:has()`, a part named only by its slot (`.a:has(…) > [data-slot="b"]`) is found through
 * the attribute's name: the browser then restyles every element that has a data-slot, in a long
 * conversation thousands, each time anything there is added or removed. Name the part by its class.
 */
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const css = readFileSync(new URL("../src/styles/style-penguin.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")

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

describe("rules that look at a sibling", () => {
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

describe("rules that look inside an element", () => {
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

// @vitest-environment jsdom
/**
 * `paintFind`: several searches paint one page.
 *
 * - Given a search, its hits are painted and the current one apart.
 * - Given two searches, clearing one leaves what the other painted.
 * - Given a page with no CSS Custom Highlight API, nothing throws.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { paintFind } from "../src/lib/find-paint"

let registry: Map<string, Set<Range>>

beforeEach(() => {
  registry = new Map()
  vi.stubGlobal("Highlight", Set)
  vi.stubGlobal("CSS", { highlights: registry })
  document.body.textContent = "one two one two"
})
afterEach(() => {
  vi.unstubAllGlobals()
})

function range(start: number): Range {
  const hit = document.createRange()
  hit.setStart(document.body.firstChild!, start)
  hit.setEnd(document.body.firstChild!, start + 3)
  return hit
}
const names = (name: string) => [...(registry.get(name) ?? [])].map((hit) => hit.startOffset)

it("paints the hits, the current one apart", () => {
  const owner = {}
  paintFind(owner, [range(0), range(8)], 1)
  expect(names("pk-find")).toEqual([0])
  expect(names("pk-find-current")).toEqual([8])
  paintFind(owner, [range(0), range(8)], -1)
  expect(names("pk-find")).toEqual([0, 8])
  expect(registry.has("pk-find-current")).toBe(false)
  paintFind(owner, [], -1)
  expect(registry.size).toBe(0)
})

it("leaves what another search painted", () => {
  const page = {}
  const document_ = {}
  paintFind(page, [range(0)], 0)
  paintFind(document_, [range(4), range(12)], 0)
  expect(names("pk-find-current")).toEqual([0, 4])
  paintFind(page, [], -1)
  expect(names("pk-find-current")).toEqual([4])
  expect(names("pk-find")).toEqual([12])
  paintFind(document_, [], -1)
})

it("paints nothing without the highlight API", () => {
  vi.stubGlobal("CSS", {})
  expect(() => paintFind({}, [range(0)], 0)).not.toThrow()
})

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { middleCut, splitTail, Truncate } from "../src/components/truncate"

// A middle cut keeps what tells two items apart: the last path segment, or the end of an ID.
describe("splitTail", () => {
  it("keeps the last path segment", () => {
    expect(splitTail("packages/kit/src/components/button.tsx", undefined)).toEqual(["packages/kit/src/components", "/button.tsx"])
    expect(splitTail("C:\\Users\\me\\notes.md", undefined)).toEqual(["C:\\Users\\me", "\\notes.md"])
  })
  it("keeps the segment before a trailing separator", () => {
    expect(splitTail("src/components/", undefined)).toEqual(["src", "/components/"])
  })
  it("keeps the last 6 characters of a string with no separator", () => {
    expect(splitTail("sess_01HZX8M4Q2K9", undefined)).toEqual(["sess_01HZX8", "M4Q2K9"])
  })
  it("takes a number of characters", () => {
    expect(splitTail("a1b2c3d4", 3)).toEqual(["a1b2c", "3d4"])
  })
})

describe("Truncate", () => {
  it("keeps the whole text in the DOM and adds no title before it is measured", () => {
    const html = renderToStaticMarkup(<Truncate position="middle">packages/kit/src/button.tsx</Truncate>)
    expect(html).toContain(">packages/kit/src</span>")
    expect(html).toContain(">/button.tsx</bdi>")
    expect(html).not.toContain("title=")
  })
  it("cuts at the end by default, in one part", () => {
    const html = renderToStaticMarkup(<Truncate>Refactor the auth module</Truncate>)
    expect(html).toContain('data-position="end"')
    expect(html.match(/data-truncate-part/g)).toHaveLength(1)
  })
  it("keeps a caller's title", () => {
    expect(renderToStaticMarkup(<Truncate title="Full">Short</Truncate>)).toContain('title="Full"')
  })
})

// d2 K1-02: at every width a middle cut shows the whole text, or an ellipsis and the end of the
// text: never a head letter without its ellipsis, never a tail cut at its end.
describe("middleCut", () => {
  // 'src/auth/refresh.test.ts': head 'src/auth' 56px, tail '/refresh.test.ts' 125px, the first
  // three head characters 21px, the ellipsis 8px (13px mono).
  const parts = { head: 56, tail: 125, minHead: 21 + 8, dots: 8 }
  it("walks the four states from full width down to 0", () => {
    const seen: string[] = []
    for (let room = 181; room >= 0; room--) {
      const mode = middleCut(room, parts)
      if (seen.at(-1) !== mode) seen.push(mode)
      if (mode === "none") expect(room).toBeGreaterThanOrEqual(180.5)
      if (mode === "head") expect(room - parts.tail).toBeGreaterThanOrEqual(parts.minHead)
      if (mode === "collapsed") {
        expect(room - parts.tail).toBeLessThan(parts.minHead)
        expect(room - parts.tail).toBeGreaterThanOrEqual(parts.dots)
      }
      if (mode === "tail") expect(room - parts.tail).toBeLessThan(parts.dots)
    }
    expect(seen).toEqual(["none", "head", "collapsed", "tail"])
  })
  it("never cuts the head below its first characters plus the ellipsis", () => {
    expect(middleCut(125 + 28, parts)).toBe("collapsed")
    expect(middleCut(125 + 29, parts)).toBe("head")
    expect(middleCut(125 + 7, parts)).toBe("tail")
  })
})

// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { middleCut, splitTail, Truncate } from "../src/components/truncate"

// A middle cut keeps what tells two items apart: the last path segment, or the end of an ID.
describe("splitTail", () => {
  it("keeps the last path segment", () => {
    expect(splitTail("packages/kit/src/components/button.tsx", undefined)).toEqual(["packages/kit/src/components", "/button.tsx"])
    expect(splitTail("C:\\Users\\me\\notes.md", undefined)).toEqual(["C:\\Users\\me", "\\notes.md"])
  })
})

describe("Truncate", () => {
  it("keeps the whole text in the DOM and adds no title before it is measured", () => {
    const html = renderToStaticMarkup(<Truncate position="middle">packages/kit/src/button.tsx</Truncate>)
    expect(html).toContain(">packages/kit/src</span>")
    // A path's last segment is kept in three parts, so a stem cut can keep the extension.
    expect(html).toContain('<span data-truncate-name-part="sep">/</span><span data-truncate-name-part="stem">button</span><span data-truncate-name-part="end">.tsx</span>')
    expect(html).not.toContain("title=")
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
})

describe("middleCut for a path", () => {
  // 'docs/release-notes.md': head 'docs' 34px, tail '/release-notes.md' 117px, ellipsis 8px.
  const parts = { head: 34, tail: 117, minHead: 0, dots: 8, path: true }
  it("has exactly three states: whole, …/name, then the stem cut", () => {
    const seen: string[] = []
    for (let room = 160; room >= 0; room--) {
      const mode = middleCut(room, parts)
      if (seen.at(-1) !== mode) seen.push(mode)
    }
    expect(seen).toEqual(["none", "collapsed", "stem"])
  })
})

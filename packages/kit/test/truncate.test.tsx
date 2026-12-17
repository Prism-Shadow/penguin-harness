// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import { middleCut, splitName, splitTail, Truncate } from "../src/components/truncate"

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
    // A path's last segment is kept in three parts, so a stem cut can keep the extension.
    expect(html).toContain('<span data-truncate-name-part="sep">/</span><span data-truncate-name-part="stem">button</span><span data-truncate-name-part="end">.tsx</span>')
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

// d3 K1-01: one rule for a path, two cut shapes and one last resort.
describe("splitName", () => {
  it("keeps the extension as the end a stem cut keeps", () => {
    expect(splitName("/windows-program-directory.nsh")).toEqual({ sep: "/", stem: "windows-program-directory", end: ".nsh" })
    expect(splitName("/Field.test.tsx")).toEqual({ sep: "/", stem: "Field.test", end: ".tsx" })
  })
  it("has no end for a dotfile, a long extension or none", () => {
    expect(splitName("/.env")).toEqual({ sep: "/", stem: ".env", end: "" })
    expect(splitName("/Makefile")).toEqual({ sep: "/", stem: "Makefile", end: "" })
    expect(splitName("/notes.markdownfile")).toEqual({ sep: "/", stem: "notes.markdownfile", end: "" })
  })
  it("keeps a trailing separator as the end", () => {
    expect(splitName("/components/")).toEqual({ sep: "/", stem: "components", end: "/" })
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
  it("shows the whole path when it fits, …/name until the name alone is short of room", () => {
    expect(middleCut(151, parts)).toBe("none")
    expect(middleCut(150, parts)).toBe("collapsed")
    expect(middleCut(125, parts)).toBe("collapsed")
    expect(middleCut(124, parts)).toBe("stem")
  })
  it("never cuts a path's head in part", () => {
    for (let room = 0; room <= 160; room++) expect(middleCut(room, parts)).not.toBe("head")
  })
  it("keeps the head mode for an ID with no separator", () => {
    const id = { head: 80, tail: 48, minHead: 29, dots: 8 }
    expect(middleCut(128, id)).toBe("none")
    expect(middleCut(100, id)).toBe("head")
    expect(middleCut(60, id)).toBe("collapsed")
    expect(middleCut(40, id)).toBe("tail")
  })
})

describe("Truncate measures again when its row widens", () => {
  const widths = { room: 0 }
  afterEach(() => vi.restoreAllMocks())

  it("goes from the stem cut through …/name back to the whole path", () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const observers: (() => void)[] = []
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          observers.push(callback)
        }
        observe() {}
        disconnect() {}
      }
    )
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () => ({ font: "", measureText: () => ({ width: 8 }) }) as unknown as CanvasRenderingContext2D
    )
    const real = window.getComputedStyle
    vi.spyOn(window, "getComputedStyle").mockImplementation((el) => {
      const style = real(el)
      return new Proxy(style, { get: (t, k) => (k === "font" ? "13px mono" : Reflect.get(t, k)) })
    })
    vi.spyOn(Element.prototype, "getClientRects").mockImplementation(() => [{}] as unknown as DOMRectList)
    const part = (el: Element) => (el as HTMLElement).dataset?.truncatePart
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return part(this) === "head" ? 34 : part(this) === "tail" ? 117 : 0
    })
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.dataset.slot === "truncate" ? widths.room : 0
    })

    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    widths.room = 100
    act(() => root.render(<Truncate position="middle">docs/release-notes.md</Truncate>))
    const el = host.querySelector<HTMLElement>("[data-slot=truncate]")!
    expect(el.dataset.cut).toBe("stem")
    expect(el.dataset.keep).toBe("125")
    // The separator leaves the line: never a bare '/name'.
    expect(el.querySelector<HTMLElement>("[data-truncate-name-part=sep]")!.style.clipPath).toBe("inset(50%)")
    // The spacer keeps claiming the head's width, so the box follows the room.
    expect(el.querySelector<HTMLElement>("[data-truncate-spacer]")!.style.display).toBe("block")

    widths.room = 130
    act(() => observers.forEach((update) => update()))
    expect(el.dataset.cut).toBe("collapsed")
    expect(el.querySelector("[data-truncate-ellipsis]")).not.toBeNull()
    expect(el.querySelector<HTMLElement>("[data-truncate-name-part=sep]")!.style.clipPath).toBe("")

    widths.room = 400
    act(() => observers.forEach((update) => update()))
    expect(el.dataset.cut).toBe("none")
    expect(el.querySelector("[data-truncate-ellipsis]")).toBeNull()
    expect(el.querySelector<HTMLElement>("[data-truncate-part=head]")!.style.position).toBe("")
    expect(el.querySelector<HTMLElement>("[data-truncate-spacer]")!.style.display).toBe("none")
    expect(el.hasAttribute("title")).toBe(false)
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })
})

// @vitest-environment jsdom
/**
 * What Markdown draws later than its text stands where it stays (MarkdownImage, Mermaid,
 * markdownAhead).
 *
 * - Given a picture nobody has seen, alone in the paragraph of a steady text, it is drawn in a room
 *   of its own for as long as it is on the screen, and at its size once it is off it. Drawn again, it
 *   has its size before it arrives. One that can't be loaded has no room the next time.
 * - Given a diagram nobody has seen in a steady text, it has a room in the same way. In a reply that
 *   streamed, and in any other text, both take their size at once.
 * - Given a text whose pictures and diagrams are fetched ahead, both stand in its first frame, and
 *   nothing of it is missing any more. A diagram that does not parse says so in the first frame.
 * - Given pictures and diagrams in code, nothing is fetched for them.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Markdown, markdownAhead } from "../src/components/markdown"

vi.mock("mermaid", () => ({
  default: {
    initialize: () => {},
    render: async (_id: string, source: string) => {
      if (source.includes("broken")) throw new Error("Parse error on line 1:")
      return { svg: `<svg data-drawn="${source}"></svg>` }
    },
  },
}))

let roots: { root: Root; host: HTMLElement }[] = []
let onScreen = true
const observers = new Set<Observer>()
class Observer {
  private readonly elements = new Set<Element>()
  constructor(private readonly told: (entries: { target: Element; isIntersecting: boolean }[]) => void) {
    observers.add(this)
  }
  tell(elements: Iterable<Element> = this.elements) {
    const entries = [...elements].map((target) => ({ target, isIntersecting: onScreen }))
    if (entries.length > 0) this.told(entries)
  }
  observe(element: Element) {
    this.elements.add(element)
    queueMicrotask(() => this.tell(this.elements.has(element) ? [element] : []))
  }
  unobserve(element: Element) {
    this.elements.delete(element)
  }
  disconnect() {
    this.elements.clear()
  }
}
/** Puts every observed element on the screen or off it. */
const show = (now: boolean) => {
  onScreen = now
  observers.forEach((observer) => observer.tell())
}
/** The pictures asked for ahead, and what answers them. */
let asked: { src: string; onload: () => void; onerror: () => void }[] = []

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  asked = []
  onScreen = true
  vi.stubGlobal("IntersectionObserver", Observer)
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = 640
      naturalHeight = 360
      onload = () => {}
      onerror = () => {}
      src = ""
      constructor() {
        asked.push(this)
      }
    }
  )
})
afterEach(async () => {
  await act(async () => roots.forEach(({ root }) => root.unmount()))
  roots.forEach(({ host }) => host.remove())
  roots = []
  vi.unstubAllGlobals()
})

/** The first frame of this text in a page of its own: a steady one, unless told otherwise. */
function draw(source: string, props: { steady?: boolean; streaming?: boolean } = { steady: true }) {
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  roots.push({ root, host })
  act(() => root.render(<Markdown {...props}>{source}</Markdown>))
  return host
}
const picture = (host: HTMLElement) => host.querySelector("img")!
const room = (host: HTMLElement) => ({
  room: picture(host).dataset.room,
  size: [picture(host).getAttribute("width"), picture(host).getAttribute("height")],
})
const arrives = (host: HTMLElement, width: number, height: number) =>
  act(async () => {
    Object.defineProperties(picture(host), { naturalWidth: { value: width }, naturalHeight: { value: height } })
    picture(host).dispatchEvent(new Event("load"))
  })

describe("a picture nobody has seen", () => {
  it("keeps its room while it is on the screen and takes its size once it is off it", async () => {
    const host = draw("Before\n\n![A chart](/a/chart.png)\n\nAfter")
    expect(picture(host).closest("p")!.dataset.picture).toBe("true")
    expect(room(host)).toEqual({ room: "empty", size: [null, null] })
    await arrives(host, 900, 300)
    expect(room(host)).toEqual({ room: "filled", size: [null, null] })
    await act(async () => show(false))
    expect(room(host)).toEqual({ room: undefined, size: ["900", "300"] })
  })

  it("has its size from the first frame when it is drawn again", async () => {
    await arrives(draw("![A chart](/a/again.png)"), 900, 300)
    expect(room(draw("![The same](/a/again.png)"))).toEqual({ room: undefined, size: ["900", "300"] })
  })

  it("has no room the next time when it can't be loaded", async () => {
    const host = draw("![Gone](/a/gone.png)")
    await act(async () => void picture(host).dispatchEvent(new Event("error")))
    expect(room(host).room).toBe("filled")
    expect(room(draw("![Gone](/a/gone.png)"))).toEqual({ room: undefined, size: [null, null] })
  })

  it("takes its size at once in a text that is not steady", async () => {
    const host = draw("![A chart](/a/page.png)", {})
    expect(room(host).room).toBeUndefined()
    await arrives(host, 900, 300)
    expect(room(host)).toEqual({ room: undefined, size: ["900", "300"] })
  })

  it("stays in its line among words", () => {
    expect(picture(draw("The badge ![ok](/a/badge.png) says so")).closest("p")!.dataset.picture).toBeUndefined()
  })
})

describe("a diagram nobody has seen", () => {
  const diagram = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-slot=mermaid]")!
  const drawn = async (host: HTMLElement) => {
    while (diagram(host).dataset.state !== "ready") await act(() => new Promise((r) => requestAnimationFrame(r)))
  }
  const later = (name: string) => `Before\n\n\`\`\`mermaid\n${name}\n\`\`\`\n\nAfter`

  it("keeps the room it had while it is on the screen", async () => {
    const host = draw(later("room"))
    expect(diagram(host).dataset.state).toBe("loading")
    await drawn(host)
    expect(diagram(host).dataset.room).toBe("true")
    await act(async () => show(false))
    expect(diagram(host).dataset.room).toBeUndefined()
  })

  it("takes its size at once in a reply that streamed, and in a text that is not steady", async () => {
    const streamed = draw("Before", { steady: true, streaming: true })
    act(() => roots.at(-1)!.root.render(<Markdown steady>{later("streamed")}</Markdown>))
    const page = draw(later("page"), {})
    for (const host of [streamed, page]) {
      await drawn(host)
      expect(diagram(host).dataset.room).toBeUndefined()
    }
  })
})

/** Fetches what is missing of the text; answers how much that was. */
const fetchAhead = (source: string) =>
  Promise.all(markdownAhead(source).map((fetch) => fetch())).then((all) => all.length)

describe("a text fetched ahead", () => {
  it("has its pictures and diagrams in the first frame", async () => {
    const source = "![图](/b/图表.png)\n\n```mermaid\nflowchart LR\n```"
    const fetched = fetchAhead(source)
    expect(asked.map((p) => p.src)).toEqual(["/b/图表.png"])
    asked[0]!.onload()
    expect(await fetched).toBe(2)
    expect(await fetchAhead(source)).toBe(0)
    const host = draw(source)
    expect(room(host)).toEqual({ room: undefined, size: ["640", "360"] })
    expect(host.querySelector("[data-drawn='flowchart LR']")).not.toBeNull()
  })

  it("says in the first frame that a diagram does not parse", async () => {
    const source = "```mermaid\nbroken\n```"
    expect(await fetchAhead(source)).toBe(1)
    expect(await fetchAhead(source)).toBe(0)
    expect(draw(source).textContent).toContain("Parse error on line 1")
  })

  it("does not wait for a picture that can't be loaded", async () => {
    const source = "![Gone](/b/gone.png)"
    const fetched = fetchAhead(source)
    asked[0]!.onerror()
    await fetched
    expect(await fetchAhead(source)).toBe(0)
  })

  it("leaves pictures and diagrams in code alone", async () => {
    const code = "Write `![A](/c/a.png)`:\n\n```md\n![B](/c/b.png)\n```\n\n~~~~\n```mermaid\nx\n```\n~~~~"
    expect(await fetchAhead(code)).toBe(0)
  })
})

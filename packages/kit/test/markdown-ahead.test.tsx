// @vitest-environment jsdom
/**
 * What Markdown draws later than its text has its full size from the first frame it can
 * (MarkdownImage, Mermaid, markdownAhead).
 *
 * - Given a picture that was loaded before, it has its size before it arrives. One that can't be
 *   loaded has none. One with proportions only is as wide as there is room, in any window.
 * - Given a text whose pictures and diagrams are fetched ahead, both stand in its first frame, and
 *   nothing of it is missing any more; also when the text was drawn, hidden, before they came. A
 *   diagram that does not parse says so in the first frame.
 * - Given pictures and diagrams in code, nothing is fetched for them.
 */
import { act, Activity, type ReactNode } from "react"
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
/** The pictures asked for ahead, and what answers them. */
let asked: HTMLImageElement[] = []

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  asked = []
  vi.stubGlobal("Image", function () {
    asked.push(document.createElement("img"))
    return asked.at(-1)
  })
})
afterEach(async () => {
  await act(async () => roots.forEach(({ root }) => root.unmount()))
  roots.forEach(({ host }) => host.remove())
  roots = []
  vi.unstubAllGlobals()
})

/** The first frame of this in a page of its own. */
function draw(content: ReactNode) {
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  roots.push({ root, host })
  act(() => root.render(typeof content === "string" ? <Markdown>{content}</Markdown> : content))
  return host
}
const picture = (host: HTMLElement) => host.querySelector("img")!
const size = (host: HTMLElement) => [picture(host).getAttribute("width"), picture(host).getAttribute("height")]
/** The picture is there: how large it says it is, and how wide it is drawn. */
const arrives = (img: HTMLImageElement, natural: [number, number], drawn = natural[0]) =>
  act(async () => {
    Object.defineProperties(img, {
      naturalWidth: { value: natural[0] },
      naturalHeight: { value: natural[1] },
      offsetWidth: { value: drawn },
    })
    img.dispatchEvent(new Event("load"))
  })

describe("a picture drawn again", () => {
  it("has its own size from the first frame, however small it was drawn", async () => {
    await arrives(picture(draw("![A chart](/a/again.png)")), [900, 300], 600)
    expect(size(draw("![The same](/a/again.png)"))).toEqual(["900", "300"])
  })

  it("fills the room in its proportions when it has nothing else", async () => {
    // Said of an SVG that has only a `viewBox`.
    await arrives(picture(draw("![A plan](/a/plan.svg)")), [300, 100], 406)
    const again = draw("![The same](/a/plan.svg)")
    expect(size(again)).toEqual([null, null])
    expect(picture(again).style).toMatchObject({ width: "100%", aspectRatio: "300 / 100" })
  })

  it("has no size when it can't be loaded", async () => {
    const host = draw("![Gone](/a/gone.png)")
    await act(async () => void picture(host).dispatchEvent(new Event("error")))
    expect(size(draw("![Gone](/a/gone.png)"))).toEqual([null, null])
  })
})

/** Fetches what is missing of the text; answers how much that was. */
const fetchAhead = (source: string) =>
  Promise.all(markdownAhead(source).map((fetch) => fetch())).then((all) => all.length)

describe("a text fetched ahead", () => {
  it("has its pictures and diagrams in the first frame", async () => {
    const source = "![图](/b/图表.png)\n\n```mermaid\nflowchart LR\n```"
    const fetched = fetchAhead(source)
    expect(asked.map((p) => p.getAttribute("src"))).toEqual(["/b/图表.png"])
    await arrives(asked[0]!, [640, 360])
    expect(await fetched).toBe(2)
    expect(await fetchAhead(source)).toBe(0)
    const host = draw(source)
    expect(size(host)).toEqual(["640", "360"])
    expect(host.querySelector("[data-drawn='flowchart LR']")).not.toBeNull()
  })

  it("has them as soon as it is shown when it was drawn hidden before they came", async () => {
    const source = "![Hidden](/b/hidden.png)\n\n```mermaid\nhidden\n```"
    const text = <Markdown>{source}</Markdown>
    const page = (mode: "hidden" | "visible") => <Activity mode={mode}>{text}</Activity>
    const host = draw(page("hidden"))
    const fetched = fetchAhead(source)
    await arrives(asked[0]!, [640, 360])
    await fetched
    act(() => roots.at(-1)!.root.render(page("visible")))
    expect(size(host)).toEqual(["640", "360"])
    expect(host.querySelector("[data-drawn='hidden']")).not.toBeNull()
  })

  it("tells a picture that has only proportions from one of the size the browser makes up", async () => {
    const source = "![A plan](/b/plan.svg)\n\n![A photo](/b/photo.png)"
    const fetched = fetchAhead(source)
    await arrives(asked[0]!, [300, 150], 1000)
    await arrives(asked[1]!, [300, 150])
    await fetched
    const [plan, photo] = draw(source).querySelectorAll("img")
    expect(plan!.style).toMatchObject({ width: "100%", aspectRatio: "300 / 150" })
    expect([photo!.getAttribute("width"), photo!.style.width]).toEqual(["300", ""])
    expect(document.body.contains(asked[0]!)).toBe(false)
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
    asked[0]!.dispatchEvent(new Event("error"))
    await fetched
    expect(await fetchAhead(source)).toBe(0)
  })

  it("leaves pictures and diagrams in code alone", async () => {
    const code = "Write `![A](/c/a.png)`:\n\n```md\n![B](/c/b.png)\n```\n\n~~~~\n```mermaid\nx\n```\n~~~~"
    expect(await fetchAhead(code)).toBe(0)
  })
})

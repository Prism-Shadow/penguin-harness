// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { Button } from "../src/components/button"
import {
  PromptInput,
  PromptInputBody,
  PromptInputDetails,
  PromptInputDock,
  PromptInputExpand,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  usePromptInput,
} from "../src/components/prompt-input"

// The message box's layouts (DESIGN.md §Motion, §Shape): one line, the text over a row of
// controls, the box for long writing. What is in it decides between the first two. Widths, and the
// row's steps as it narrows, need a page that lays out: packages/web/e2e/composer-widths.spec.mjs.

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function show(node: React.ReactNode) {
  if (!host) {
    host = document.createElement("div")
    document.body.append(host)
    root = createRoot(host)
  }
  act(() => root!.render(node))
  return host
}

const form = () => host!.querySelector("form")!
const text = () => host!.querySelector("textarea")!
const expand = () => host!.querySelector<HTMLButtonElement>('[data-slot="prompt-input-expand"]')!

function type(value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
  act(() => {
    set.call(text(), value)
    text().dispatchEvent(new Event("input", { bubbles: true }))
  })
}

function Composer({
  file = false,
  list = false,
  onSubmit = () => {},
}: {
  file?: boolean
  list?: boolean
  onSubmit?: () => void
}) {
  return (
    <div data-prompt-input-room="">
      <PromptInputDock>
        <PromptInput variant="raised" inline onSubmit={onSubmit}>
          <PromptInputHeader>
            {file && <span>notes.md</span>}
            {list && <div data-slot="command-list" />}
          </PromptInputHeader>
          <PromptInputBody>
            <PromptInputTextarea hints={["Type a message, / for commands", "Message"]} />
          </PromptInputBody>
          <PromptInputFooter>
            <PromptInputSubmit />
          </PromptInputFooter>
          <PromptInputExpand />
        </PromptInput>
        <PromptInputDetails>
          <Button variant="ghost">
            <span data-leave="1">Docs Expert</span>
          </Button>
        </PromptInputDetails>
      </PromptInputDock>
    </div>
  )
}

describe("the message box's layouts", () => {
  it("is one line until the text has a second line or something is staged", () => {
    show(<Composer />)
    expect(form().hasAttribute("data-inline")).toBe(true)
    type("one")
    expect(form().hasAttribute("data-inline")).toBe(true)
    type("one\ntwo")
    expect(form().hasAttribute("data-inline")).toBe(false)
    type("one")
    expect(form().hasAttribute("data-inline")).toBe(true)
    show(<Composer file />)
    expect(form().hasAttribute("data-inline")).toBe(false)
    show(<Composer />)
    expect(form().hasAttribute("data-inline")).toBe(true)
  })

  it("keeps the text's element through every layout", () => {
    show(<Composer />)
    const before = text()
    type("one\ntwo")
    act(() => expand().click())
    show(<Composer file />)
    expect(text()).toBe(before)
  })

  it("expands by its button and names what the next press does", () => {
    show(<Composer />)
    expect(expand().getAttribute("aria-label")).toBe("Expand message box")
    act(() => expand().click())
    expect(form().hasAttribute("data-expanded")).toBe(true)
    expect(form().hasAttribute("data-inline")).toBe(false)
    expect(host!.querySelector('[data-slot="prompt-input-dock"]')!.hasAttribute("data-expanded")).toBe(true)
    expect(expand().getAttribute("aria-label")).toBe("Shrink message box")
    act(() => expand().click())
    expect(form().hasAttribute("data-expanded")).toBe(false)
    expect(form().hasAttribute("data-inline")).toBe(true)
  })

  it("folds back on Escape, not on one a menu took nor on one that ends a composition", () => {
    show(<Composer />)
    act(() => expand().click())
    const press = (init: KeyboardEventInit, taken = false) => {
      const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...init })
      if (taken) event.preventDefault()
      act(() => void text().dispatchEvent(event))
    }
    press({ isComposing: true })
    expect(form().hasAttribute("data-expanded")).toBe(true)
    press({}, true)
    expect(form().hasAttribute("data-expanded")).toBe(true)
    press({})
    expect(form().hasAttribute("data-expanded")).toBe(false)
  })

  it("folds back once the message is sent", async () => {
    const onSubmit = vi.fn()
    show(<Composer onSubmit={onSubmit} />)
    act(() => expand().click())
    type("one")
    await act(async () => form().requestSubmit())
    expect(onSubmit).toHaveBeenCalledOnce()
    expect(form().hasAttribute("data-expanded")).toBe(false)
  })
})

it("reads nothing of a page that goes together with the box", () => {
  show(
    <div data-prompt-input-room="">
      <div data-prompt-input-page="">
        <p>Text</p>
      </div>
      <PromptInputDock>
        <PromptInput>
          <PromptInputTextarea hints={["Message"]} />
        </PromptInput>
      </PromptInputDock>
    </div>
  )
  const read = vi.spyOn(Element.prototype, "getBoundingClientRect")
  act(() => root!.unmount())
  root = null
  expect(read).not.toHaveBeenCalled()
  read.mockRestore()
})

it("opens with a draft in one render, Send ready", () => {
  let drawn = 0
  const Counted = () => {
    usePromptInput()
    drawn++
    return null
  }
  show(
    <PromptInput defaultHasText>
      <PromptInputTextarea value="A draft" onChange={() => {}} />
      <PromptInputSubmit />
      <Counted />
    </PromptInput>
  )
  expect(host!.querySelector<HTMLButtonElement>('[data-slot="prompt-input-submit"]')!.disabled).toBe(false)
  expect(drawn).toBe(1)
})

describe("a list open over the text", () => {
  // jsdom lays nothing out: the heights a low window would give, the list's own by its limit.
  const heights = (room: number, beside: number, list: number) => {
    const height = (el: HTMLElement): number => {
      if (el.dataset.slot === "command-list") return Math.min(list, parseFloat(el.style.maxHeight) || Infinity)
      const inside = el.querySelector<HTMLElement>('[data-slot="command-list"]')
      return inside ? beside + height(inside) : 0
    }
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return height(this)
    })
    vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(function (this: Element) {
      return this.hasAttribute("data-prompt-input-room") ? room : 0
    })
  }
  const open = () => {
    show(<Composer />)
    show(<Composer list />)
    return host!.querySelector<HTMLElement>('[data-slot="command-list"]')!
  }

  afterEach(() => vi.restoreAllMocks())

  it("keeps its height where the room holds it", () => {
    heights(700, 110, 256)
    expect(open().offsetHeight).toBe(256)
  })

  it("takes what the text and the controls leave of a low room", () => {
    heights(300, 110, 256)
    expect(open().offsetHeight).toBe(190)
  })

  it("keeps a row to pick from in a room that is too low", () => {
    heights(120, 110, 256)
    expect(open().offsetHeight).toBe(72)
  })
})

describe("the details under the box", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it("are laid out once where all has room, and give way in the frame that narrows them", () => {
    const report: (() => void)[] = []
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          report.push(callback)
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    )
    // jsdom lays nothing out: every word that is there takes 100 px, the row 20 beside them.
    let room = 400
    let laidOut = 0
    const isRow = (el: Element) => (el as HTMLElement).dataset.slot === "prompt-input-details"
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      return isRow(this) ? room : 0
    })
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return isRow(this) ? 28 : 0
    })
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (!isRow(this)) return new DOMRect()
      laidOut++
      return new DOMRect(0, 0, 20 + 100 * this.querySelectorAll("[data-leave]:not([data-gone])").length, 28)
    })
    show(
      <PromptInputDetails>
        {["1", "2", "3"].map((step) => (
          <span key={step} data-leave={step}>
            Word
          </span>
        ))}
      </PromptInputDetails>
    )
    const gone = () => host!.querySelectorAll("[data-gone]").length
    const resize = (to: number) => {
      room = to
      report.forEach((callback) => callback())
    }
    resize(400)
    expect([laidOut, gone()]).toEqual([1, 0])
    resize(330)
    expect([laidOut, gone()]).toEqual([1, 0])
    // Before this report ends, so in the same frame.
    resize(230)
    expect([laidOut, gone()]).toEqual([5, 1])
    resize(130)
    expect([laidOut, gone()]).toEqual([5, 2])
    resize(400)
    expect([laidOut, gone()]).toEqual([5, 0])
  })

  it("are not laid out again for the guards a popup puts beside its trigger", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(400)
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(28)
    show(
      <PromptInputDetails>
        <span data-leave="1">Word</span>
      </PromptInputDetails>
    )
    const row = host!.querySelector<HTMLElement>('[data-slot="prompt-input-details"]')!
    const laidOut = vi.spyOn(row, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 120, 28))
    const guard = document.createElement("span")
    guard.setAttribute("data-base-ui-focus-guard", "")
    const owner = document.createElement("span")
    owner.setAttribute("aria-owns", "popup")
    row.append(guard, owner)
    await Promise.resolve()
    guard.remove()
    owner.remove()
    await Promise.resolve()
    expect(laidOut).toHaveBeenCalledTimes(0)
    row.firstElementChild!.textContent = "Longer word"
    await Promise.resolve()
    expect(laidOut).toHaveBeenCalledTimes(1)
    row.append(document.createElement("span"))
    await Promise.resolve()
    expect(laidOut).toHaveBeenCalledTimes(2)
  })
})

describe("a message that was not sent", () => {
  async function submit(answer: void | boolean | Promise<void | boolean>) {
    show(
      <PromptInput
        defaultFiles={[new File(["x"], "tide-table.txt", { type: "text/plain" })]}
        onSubmit={() => answer}
      >
        <Staged />
        <PromptInputBody>
          <PromptInputTextarea defaultValue="Add the tide table" />
        </PromptInputBody>
      </PromptInput>
    )
    await act(async () => form().requestSubmit())
    return { text: text().value, staged: host!.querySelector("output")!.textContent }
  }
  function Staged() {
    return <output>{usePromptInput().files.length}</output>
  }

  it.each([[false], [Promise.resolve(false)]])("keeps its text and its files", async (answer) => {
    expect(await submit(answer)).toEqual({ text: "Add the tide table", staged: "1" })
  })

  it.each([[undefined], [true], [Promise.resolve()]])("goes when it was sent", async (answer) => {
    expect(await submit(answer)).toEqual({ text: "", staged: "0" })
  })
})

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

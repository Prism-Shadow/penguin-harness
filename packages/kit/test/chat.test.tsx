// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  Confirmation,
  ConfirmationAccepted,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationTitle,
} from "../src/components/confirmation"
import {
  ModelSelector,
  ModelSelectorContent,
  ModelSelectorInput,
  ModelSelectorList,
  ModelSelectorName,
  ModelSelectorTrigger,
} from "../src/components/model-selector"
import {
  PromptInput,
  PromptInputAttachments,
  PromptInputTextarea,
} from "../src/components/prompt-input"
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "../src/components/tool"

// review round f1: the chat parts take AI SDK Elements' anatomy (F1-api-001/002/004/005/006/007/018)
// and name, focus and announce what they show (F1-a11y-006/008/011/021).

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView ??= () => {}
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
  document.body.innerHTML = ""
})

function render(node: React.ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

function rerender(node: React.ReactNode) {
  act(() => root!.render(node))
}

describe("Confirmation focus (F1-a11y-006)", () => {
  function Approval({ state, onAllow }: { state: "approval-requested" | "approval-responded"; onAllow?: () => unknown }) {
    return (
      <Confirmation state={state} approval={{ approved: state === "approval-responded" ? true : undefined }}>
        <ConfirmationTitle>Push to origin/main?</ConfirmationTitle>
        <ConfirmationAccepted>Allowed.</ConfirmationAccepted>
        <ConfirmationActions>
          <ConfirmationAction onClick={onAllow}>Allow once</ConfirmationAction>
        </ConfirmationActions>
      </Confirmation>
    )
  }

  it("keeps the focus on a busy action, then moves it to the announced outcome", async () => {
    let settle: () => void = () => {}
    const pending = new Promise<void>((resolve) => (settle = resolve))
    const el = render(<Approval state="approval-requested" onAllow={() => pending} />)
    const button = el.querySelector<HTMLButtonElement>('[data-slot="confirmation-action"]')!
    act(() => button.focus())
    act(() => button.click())
    expect(button.getAttribute("aria-disabled")).toBe("true")
    expect(button.disabled).toBe(false)
    expect(document.activeElement).toBe(button)

    await act(async () => {
      settle()
      await pending
    })
    rerender(<Approval state="approval-responded" />)
    const outcome = el.querySelector<HTMLElement>('[data-slot="confirmation-accepted"]')!
    expect(outcome.getAttribute("role")).toBe("status")
    expect(document.activeElement).toBe(outcome)
  })
})

describe("Tool (F1-api-004, F1-api-005)", () => {
  it("names the call from `type` and takes `state` on the header", () => {
    const el = render(
      <Tool>
        <ToolHeader type="tool-web_search" state="output-error" />
        <ToolContent>
          <ToolOutput errorText="offline" />
        </ToolContent>
      </Tool>
    )
    // The tool id reads as words, not as code (d1 K3-01).
    expect(el.querySelector('[data-slot="tool-title"]')!.textContent).toBe("Web search")
    expect(el.querySelector('[data-slot="tool"]')!.getAttribute("data-state")).toBe("output-error")
    expect(el.querySelector('[data-slot="tool-header"]')!.getAttribute("type")).toBe("button")
  })

  it("is plain text, with no chevron, when there is nothing to open (d1 K3-09)", () => {
    const el = render(
      <Tool>
        <ToolHeader title="Read" />
      </Tool>
    )
    const header = el.querySelector('[data-slot="tool-header"]')!
    expect(header.tagName).toBe("DIV")
    expect(header.hasAttribute("aria-expanded")).toBe(false)
    expect(el.querySelector('[data-slot="trace-chevron"]')).toBeNull()
  })

  it("shows an input of plain values as rows, and anything deeper as JSON in the well (d1 K3-07)", () => {
    const el = render(
      <Tool defaultOpen>
        <ToolHeader title="Run" />
        <ToolContent>
          <ToolInput input={{ command: "pnpm test", timeout: 120 }} />
        </ToolContent>
      </Tool>
    )
    const rows = Array.from(el.querySelectorAll('[data-slot="tool-parameter"]'))
    expect(rows.map((r) => r.textContent)).toEqual(["commandpnpm test", "timeout120"])
    expect(el.querySelector('[data-slot="tool-input"] [data-slot="code-block"]')).toBeNull()
    act(() =>
      root!.render(
        <Tool defaultOpen>
          <ToolHeader title="Run" />
          <ToolContent>
            <ToolInput input={{ edits: [{ old: "a", new: "b" }] }} />
          </ToolContent>
        </Tool>
      )
    )
    const well = el.querySelector('[data-slot="tool-input"] [data-slot="code-block"]')!
    expect(well.querySelector('[data-slot="code-block-title"]')!.textContent).toBe("Parameters")
    expect(well.querySelector('[data-slot="code-block-copy-button"]')).not.toBeNull()
  })

  it("renders a React element output as is and plain data as JSON", () => {
    const el = render(
      <>
        <ToolOutput output={<img alt="chart" src="data:," />} />
        <ToolOutput output={{ hits: 2 }} />
      </>
    )
    expect(el.querySelector('img[alt="chart"]')).not.toBeNull()
    expect(el.textContent).not.toContain('"props"')
    expect(el.textContent).toContain('"hits": 2')
  })
})

describe("PromptInput (F1-api-006, F1-api-007, F1-a11y-021)", () => {
  it("takes a pasted file it accepts, and leaves the paste to the field when it refuses the file", () => {
    const refused: string[] = []
    const el = render(
      <PromptInput accept="text/csv" onFilesRejected={(files) => refused.push(...files.map((f) => f.name))}>
        <PromptInputAttachments />
        <PromptInputTextarea />
      </PromptInput>
    )
    const paste = (file: File, text = "") => {
      const event = new Event("paste", { bubbles: true, cancelable: true })
      Object.defineProperty(event, "clipboardData", { value: { files: [file], getData: () => text } })
      act(() => void el.querySelector("textarea")!.dispatchEvent(event))
      return event.defaultPrevented ? "taken" : "left to the field"
    }
    // Cells copied in a spreadsheet: their text, and a picture of them.
    expect(paste(new File(["x"], "image.png", { type: "image/png" }), "North\t120")).toBe("left to the field")
    expect(refused).toEqual([])
    // A picture alone is reported, not lost without a word.
    paste(new File(["x"], "photo.png", { type: "image/png" }))
    expect(refused).toEqual(["photo.png"])
    expect(paste(new File(["a,b"], "sales.csv", { type: "text/csv" }))).toBe("taken")
    expect(el.textContent).toContain("sales.csv")
    expect(el.textContent).not.toMatch(/image\.png|photo\.png/)
  })
})

describe("ModelSelector (F1-a11y-008, F1-a11y-011, F1-a11y-021)", () => {
  it("names the popup and the search box, and starts the trigger's name with what it shows", () => {
    render(
      <ModelSelector defaultOpen>
        <ModelSelectorTrigger>
          <ModelSelectorName>GPT-5</ModelSelectorName>
        </ModelSelectorTrigger>
        <ModelSelectorContent>
          <ModelSelectorInput placeholder="Find" />
          <ModelSelectorList />
        </ModelSelectorContent>
      </ModelSelector>
    )
    const popup = document.querySelector('[data-slot="model-selector-content"]')!
    expect(popup.getAttribute("aria-label")).toBe("Choose a model")
    expect(document.querySelector('[data-slot="model-selector-input"]')!.getAttribute("aria-label")).toBe("Search models")
    const trigger = document.querySelector('[data-slot="model-selector-trigger"]')!
    expect(trigger.hasAttribute("aria-label")).toBe(false)
    expect(trigger.textContent).toBe("GPT-5, model")
  })
})

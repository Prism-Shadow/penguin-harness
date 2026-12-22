// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { Citation, CitationContent, CitationTitle, CitationTrigger } from "../src/components/citation"
import {
  Confirmation,
  ConfirmationAccepted,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationTitle,
} from "../src/components/confirmation"
import {
  Context,
  ContextContent,
  ContextContentBody,
  ContextInputUsage,
  ContextOutputUsage,
  ContextTrigger,
} from "../src/components/context"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "../src/components/input-group"
import {
  ModelSelector,
  ModelSelectorContent,
  ModelSelectorInput,
  ModelSelectorList,
  ModelSelectorName,
  ModelSelectorTrigger,
} from "../src/components/model-selector"
import { Plan, PlanAction, PlanContent, PlanDescription, PlanHeader, PlanTitle, PlanTrigger } from "../src/components/plan"
import {
  PromptInput,
  PromptInputAttachments,
  PromptInputBody,
  PromptInputSpeechButton,
  PromptInputSubmit,
  PromptInputTextarea,
} from "../src/components/prompt-input"
import {
  Tool,
  ToolAction,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolMeta,
  ToolOutput,
  ToolTarget,
  ToolTitle,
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

  it("leaves the focus alone when the decision came from elsewhere", () => {
    const outside = document.createElement("button")
    document.body.append(outside)
    render(<Approval state="approval-requested" />)
    act(() => outside.focus())
    rerender(<Approval state="approval-responded" />)
    expect(document.activeElement).toBe(outside)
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

  it("shows what the call acts on, read from `input` (d1 K3-01)", () => {
    const el = render(
      <Tool>
        <ToolHeader type="tool-read_file" input={{ path: "packages/kit/src/components/field.tsx" }} />
      </Tool>
    )
    const target = el.querySelector('[data-slot="tool-target"]')!
    expect(target.textContent).toBe("packages/kit/src/components/field.tsx")
    expect(target.hasAttribute("data-code")).toBe(true)
    // Cut in the middle: the file name is the part that always shows.
    expect(target.querySelector('[data-truncate-part="tail"]')!.textContent).toBe("/field.tsx")
    act(() =>
      root!.render(
        <Tool>
          <ToolHeader type="tool-web_search" input={{ query: "base ui field" }} />
        </Tool>
      )
    )
    expect(el.querySelector('[data-slot="tool-target"]')!.hasAttribute("data-code")).toBe(false)
  })

  it("keeps the target and the trailing meta in slots of their own (d1 K3-01)", () => {
    const el = render(
      <Tool>
        <ToolHeader>
          <ToolTitle>Ran</ToolTitle>
          <ToolTarget code>pnpm install --frozen-lockfile</ToolTarget>
          <ToolMeta>12s</ToolMeta>
        </ToolHeader>
      </Tool>
    )
    const line = el.querySelector('[data-slot="trace-line"]')!
    expect(Array.from(line.children).map((c) => c.getAttribute("data-slot")).filter(Boolean)).toEqual([
      "tool-status-icon",
      "tool-title",
      "tool-target",
      "tool-meta",
    ])
    expect(el.querySelector('[data-slot="tool-meta"]')!.className).toContain("ms-auto")
    // A command (it has a space) is cut at the end, in reading order, never in the middle (d2 K1-05).
    const cut = el.querySelector('[data-slot="tool-target"] [data-slot="truncate"]')!
    expect(cut.getAttribute("data-position")).toBe("end")
    expect(el.querySelector('[data-truncate-part="tail"]')).toBeNull()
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

  it("marks the head that sticks in a MessageScroller, unless `sticky` is off (d1 K3-03)", () => {
    const el = render(
      <Tool>
        <ToolHeader title="Read" />
        <ToolContent>
          <ToolOutput output="ok" />
        </ToolContent>
      </Tool>
    )
    expect(el.querySelector('[data-slot="tool-header"]')!.hasAttribute("data-sticky-head")).toBe(true)
    act(() =>
      root!.render(
        <Tool sticky={false}>
          <ToolHeader title="Read" />
          <ToolContent>
            <ToolOutput output="ok" />
          </ToolContent>
        </Tool>
      )
    )
    expect(el.querySelector("[data-sticky-head]")).toBeNull()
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

  it("prefers `title`, and the root's state over the header's", () => {
    const el = render(
      <Tool state="output-available">
        <ToolHeader type="dynamic-tool" toolName="search" title="Searched the web" state="input-streaming" />
      </Tool>
    )
    expect(el.querySelector('[data-slot="tool-title"]')!.textContent).toBe("Searched the web")
    expect(el.querySelector('[data-slot="tool-status-icon"]')!.getAttribute("data-state")).toBe("output-available")
  })

  it("draws a ToolAction beside the line's button, not inside it", () => {
    const el = render(
      <Tool state="input-available">
        <ToolHeader>
          <ToolTitle>Running npm run e2e</ToolTitle>
          <ToolAction>
            <button type="button">Cancel</button>
          </ToolAction>
        </ToolHeader>
      </Tool>
    )
    const header = el.querySelector('[data-slot="tool-header"]')!
    const action = el.querySelector('[data-slot="tool-action"]')!
    expect(header.contains(action)).toBe(false)
    expect(action.parentElement!.getAttribute("data-slot")).toBe("tool-header-row")
    expect(header.textContent).toContain("Running npm run e2e")
  })

  it("names a cancelled call for screen readers", () => {
    const el = render(
      <Tool state="output-cancelled">
        <ToolHeader title="npm run e2e" />
      </Tool>
    )
    expect(el.querySelector('[data-slot="tool-status-icon"]')!.getAttribute("data-state")).toBe("output-cancelled")
    expect(el.querySelector('[data-slot="tool-header"]')!.textContent).toContain("Cancelled")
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
  it("lets the caller's variant and size win on submit and speech buttons", () => {
    const el = render(
      <PromptInput>
        <PromptInputBody>
          <PromptInputTextarea />
        </PromptInputBody>
        <PromptInputSpeechButton variant="outline" size="sm" />
        <PromptInputSubmit variant="secondary" size="sm">
          Send
        </PromptInputSubmit>
      </PromptInput>
    )
    const submit = el.querySelector('[data-slot="prompt-input-submit"]')!
    expect(submit.getAttribute("data-size")).toBe("sm")
    expect(submit.className).toContain("pk-button-variant-secondary")
    expect(submit.getAttribute("type")).toBe("submit")
    expect(el.querySelector('[data-slot="prompt-input-speech-button"]')!.getAttribute("data-size")).toBe("sm")
  })

  it("names the text body without relying on the placeholder", () => {
    const el = render(
      <PromptInput>
        <PromptInputTextarea placeholder="Ask anything" />
      </PromptInput>
    )
    expect(el.querySelector("textarea")!.getAttribute("aria-label")).toBe("Message")
  })

  it("keeps a caller's own name", () => {
    const el = render(
      <PromptInput>
        <PromptInputTextarea aria-label="Reply to Ada" />
      </PromptInput>
    )
    expect(el.querySelector("textarea")!.getAttribute("aria-label")).toBe("Reply to Ada")
  })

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

describe("Context (F1-api-002, F1-a11y-011)", () => {
  it("takes AI SDK Elements' props and names its popup", () => {
    const el = render(
      <Context usedTokens={40_000} maxTokens={200_000} usage={{ inputTokens: 30_000, outputTokens: 0 }} defaultOpen>
        <ContextTrigger />
        <ContextContent>
          <ContextContentBody>
            <ContextInputUsage />
            <ContextOutputUsage />
          </ContextContentBody>
        </ContextContent>
      </Context>
    )
    expect(el.querySelector('[data-slot="context-trigger"]')!.textContent).toContain("20%")
    const popup = document.querySelector('[data-slot="context-content"]')!
    expect(popup.getAttribute("aria-label")).toBe("Context window")
    expect(popup.querySelector('[data-slot="context-input-usage"]')!.textContent).toContain("Input")
    expect(popup.querySelector('[data-slot="context-output-usage"]')).toBeNull()
  })
})

describe("Citation (F1-a11y-011)", () => {
  it("labels the card with its title", () => {
    render(
      <Citation index={1} href="https://example.com" defaultOpen>
        <CitationTrigger />
        <CitationContent>
          <CitationTitle>Emperor penguin</CitationTitle>
        </CitationContent>
      </Citation>
    )
    const popup = document.querySelector<HTMLElement>('[data-slot="citation-content"]')!
    const title = document.querySelector<HTMLElement>('[data-slot="citation-title"]')!
    expect(popup.getAttribute("aria-labelledby")).toBe(title.id)
  })

  // V3R3-ca-005: the marker wrapped to the start of a line, cut from the word it cites, and in
  // Chinese the line then opened on 。. A word joiner before the trigger forbids that break.
  it("binds the marker to the word before it", () => {
    render(
      <p>
        two months<Citation index={1} href="https://example.com">
          <CitationTrigger />
        </Citation>
      </p>
    )
    const trigger = document.querySelector<HTMLElement>('[data-slot="citation-trigger"]')!
    expect(trigger.previousSibling?.nodeType).toBe(Node.TEXT_NODE)
    expect(trigger.previousSibling?.textContent).toBe("\u2060")
  })

  // V3R4-ca4-001: Chromium still broke between the joiner and the inline-flex button, so the
  // button sits in a no-wrap span with a joiner on each side.
  it("keeps the marker in a no-wrap span, joined to the text on both sides", () => {
    render(
      <p>
        两个月<Citation index={1} href="https://example.com">
          <CitationTrigger />
        </Citation>
        。企鹅群
      </p>
    )
    const trigger = document.querySelector<HTMLElement>('[data-slot="citation-trigger"]')!
    const marker = trigger.parentElement!
    expect(marker.dataset.slot).toBe("citation-marker")
    expect(marker.className).toContain("whitespace-nowrap")
    expect(marker.textContent).toBe("\u20601\u2060")
    expect(marker.firstChild?.nodeType).toBe(Node.TEXT_NODE)
    expect(marker.lastChild?.nodeType).toBe(Node.TEXT_NODE)
  })
})

describe("Plan (F1-api-001)", () => {
  it("renders AI SDK Elements' anatomy with the action outside the line's button", () => {
    const el = render(
      <Plan>
        <PlanHeader>
          <PlanTitle>Plan</PlanTitle>
          <PlanDescription>2 of 4 done</PlanDescription>
          <PlanAction>
            <PlanTrigger />
            <button type="button">Run</button>
          </PlanAction>
        </PlanHeader>
        <PlanContent>steps</PlanContent>
      </Plan>
    )
    const line = el.querySelector('[data-slot="plan-header-trigger"]')!
    expect(line.tagName).toBe("BUTTON")
    expect(line.querySelector("button")).toBeNull()
    expect(line.querySelector("p")).toBeNull()
    expect(line.textContent).toContain("2 of 4 done")
    expect(el.querySelector('[data-slot="plan-action"] button')!.textContent).toBe("Run")
  })
})

describe("InputGroup dimming (F1-a11y-004)", () => {
  it("marks no disabled state on the group for a disabled button inside it", () => {
    // The look is CSS (`:has(> [data-slot=input-group-control]:disabled)`); this guards the
    // structure that selector relies on: the control is a direct child carrying the slot.
    const el = render(
      <InputGroup>
        <InputGroupInput disabled />
        <InputGroupAddon>
          <InputGroupButton disabled>Go</InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    )
    const group = el.querySelector('[data-slot="input-group"]')!
    expect(group.querySelector(':scope > [data-slot="input-group-control"]:disabled')).not.toBeNull()
  })
})

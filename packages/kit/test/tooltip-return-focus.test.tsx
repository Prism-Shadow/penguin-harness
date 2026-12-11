// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../src/components/tooltip"

// P4-parity-b-009: Escape on a menu handed focus back to its trigger, the trigger's Tooltip
// opened on that focus, and the next Escape went to the tooltip instead of the sheet around it.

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

function render() {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <TooltipProvider delay={0}>
        <button id="before">Before</button>
        <Tooltip>
          <TooltipTrigger render={<button id="trigger" aria-haspopup="menu" />}>More</TooltipTrigger>
          <TooltipContent>More actions</TooltipContent>
        </Tooltip>
        <div role="menu">
          <button id="item" role="menuitem">
            Rename
          </button>
        </div>
      </TooltipProvider>
    )
  )
}

async function focusFrom(from: HTMLElement | null) {
  const trigger = document.getElementById("trigger")!
  await act(async () => {
    from?.focus()
    trigger.focus()
    trigger.dispatchEvent(new FocusEvent("focusin", { bubbles: true, relatedTarget: from }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  return document.querySelector('[data-slot="tooltip-content"]')
}

describe("Tooltip on returned focus", () => {
  it("opens when the person moves focus to the trigger", async () => {
    render()
    expect(await focusFrom(document.getElementById("before"))).not.toBeNull()
  })

  it("stays shut when a menu hands focus back", async () => {
    render()
    expect(await focusFrom(document.getElementById("item"))).toBeNull()
  })
})

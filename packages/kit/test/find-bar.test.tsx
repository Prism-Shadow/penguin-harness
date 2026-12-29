// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { FindBar, FindBarCount, FindBarInput } from "../src/components/find-bar"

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
})

function render(node: React.ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }))
  })
const frame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))

describe("FindBar", () => {
  it("says that nothing was found only once the search is over", async () => {
    const said = async (count: number, searching: boolean) => {
      const el = await render(
        <FindBar query="word" index={count - 1} count={count} searching={searching}>
          <FindBarCount />
        </FindBar>
      )
      const box = el.querySelector("[data-slot=find-bar-count]")!
      return [box.textContent, box.hasAttribute("data-empty"), box.hasAttribute("data-idle")]
    }
    expect(await said(0, true)).toEqual(["", false, false])
    expect(await said(1, true)).toEqual(["1/11 of 1", false, false])
    expect(await said(0, false)).toEqual(["No resultsNo results", true, false])
  })

  it("is a named search region and returns focus to finalFocus on Escape", async () => {
    function Demo() {
      const [open, setOpen] = React.useState(true)
      const opener = React.useRef<HTMLButtonElement>(null)
      return (
        <>
          <button ref={opener}>Find</button>
          {open && (
            <FindBar query="" index={-1} count={0} onClose={() => setOpen(false)} finalFocus={opener}>
              <FindBarInput />
            </FindBar>
          )}
        </>
      )
    }
    const el = render(<Demo />)
    expect(el.querySelector("[role=search]")?.getAttribute("aria-label")).toBe("Find")
    const input = el.querySelector<HTMLInputElement>("input")!
    act(() => input.focus())
    key(input, "Escape")
    await frame()
    expect(el.querySelector("[role=search]")).toBeNull()
    expect(document.activeElement?.textContent).toBe("Find")
  })
})

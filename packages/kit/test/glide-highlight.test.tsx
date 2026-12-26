// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it } from "vitest"

describe("GlideHighlight", () => {
  // jsdom lays nothing out: give every element a box, so the fill has somewhere to stand.
  const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth")!
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 40 })
  })
  afterAll(() => {
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", width)
  })

  async function mount(restSelector?: string) {
    const React = await import("react")
    const { act } = React
    const { createRoot } = await import("react-dom/client")
    const { GlideHighlight } = await import("../src/components/glide-highlight")
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(
        <GlideHighlight restSelector={restSelector}>
          <a href="#">Overview</a>
          <a href="#" aria-current="page">
            Sessions
          </a>
        </GlideHighlight>
      )
    })
    const box = host.querySelector("[data-slot=glide-highlight]")!
    act(() => root.unmount())
    return box
  }

  it("shows no fill at rest by default", async () => {
    expect((await mount()).hasAttribute("data-indicator")).toBe(false)
  })

  it("rests on the item restSelector matches", async () => {
    expect((await mount("[aria-current=page]")).hasAttribute("data-indicator")).toBe(true)
  })
})

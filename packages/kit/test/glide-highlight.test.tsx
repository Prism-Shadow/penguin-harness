// @vitest-environment jsdom
import { describe, expect, it } from "vitest"

describe("GlideHighlight", () => {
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
    const fill = host.querySelector("[data-slot=glide-highlight-fill]")!
    act(() => root.unmount())
    return fill
  }

  it("shows no fill at rest by default", async () => {
    expect((await mount()).hasAttribute("data-visible")).toBe(false)
  })

  it("rests on the item restSelector matches", async () => {
    expect((await mount("[aria-current=page]")).hasAttribute("data-visible")).toBe(true)
  })
})

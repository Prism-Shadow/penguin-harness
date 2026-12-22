// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { holdBelow } from "../src/lib/below"

const at = (id: string) => document.getElementById(id)!
const held = () => [...document.querySelectorAll<HTMLElement>("[id]")].filter((el) => el.style.willChange === "transform").map((el) => el.id)
let frames: FrameRequestCallback[] = []
const nextFrame = () => frames.splice(0).forEach((f) => f(0))

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f))
  document.body.innerHTML = `
    <div id="after-nothing"></div>
    <div id="scroller" style="overflow-y: auto">
      <div id="above"></div>
      <div id="card">
        <div id="panel"></div>
        <div id="next" style="will-change: opacity"></div>
      </div>
      <div id="below"><p></p></div>
      <div id="badge-in-card"><span class="absolute"></span></div>
    </div>
    <div id="outside"></div>`
})
afterEach(() => {
  frames = []
  vi.unstubAllGlobals()
})

describe("holdBelow", () => {
  it("holds what follows the box inside its scroller, and nothing else", () => {
    holdBelow(at("panel"))
    // `badge-in-card` places a descendant in a box further out (jsdom lays nothing out, so every
    // offsetParent is null), which a layer would capture.
    expect(held()).toEqual(["next", "below"])
  })

  it("gives each block its own will-change back, from the next frame", () => {
    const release = holdBelow(at("panel"))
    release()
    expect(held()).toEqual(["next", "below"])
    nextFrame()
    expect(held()).toEqual([])
    expect(at("next").style.willChange).toBe("opacity")
  })

  it("keeps a block held while another move still needs it", () => {
    const first = holdBelow(at("panel"))
    const second = holdBelow(at("panel"))
    first()
    first()
    nextFrame()
    expect(held()).toEqual(["next", "below"])
    second()
    nextFrame()
    expect(held()).toEqual([])
  })

  it("lets a long run go over several frames", () => {
    for (let i = 0; i < 20; i++) at("card").append(document.createElement("div"))
    const layers = () => document.querySelectorAll("[style*='transform']").length
    const release = holdBelow(at("panel"))
    expect(layers()).toBe(22)
    release()
    nextFrame()
    expect(layers()).toBeGreaterThan(0)
    nextFrame()
    nextFrame()
    expect(layers()).toBe(0)
  })
})

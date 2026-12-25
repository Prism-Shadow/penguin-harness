// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"

import { KitProvider } from "../src/components/kit-provider"
import { Video, VideoControls, VideoMedia, VideoSpeed } from "../src/components/video"

// React only warns about act() outside a test environment when this flag is set.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  document.body.innerHTML = ""
})

describe("VideoControls", () => {
  it("hides once the media fails to load, leaving the error alone", () => {
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    act(() =>
      root.render(
        <Video>
          <VideoMedia src="/missing.mp4" />
          <VideoControls />
        </Video>,
      ),
    )
    expect(host.querySelector('[data-slot="video-controls"]')).not.toBeNull()
    act(() => {
      host.querySelector("video")!.dispatchEvent(new Event("error"))
    })
    expect(host.querySelector('[data-slot="video-error"]')).not.toBeNull()
    expect(host.querySelector('[data-slot="video-controls"]')).toBeNull()
    act(() => root.unmount())
  })
})

describe("the bar over any picture", () => {
  const sheet = readFileSync(resolve(import.meta.dirname, "../src/styles/style-penguin.css"), "utf8")
  const share = (rule: string, part: RegExp) =>
    Number(sheet.match(new RegExp(`\\n  \\.${rule} \\{([^}]*)`))![1]!.match(part)![1]) / 100
  const shade = share("pk-video-controls", /from-media-surface\/(\d+) /)
  const rest = share("pk-video-seek", /slider-track\]:bg-media-ink\/(\d+)/)
  const light = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const against = (a: number, b: number) =>
    (light(Math.max(a, b)) + 0.05) / (light(Math.min(a, b)) + 0.05)

  // The shade is black and the ink white, so grey says all: 0 is a black picture, 1 a white one.
  it.each([0, 0.5, 1])("can be read over a picture of brightness %s", (picture) => {
    const ground = picture * (1 - shade)
    const track = ground + rest * (1 - ground)
    expect(against(1, ground)).toBeGreaterThanOrEqual(4.5)
    expect(against(track, ground)).toBeGreaterThanOrEqual(3)
    expect(against(1, track)).toBeGreaterThanOrEqual(3)
  })
})

describe("VideoSpeed", () => {
  it("names the rate with the language's own colon", () => {
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    act(() =>
      root.render(
        <KitProvider locale="zh">
          <Video>
            <VideoSpeed />
          </Video>
        </KitProvider>,
      ),
    )
    expect(host.querySelector('[data-slot="video-speed"]')!.getAttribute("aria-label")).toBe("播放速度：1×")
    act(() => root.unmount())
  })
})

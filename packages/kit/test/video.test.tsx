// @vitest-environment jsdom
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

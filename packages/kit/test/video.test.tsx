// @vitest-environment jsdom
/**
 * The video player's control bar in a narrow box: the time and the seek bar take a line above the
 * buttons, so none is cut and full screen stays in reach.
 *
 * What a page lays out is seen on the kit site: `check:fit` draws the Video page from 1440 down to
 * 360 px. Here stand the parts it rests on.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, expect, it } from "vitest"
import { Video, VideoControls, VideoMedia, VideoPlayButton, VideoTime } from "../src/components/video"

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = host = null
})

function show(node: React.ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}
const slots = (el: Element | null) => [...(el?.children ?? [])].map((part) => (part as HTMLElement).dataset.slot ?? part.className.split(" ")[0])
const css = readFileSync(join(import.meta.dirname, "../src/styles/style-penguin.css"), "utf8")

it("keeps the time and the seek bar together, so they take the line above the buttons as one", () => {
  const el = show(
    <Video>
      <VideoMedia src="clip.mp4" />
      <VideoControls />
    </Video>
  )
  const bar = el.querySelector('[data-slot="video-controls"]')!
  expect(slots(bar)).toEqual(["video-play-button", "pk-video-track", "video-mute-button", "video-speed", "video-fullscreen-button"])
  expect(slots(bar.querySelector(".pk-video-track"))).toEqual(["video-time", "video-seek"])
  expect(bar.className).toContain("flex-wrap")
  // The bar's own width decides, whatever holds the video.
  expect(css).toMatch(/\.pk-video-controls \{[^}]*container-type: inline-size;/)
  expect(css).toMatch(/@container \(width < 24rem\) \{\s*\.pk-video-track \{\s*order: -1;\s*flex-basis: 100%;/)
})

it("leaves a set of controls of your own as it is given", () => {
  const el = show(
    <Video>
      <VideoControls>
        <VideoPlayButton />
        <VideoTime />
      </VideoControls>
    </Video>
  )
  expect(slots(el.querySelector('[data-slot="video-controls"]'))).toEqual(["video-play-button", "video-time"])
})

it("never sets a width that undoes the room a small clip keeps for its controls", () => {
  // The sheet's least width stands in the components' layer; a `min-w-*` class on the part wins over it.
  const el = show(<Video className="w-fit max-w-full" />)
  expect(el.querySelector('[data-slot="video"]')!.className).not.toMatch(/(^| )min-w-/)
  expect(css).toMatch(/\.pk-video \{[^}]*min-w-\[min\(100%,--spacing\(60\)\)\]/)
})

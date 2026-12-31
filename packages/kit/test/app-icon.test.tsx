// @vitest-environment jsdom
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { HandIcon } from "lucide-react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { AppIcon } from "../src/components/app-icon"

let host: HTMLDivElement
let root: Root

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function show(node: ReactNode) {
  act(() => root.render(node))
}

const icons = () => [...host.querySelectorAll<HTMLElement>('.pk-app-icon')]
const src = (icon: HTMLElement) => icon.querySelector("img")?.getAttribute("src") ?? null

it("never borrows our drawing for another scope or an app's for a plugin, and falls back to the default app icon", () => {
  show(
    <>
      <AppIcon plugin="@someone/goal" />
      <AppIcon plugin="terminal" />
      <AppIcon plugin="@penguinharness/models" />
      <AppIcon app="their-app" />
      <AppIcon />
    </>
  )
  for (const icon of icons()) expect(src(icon)).toMatch(/default\.svg/)
})

it("draws a third party's mark white on its tile, and its picture until it fails", () => {
  show(
    <>
      <AppIcon app="x" mark={HandIcon} />
      <AppIcon app="x" mark={HandIcon} />
      <AppIcon app="x" mark={HandIcon} hue="teal" />
      <AppIcon app="x" image="/colour.png" mark={HandIcon} hue="red" />
    </>
  )
  const [a, b, teal, picture] = icons()
  act(() => {
    picture!.querySelector("img")!.dispatchEvent(new Event("load"))
  })
  // A mark is the glyph alone on its tile's colour: no picture.
  expect(a!.style.background).toBe("var(--app-tile-blue)")
  expect(b!.outerHTML).toBe(a!.outerHTML)
  expect(src(a!)).toBeNull()
  expect(a!.querySelector("svg")!.classList.contains("lucide-hand")).toBe(true)
  expect(teal!.style.background).toBe("var(--app-tile-teal)")
  // A picture sits on the white tile; when it fails, the mark on its own tile takes its place.
  expect(src(picture!)).toBe("/colour.png")
  expect(picture!.style.background).toBe("var(--app-tile-white)")
  act(() => {
    picture!.querySelector("img")!.dispatchEvent(new Event("error"))
  })
  expect(src(picture!)).toBeNull()
  expect(picture!.style.background).toBe("var(--app-tile-red)")
  expect(picture!.querySelector("svg")).not.toBeNull()
  // Our own drawing wins over anything a manifest brings.
  show(<AppIcon app="models" image="/colour.png" mark={HandIcon} />)
  expect(src(icons()[0]!)).toMatch(/\/models\.svg/)
})

it("asks once more for a picture whose request failed, and again when the connection is back", () => {
  vi.useFakeTimers()
  try {
    show(
      <>
        <AppIcon app="models" />
        <AppIcon image="/lost.png" />
      </>
    )
    const [own, theirs] = icons()
    const request = (icon: HTMLElement) =>
      [...icon.querySelectorAll("img")].find((img) => !/default\.svg/.test(img.src))
    const fail = () =>
      act(() => {
        for (const icon of [own!, theirs!]) request(icon)!.dispatchEvent(new Event("error"))
      })
    fail()
    for (const icon of [own!, theirs!]) {
      expect(request(icon)).toBeUndefined()
      expect(src(icon)).toMatch(/default\.svg/)
    }
    act(() => void vi.advanceTimersByTime(2000))
    fail()
    // Once, not on and on.
    act(() => void vi.advanceTimersByTime(60_000))
    for (const icon of [own!, theirs!]) expect(request(icon)).toBeUndefined()
    act(() => void window.dispatchEvent(new Event("online")))
    act(() => {
      for (const icon of [own!, theirs!]) request(icon)!.dispatchEvent(new Event("load"))
    })
    expect(src(own!)).toMatch(/models\.svg/)
    expect(theirs!.style.background).toBe("var(--app-tile-white)")
    for (const icon of [own!, theirs!]) expect(icon.querySelectorAll("img")).toHaveLength(1)
  } finally {
    vi.useRealTimers()
  }
})

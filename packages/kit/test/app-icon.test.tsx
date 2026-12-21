// @vitest-environment jsdom
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { HandIcon } from "lucide-react"
import { afterEach, beforeAll, beforeEach, expect, it } from "vitest"
import { AppIcon } from "../src/components/app-icon"
import {
  DestinationCard,
  DestinationCardBadge,
  DestinationCardIcon,
  DestinationCardTitle,
  DestinationGrid,
  DestinationItem,
} from "../src/components/destination-grid"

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

const icons = () => [...host.querySelectorAll<HTMLElement>('[data-slot="app-icon"]')]
const src = (icon: HTMLElement) => icon.querySelector("img")?.getAttribute("src") ?? null

it("draws our apps and plugins with their own drawing, as a lazy asset, small under 28px", () => {
  show(
    <>
      <AppIcon app="models" />
      <AppIcon app="use-bento-slides/slides" />
      <AppIcon plugin="@penguinharness/goal" />
      <AppIcon plugin="goal" size={20} />
      <AppIcon app="models" shape="disc" />
    </>
  )
  const [models, slides, goal, goalSmall, disc] = icons()
  expect(src(models!)).toMatch(/app-models\.svg/)
  expect(src(slides!)).toMatch(/app-use-bento-slides--slides\.svg/)
  expect(src(goal!)).toMatch(/plugin-goal\.svg/)
  expect(src(goalSmall!)).toMatch(/plugin-goal\.sm\.svg/)
  expect(src(disc!)).toMatch(/app-models\.sm\.svg/)
  expect(models!.style.width).toBe("48px")
  expect(host.textContent).toBe("")
})

it("never borrows our drawing for another scope, and falls back to the default app icon", () => {
  show(
    <>
      <AppIcon plugin="@someone/goal" />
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
  expect(a!.dataset.hue).toBe("blue")
  expect(src(b!)).toMatch(/tile-blue\.svg/)
  expect(a!.querySelector("svg")!.classList.contains("lucide-hand")).toBe(true)
  expect(src(teal!)).toMatch(/tile-teal\.svg/)
  expect(src(picture!)).toBe("/colour.png")
  act(() => {
    picture!.querySelector("img")!.dispatchEvent(new Event("error"))
  })
  expect(src(picture!)).toMatch(/tile-red\.svg/)
  // Our own drawing wins over anything a manifest brings.
  show(<AppIcon app="models" image="/colour.png" mark={HandIcon} />)
  expect(src(icons()[0]!)).toMatch(/app-models\.svg/)
})

it("lays destination cards in a list, marks a drag, and opens on a press", () => {
  let opened = 0
  show(
    <DestinationGrid aria-label="Apps">
      <DestinationItem data-drop="after">
        <DestinationCard onClick={() => opened++}>
          <DestinationCardTitle>Models</DestinationCardTitle>
          <DestinationCardIcon>
            <AppIcon app="models" />
          </DestinationCardIcon>
          <DestinationCardBadge>
            <span data-dot="" />
          </DestinationCardBadge>
        </DestinationCard>
      </DestinationItem>
      <DestinationItem>
        <DestinationCard render={<a href="#plugins" />}>
          <DestinationCardTitle>Plugins</DestinationCardTitle>
        </DestinationCard>
      </DestinationItem>
    </DestinationGrid>
  )
  const list = host.querySelector("ul")!
  expect(list.dataset.slot).toBe("destination-grid")
  expect(list.children).toHaveLength(2)
  const [button, link] = [...host.querySelectorAll<HTMLElement>('[data-slot="destination-card"]')]
  expect(button!.tagName).toBe("BUTTON")
  expect(button!.getAttribute("type")).toBe("button")
  expect(button!.classList.contains("pk-destination-card")).toBe(true)
  expect(link!.tagName).toBe("A")
  expect(link!.hasAttribute("type")).toBe(false)
  act(() => button!.click())
  expect(opened).toBe(1)
  expect(list.children[0]!.getAttribute("data-drop")).toBe("after")
})

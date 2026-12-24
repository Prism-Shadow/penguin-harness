// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { join } from "node:path"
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

const icons = () => [...host.querySelectorAll<HTMLElement>('.pk-app-icon')]
const src = (icon: HTMLElement) => icon.querySelector("img")?.getAttribute("src") ?? null

it("draws our apps and plugins with their own drawing, free of any tile, one file for every size", () => {
  show(
    <>
      <AppIcon app="models" />
      <AppIcon app="use-bento-slides/slides" />
      <AppIcon plugin="@penguinharness/goal" />
      <AppIcon plugin="goal" size={20} />
      <AppIcon plugin="@penguinharness/task-manager" />
      <AppIcon app="tasks" />
    </>
  )
  const [models, slides, goal, goalSmall, taskPlugin, tasks] = icons()
  expect(src(models!)).toMatch(/\/models\.svg/)
  expect(src(slides!)).toMatch(/use-bento-slides--slides\.svg/)
  expect(src(goal!)).toMatch(/@penguinharness--goal\.svg/)
  // The same file at a small size, and a plugin that is one app wears that app's drawing.
  expect(src(goalSmall!)).toMatch(/@penguinharness--goal\.svg/)
  expect(src(taskPlugin!)).toBe(src(tasks!))
  expect(src(tasks!)).toMatch(/\/tasks\.svg/)
  expect(models!.style.background).toBe("")
  expect(models!.dataset.form).toBe("drawing")
  // 48px at the default text size, and more at a larger one.
  expect(models!.style.width).toBe("3rem")
  expect(host.textContent).toBe("")
})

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

it("keeps a mark white on its tile inside a menu row, whose focus recolours all it holds", () => {
  const css = readFileSync(join(import.meta.dirname, "../src/styles/style-penguin.css"), "utf8")
  // The rows' rule, by which a focused row would paint the mark in the row's ink.
  expect(css).toMatch(/\.pk-dropdown-menu-item \{[^}]*focus:\*\*:text-accent-foreground/)
  expect(css).toMatch(/\.pk-app-icon,\s*\.pk-app-icon \* \{\s*color: white !important;/)
})

it("keeps a mark inside its tile in a sidebar row, which sizes the icons it holds", () => {
  const css = readFileSync(join(import.meta.dirname, "../src/styles/style-penguin.css"), "utf8")
  expect(css).toMatch(/\.pk-app-icon > :not\(img\) \{[^}]*width: 58% !important;\s*height: 58% !important;/)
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
  const [button, link] = [...host.querySelectorAll<HTMLElement>(".pk-destination-card")]
  expect(button!.tagName).toBe("BUTTON")
  expect(button!.getAttribute("type")).toBe("button")
  expect(button!.classList.contains("pk-destination-card")).toBe(true)
  expect(link!.tagName).toBe("A")
  expect(link!.hasAttribute("type")).toBe(false)
  act(() => button!.click())
  expect(opened).toBe(1)
  expect(list.children[0]!.getAttribute("data-drop")).toBe("after")
})

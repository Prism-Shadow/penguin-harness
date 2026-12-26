// @vitest-environment jsdom
// TabsList `overflow="menu"`: a list too narrow for its tabs has a button that opens a menu of all of them.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { KitProvider } from "../src/components/kit-provider"
import { Tabs, TabsList, TabsTrigger } from "../src/components/tabs"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** The button's width and gap, which the list gives up while the button shows. */
const BUTTON = 40
const NAMES = ["overview", "prompt", "vault"]
/** jsdom lays nothing out: the tabs need `content` px, the row gives `row` px. */
const size = { content: 0, row: 0 }
const saved = (["scrollWidth", "clientWidth"] as const).map(
  (k) => [k, Object.getOwnPropertyDescriptor(Element.prototype, k)!] as const
)
let root: Root
let host: HTMLDivElement

const menuButton = () => host.querySelector<HTMLButtonElement>("[data-slot=tabs-menu]")!
const entries = () => [...document.querySelectorAll<HTMLElement>("[data-slot=dropdown-menu-radio-item]")]

beforeEach(() => {
  const isList = (el: Element) => el.getAttribute("data-slot") === "tabs-list"
  const width = (el: Element) => size.row - (isList(el) && menuButton()?.hidden === false ? BUTTON : 0)
  Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get() { return width(this) } })
  Object.defineProperty(Element.prototype, "scrollWidth", {
    configurable: true,
    get() { return isList(this) ? Math.max(size.content, width(this)) : width(this) },
  })
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  for (const [k, d] of saved) Object.defineProperty(Element.prototype, k, d)
})

function show(content: number, row: number, onValueChange?: (value: string) => void, overflow: "menu" | "scroll" = "menu") {
  Object.assign(size, { content, row })
  act(() =>
    root.render(
      <KitProvider locale="zh">
        <Tabs defaultValue="prompt" onValueChange={onValueChange}>
          <TabsList variant="line" overflow={overflow}>
            {NAMES.map((name) => (
              <TabsTrigger key={name} value={name} disabled={name === "overview"}>
                {name}
                {name === "vault" && <span data-dot="" />}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </KitProvider>
    )
  )
}

describe("TabsList overflow", () => {
  it("shows the menu's button only when the tabs need more than the row", () => {
    show(300, 300)
    expect(menuButton().hidden).toBe(true)
  })

  it("names the button, and lists every tab as the tab shows it with the open one checked", () => {
    show(301 + 1, 300)
    expect(menuButton().hidden).toBe(false)
    expect(menuButton().getAttribute("aria-label")).toBe("全部标签页")
    act(() => menuButton().click())
    expect(entries().map((el) => el.textContent)).toEqual(NAMES)
    expect(entries().map((el) => el.getAttribute("aria-checked"))).toEqual(["false", "true", "false"])
    expect(entries().map((el) => el.getAttribute("aria-disabled"))).toEqual(["true", null, null])
    expect(entries()[2].querySelector("[data-dot]")).not.toBeNull()
  })

  it("scrolls a tab that gets the focus clear of the edge fade", () => {
    show(900, 300)
    expect(host.querySelector("[role=tablist]")!.className).toContain("scroll-px-8")
  })

  it("opens the tab that is chosen from it", () => {
    const chosen: string[] = []
    show(900, 300, (value) => chosen.push(value))
    act(() => menuButton().click())
    act(() => entries()[2].click())
    expect(chosen).toEqual(["vault"])
    expect(host.querySelector("[role=tab][aria-selected=true]")!.textContent).toBe("vault")
  })

  it("keeps the button out of the tablist, and out of a list that only scrolls", () => {
    show(900, 300)
    expect(host.querySelector("[role=tablist] [data-slot=tabs-menu]")).toBeNull()
    show(900, 300, undefined, "scroll")
    expect(menuButton()).toBeNull()
  })
})

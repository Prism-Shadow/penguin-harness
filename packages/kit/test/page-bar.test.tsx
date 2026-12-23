// @vitest-environment jsdom
// A PageBar holds the header of the page under it: drawn on the bar wherever the page renders it,
// its description left in the page, and the page itself never remounted when the bar is turned off.
import { Activity, act, useEffect } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  PageBar,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderMore,
  PageHeaderSecondary,
  PageHeaderTitle,
} from "../src/components/page-header"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let mounts = 0

function Page({ size }: { size?: "sm" }) {
  useEffect(() => {
    mounts += 1
  }, [])
  return (
    <main>
      <PageHeader size={size}>
        <PageHeaderContent>
          <PageHeaderTitle>Agents</PageHeaderTitle>
          <PageHeaderDescription>What each one does</PageHeaderDescription>
        </PageHeaderContent>
        <PageHeaderActions>
          <button>New</button>
        </PageHeaderActions>
      </PageHeader>
      <p>Body</p>
    </main>
  )
}

const row = () => document.querySelector<HTMLElement>('[data-slot="page-bar-row"]')!
const content = () => document.querySelector<HTMLElement>('[data-slot="page-bar-content"]')!
const draw = (node: React.ReactNode) => act(() => root.render(node))

beforeEach(() => {
  mounts = 0
  root = createRoot(document.body.appendChild(document.createElement("div")))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ""
})

describe("PageBar", () => {
  it("draws the page's title and actions on the bar, and leaves the description in the page", () => {
    draw(<PageBar><Page /></PageBar>)
    expect(row().querySelector("h1")?.textContent).toBe("Agents")
    expect(row().querySelector("button")?.textContent).toBe("New")
    expect(content().querySelector("h1, button")).toBeNull()
    expect(content().textContent).toBe("What each one doesBody")
    expect(row().textContent).not.toContain("What each one does")
  })

  it("keeps a page that is out of sight, and mounts one that starts there", () => {
    const at = (mode: "visible" | "hidden") =>
      draw(<Activity mode={mode}><PageBar><Page /></PageBar></Activity>)
    at("hidden")
    const page = document.querySelector("main")
    expect(page).not.toBeNull()
    at("visible")
    expect(row().querySelector("h1")?.textContent).toBe("Agents")
    expect(content().textContent).toBe("What each one doesBody")
    at("hidden")
    at("visible")
    expect(document.querySelector("main")).toBe(page)
    expect(row().querySelectorAll("h1")).toHaveLength(1)
  })

  it("leaves a small header, a dialog's or a panel's, where it is", () => {
    draw(<PageBar><Page size="sm" /></PageBar>)
    expect(row().childElementCount).toBe(0)
    expect(content().querySelector("h1")).not.toBeNull()
  })

  it("keeps the page mounted as it is turned off and on", () => {
    draw(<PageBar><Page /></PageBar>)
    const page = document.querySelector("main")
    draw(<PageBar disabled><Page /></PageBar>)
    expect(row().hidden).toBe(true)
    expect(content().querySelector("h1")).not.toBeNull()
    draw(<PageBar><Page /></PageBar>)
    expect(row().querySelector("h1")).not.toBeNull()
    expect(document.querySelector("main")).toBe(page)
    expect(mounts).toBe(1)
  })
})

/** A select on the row: beside its button, a hidden input fixed to the page's corner. */
const Sort = ({ onClick }: { onClick: () => void }) => (
  <>
    <button onClick={onClick}>Sort</button>
    <input aria-hidden style={{ position: "fixed" }} />
  </>
)

// jsdom lays nothing out, so the boxes are given: a bar of `bar` px, `word` px for each action.
describe("PageHeaderActions on a bar", () => {
  let bar = 1000
  let word = 100
  const kept: [object, string, PropertyDescriptor | undefined][] = []
  const give = (target: object, name: string, value: PropertyDescriptor) => {
    kept.push([target, name, Object.getOwnPropertyDescriptor(target, name)])
    Object.defineProperty(target, name, { configurable: true, ...value })
  }
  beforeEach(() => {
    word = 100
    give(HTMLElement.prototype, "clientWidth", { get: () => bar })
    give(HTMLElement.prototype, "scrollWidth", { get: () => 100 })
    give(Element.prototype, "getBoundingClientRect", {
      value(this: Element) {
        const [left, right] = this.matches("input") ? [-900, -899] : [0, word]
        return { left, right, width: right - left }
      },
    })
  })
  afterEach(() => {
    for (const [target, name, was] of kept.splice(0).reverse())
      if (was) Object.defineProperty(target, name, was)
      else delete (target as Record<string, unknown>)[name]
  })

  const pressed: string[] = []
  const at = (width: number, more = false, mode: "visible" | "hidden" = "visible") => {
    bar = width
    draw(
      <Activity key={`${width}`} mode={mode}>
      <PageBar>
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>Agents</PageHeaderTitle>
          </PageHeaderContent>
          <PageHeaderActions>
            <Sort onClick={() => pressed.push("Sort")} />
            <PageHeaderSecondary>
              <button onClick={() => pressed.push("Import")}>Import</button>
              <button onClick={() => pressed.push("Archive")}>Archive</button>
            </PageHeaderSecondary>
            {more && (
              <PageHeaderMore>
                <button>Restore</button>
              </PageHeaderMore>
            )}
            <button className="pk-button-variant-default">Create</button>
          </PageHeaderActions>
        </PageHeader>
      </PageBar>
      </Activity>
    )
  }
  const names = (box: Element | null) =>
    [...(box?.querySelectorAll("button") ?? [])].map((el) => el.getAttribute("aria-label") ?? el.textContent)
  const shown = () => names(row().querySelector('[data-slot="page-header-actions"]'))
  const trigger = () => row().querySelector<HTMLButtonElement>('[aria-label="More actions"]')!
  const popup = () => document.querySelector(".pk-page-header-menu")
  /** Opens the menu, tells what is in it, and closes it. */
  const menu = () => {
    act(() => trigger().click())
    const held = names(popup())
    act(() => trigger().click())
    return held
  }

  it("shows every action while they fit, and no menu", () => {
    at(1000)
    expect(shown()).toEqual(["Sort", "Import", "Archive", "Create"])
    expect(trigger()).toBeNull()
  })

  it("folds the secondary actions first, from the last, and the solid button last", () => {
    at(450)
    expect(shown()).toEqual(["Sort", "Import", "More actions", "Create"])
    expect(menu()).toEqual(["Archive"])
    at(250)
    expect(shown()).toEqual(["More actions", "Create"])
    expect(menu()).toEqual(["Sort", "Import", "Archive"])
  })

  it("has every action back on the row when its words got shorter out of sight", () => {
    at(450)
    expect(shown()).toEqual(["Sort", "Import", "More actions", "Create"])
    at(450, false, "hidden")
    word = 85
    at(450)
    expect(shown()).toEqual(["Sort", "Import", "Archive", "Create"])
    expect(trigger()).toBeNull()
  })

  it("has one menu, with what is always in it last", () => {
    at(1000, true)
    expect(shown()).toEqual(["Sort", "Import", "Archive", "More actions", "Create"])
    expect(menu()).toEqual(["Restore"])
    at(350, true)
    expect(shown()).toEqual(["Sort", "More actions", "Create"])
    expect(menu()).toEqual(["Import", "Archive", "Restore"])
  })

  it("does in the menu what the action does on the bar, then closes", () => {
    at(350)
    act(() => trigger().click())
    expect(trigger().getAttribute("aria-expanded")).toBe("true")
    const items = [...popup()!.querySelectorAll<HTMLButtonElement>("button")]
    act(() => items.find((el) => el.textContent === "Import")!.click())
    expect(pressed).toEqual(["Import"])
    expect(trigger().getAttribute("aria-expanded")).toBe("false")
  })
})

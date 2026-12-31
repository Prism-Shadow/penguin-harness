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
  const at = (width: number, more = false, mode: "visible" | "hidden" = "visible", key = `${width}`) => {
    bar = width
    draw(
      <Activity key={key} mode={mode}>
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

/** Reports the sizes a test gives, as the browser's own observer does. */
class Sizes {
  static all = new Set<Sizes>()
  static toString = () => "function ResizeObserver() { [native code] }"
  targets = new Set<Element>()
  constructor(private report: (entries: object[]) => void) {
    Sizes.all.add(this)
  }
  observe = (el: Element) => void this.targets.add(el)
  unobserve = (el: Element) => void this.targets.delete(el)
  disconnect = () => void this.targets.clear()
  /** All of one frame come in one report. */
  static changed(...boxes: [Element, number][]) {
    for (const { targets, report } of Sizes.all) {
      const entries = boxes.filter(([target]) => targets.has(target))
      if (entries.length) report(entries.map(([target, width]) => ({ target, contentRect: { width } })))
    }
  }
}

/** A button whose words come in an object, as an app's own do. */
const Own = ({ control }: { control: { label: string } }) => <button>{control.label}</button>

// The boxes are given: a header of `header` px, a title of 100, `word` px for each button.
describe("PageHeaderActions in the page", () => {
  let header = 1000
  let word = 100
  let reads = 0
  const kept: [object, string, PropertyDescriptor | undefined][] = []
  const give = (target: object, name: string, value: PropertyDescriptor) => {
    kept.push([target, name, Object.getOwnPropertyDescriptor(target, name)])
    Object.defineProperty(target, name, { configurable: true, ...value })
  }
  beforeEach(() => {
    header = 1000
    word = 100
    reads = 0
    const box = (width: () => number) => ({
      value: () => {
        reads += 1
        return { left: 0, right: width(), width: width() }
      },
    })
    give(HTMLElement.prototype, "clientWidth", { get: () => (reads++, header) })
    give(Element.prototype, "getBoundingClientRect", box(() => word))
    give(Range.prototype, "getBoundingClientRect", box(() => 100))
    give(globalThis, "ResizeObserver", { value: Sizes, writable: true })
  })
  afterEach(() => {
    act(() => root.render(null))
    Sizes.all.clear()
    document.documentElement.style.fontSize = ""
    for (const [target, name, was] of kept.splice(0).reverse())
      if (was) Object.defineProperty(target, name, was)
      else delete (target as Record<string, unknown>)[name]
  })

  const page = (search: boolean, own = "Archive") => (
    <PageHeader>
      <PageHeaderContent>
        <PageHeaderTitle>Agents</PageHeaderTitle>
      </PageHeaderContent>
      <PageHeaderActions>
        {search && <input data-slot="input" />}
        <button>Sort</button>
        <PageHeaderSecondary>
          <button>Import</button>
          <Own control={{ label: own }} />
        </PageHeaderSecondary>
        <button className="pk-button-variant-default">Create</button>
      </PageHeaderActions>
    </PageHeader>
  )
  const actions = () => document.querySelector<HTMLElement>('[data-slot="page-header-actions"]')!
  const shown = () =>
    [...actions().querySelectorAll("button")].map((el) => el.getAttribute("aria-label") ?? el.textContent)
  const wrapped = () => actions().hasAttribute("data-wrapped")
  const at = (width: number, search = false) => {
    header = width
    draw(page(search))
  }
  const turned = (width: number) => {
    header = width
    act(() => Sizes.changed([document.querySelector("header")!, width]))
  }
  const ALL = ["Sort", "Import", "Archive", "Create"]

  it("has the actions under the title, every one of them, when they don't fit beside it", () => {
    at(490)
    expect(wrapped()).toBe(true)
    expect(shown()).toEqual(ALL)
  })

  it("only compares while its width changes: nothing is read from the page", () => {
    at(390)
    reads = 0
    for (let width = 389; width > 340; width -= 7) turned(width)
    expect(reads).toBe(0)
    expect(shown()).toEqual(["Sort", "Import", "More actions", "Create"])
  })
})

// @vitest-environment jsdom
// A PageBar holds the header of the page under it: drawn on the bar wherever the page renders it,
// its description left in the page, and the page itself never remounted when the bar is turned off.
import { act, useEffect } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  PageBar,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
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

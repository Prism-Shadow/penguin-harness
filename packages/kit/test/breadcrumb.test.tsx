// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { fakeResize } from "./fake-resize"

import { BreadcrumbTrail } from "../src/components/breadcrumb"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView ??= () => {}
  fakeResize()
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function render(node: React.ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

describe("BreadcrumbTrail", () => {
  it("folds the crumbs after the root into a menu when the row is too narrow", () => {
    // 10px a character for every measured crumb, no gap; the nav is 120px wide.
    const rect = Element.prototype.getBoundingClientRect
    const width = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")!
    Element.prototype.getBoundingClientRect = function () {
      const w = this.matches("[data-measure=separator], [data-measure=ellipsis]") ? 10 : (this.textContent?.length ?? 0) * 10
      return { width: w, height: 20, x: 0, y: 0, top: 0, left: 0, right: w, bottom: 20, toJSON() {} } as DOMRect
    }
    Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get: () => 120 })
    try {
      const el = render(
        <BreadcrumbTrail
          items={[{ label: "root", href: "/" }, { label: "aaaa", href: "/a" }, { label: "bbbb", href: "/b" }, { label: "page" }]}
        />
      )
      const nav = el.querySelector("nav")!
      // root, …, bbbb, page needs 160px with separators; root, …, page fits in 110.
      expect(nav.getAttribute("data-folded")).toBe("2")
      const list = nav.querySelector('[data-slot="breadcrumb-list"]')!
      expect(list.textContent).toContain("root")
      expect(list.textContent).not.toContain("aaaa")
      expect(list.textContent).toContain("page")
      expect(list.querySelector("button")!.getAttribute("aria-label")).toBe("Show hidden path")
    } finally {
      Element.prototype.getBoundingClientRect = rect
      Object.defineProperty(Element.prototype, "clientWidth", width)
    }
  })
})

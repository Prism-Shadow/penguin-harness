// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { fakeResize } from "./fake-resize"

import { Toaster, toast } from "../src/components/toast"
import { BreadcrumbTrail } from "../src/components/breadcrumb"
import { PaginationPageField } from "../src/components/pagination"
import { PasswordInput } from "../src/components/password-input"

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

describe("PasswordInput", () => {
  it("reveals and hides the text, naming what a press does", () => {
    const el = render(<PasswordInput id="pw" defaultValue="secret" />)
    const input = el.querySelector("input")!
    const toggle = el.querySelector<HTMLButtonElement>('[data-slot="password-input-toggle"]')!
    expect(input.type).toBe("password")
    expect(input.autocomplete).toBe("current-password")
    expect(toggle.getAttribute("aria-label")).toBe("Show password")
    expect(toggle.getAttribute("aria-controls")).toBe("pw")
    act(() => toggle.click())
    expect(input.type).toBe("text")
    expect(toggle.getAttribute("aria-label")).toBe("Hide password")
  })

  // A browser ignores "off" in a password field and fills in the saved login.
  it("keeps the saved login out of a secret that is no login", () => {
    const input = render(<PasswordInput autoComplete="off" />).querySelector("input")!
    expect(input.autocomplete).toBe("new-password")
    for (const name of ["data-1p-ignore", "data-lpignore", "data-bwignore", "data-form-type"])
      expect(input.hasAttribute(name), name).toBe(true)
  })
})

function type(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  act(() => {
    setter.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}
function key(el: HTMLElement, k: string) {
  const event = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })
  act(() => {
    el.dispatchEvent(event)
  })
  return event
}

describe("PaginationPageField", () => {
  it("goes to the page typed on Enter, clamped to the range", () => {
    const pages: number[] = []
    const el = render(<PaginationPageField page={2} pageCount={12} onPageChange={(p) => pages.push(p)} />)
    const input = el.querySelector("input")!
    expect(input.value).toBe("2")
    expect(input.getAttribute("aria-label")).toBe("Go to page")
    type(input, "７")
    key(input, "Enter")
    type(input, "99")
    key(input, "Enter")
    type(input, "abc")
    key(input, "Enter")
    expect(pages).toEqual([7, 12])
    expect(input.value).toBe("2")
  })
})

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

describe("toast.progress", () => {
  it("draws a bar that moves with the same id and gives way to the result", async () => {
    render(<Toaster />)
    let id = ""
    act(() => {
      id = toast.progress("Uploading", { description: "Counting files" })
    })
    // No amount yet: the loading spinner, no bar.
    expect(document.querySelector('[data-slot="toast-progress"]')).toBeNull()
    expect(document.querySelector('[data-slot="toast-icon"]')).not.toBeNull()
    act(() => {
      toast.progress("Uploading", { id, progress: 40, description: "48 of 120 files" })
    })
    const bar = document.querySelector('[data-slot="toast-progress"]')!
    expect(bar.getAttribute("aria-valuenow")).toBe("40")
    expect(bar.getAttribute("aria-label")).toBe("Uploading")
    expect(document.querySelectorAll('[data-slot="toast"]').length).toBe(1)
    act(() => {
      toast.success("Uploaded", { id })
    })
    expect(document.querySelector('[data-slot="toast-progress"]')).toBeNull()
    expect(document.querySelector('[data-slot="toast-title"]')!.textContent).toBe("Uploaded")
    act(() => toast.dismiss())
  })
})

describe("toast.promise", () => {
  const text = (slot: string) => document.querySelector(`[data-slot="toast-${slot}"]`)?.textContent ?? null

  it("shows a bare string as the title, as Sonner does (V3R6-cc-003)", async () => {
    render(<Toaster />)
    let resolve!: () => void
    const p = new Promise<void>((r) => (resolve = r))
    act(() => {
      toast.promise(p, { loading: "Starting the session…", success: "Session started." })
    })
    expect(text("title")).toBe("Starting the session…")
    expect(text("description")).toBeNull()
    await act(async () => {
      resolve()
      await p
    })
    expect(text("title")).toBe("Session started.")
    expect(text("description")).toBeNull()
    act(() => toast.dismiss())
  })
})

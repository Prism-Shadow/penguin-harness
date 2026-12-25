// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"

import { AlertBanner, AlertDescription } from "../src/components/alert"
import { UsageBar, UsageBarLegend, UsageBarTrack, usageBarPlaces } from "../src/components/usage-bar"
import { LoadingDots } from "../src/components/spinner"
import { Toaster, toast } from "../src/components/toast"
import { BreadcrumbTrail } from "../src/components/breadcrumb"
import { KitProvider } from "../src/components/kit-provider"
import { TagInputItem } from "../src/components/tag-input"
import { PaginationPageField } from "../src/components/pagination"
import { PasswordInput } from "../src/components/password-input"
import { GlideHighlight } from "../src/components/glide-highlight"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView ??= () => {}
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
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

  it("leaves the caret where it was when the text is shown", () => {
    const el = render(<PasswordInput defaultValue="secret" />)
    const input = el.querySelector("input")!
    // As browsers do it: a field that changes its type starts over with its caret.
    const type = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "type")!
    Object.defineProperty(input, "type", {
      configurable: true,
      get: () => type.get!.call(input),
      set: (value) => {
        type.set!.call(input, value)
        input.setSelectionRange(0, 0)
      },
    })
    input.focus()
    input.setSelectionRange(2, 4)
    act(() => el.querySelector<HTMLButtonElement>('[data-slot="password-input-toggle"]')!.click())
    expect(input.type).toBe("text")
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 4])
  })

  // A browser ignores "off" in a password field and fills in the saved login.
  it("keeps the saved login out of a secret that is no login", () => {
    const input = render(<PasswordInput autoComplete="off" />).querySelector("input")!
    expect(input.autocomplete).toBe("new-password")
    for (const name of ["data-1p-ignore", "data-lpignore", "data-bwignore", "data-form-type"])
      expect(input.hasAttribute(name), name).toBe(true)
  })

  it("follows a controlled visible prop and reports presses", () => {
    const calls: boolean[] = []
    const el = render(
      <KitProvider locale="zh">
        <PasswordInput visible={false} onVisibleChange={(v) => calls.push(v)} />
      </KitProvider>
    )
    const toggle = el.querySelector<HTMLButtonElement>('[data-slot="password-input-toggle"]')!
    act(() => toggle.click())
    expect(calls).toEqual([true])
    expect(el.querySelector("input")!.type).toBe("password")
    expect(toggle.getAttribute("aria-label")).toBe("显示密码")
  })

  it("keeps focus in the field when the eye is pressed with a pointer", () => {
    const el = render(<PasswordInput defaultValue="secret" />)
    const toggle = el.querySelector<HTMLButtonElement>('[data-slot="password-input-toggle"]')!
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true })
    toggle.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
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

  it("puts the current page back on Escape and stops the Escape there", () => {
    const el = render(<PaginationPageField page={4} pageCount={9} onPageChange={() => {}} />)
    const input = el.querySelector("input")!
    type(input, "8")
    expect(input.value).toBe("8")
    const esc = key(input, "Escape")
    expect(esc.defaultPrevented).toBe(true)
    expect(input.value).toBe("4")
    expect(key(input, "Escape").defaultPrevented).toBe(false)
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

  it("shows the whole trail when it fits", () => {
    const el = render(<BreadcrumbTrail items={[{ label: "a", href: "/" }, { label: "b", href: "/b" }, { label: "c" }]} />)
    expect(el.querySelector("nav")!.hasAttribute("data-folded")).toBe(false)
    expect(el.querySelector('[data-slot="breadcrumb-list"]')!.textContent).toBe("abc")
  })
})

describe("AlertBanner", () => {
  it("says which edge of its area it stands at, the top one unless told", () => {
    const el = render(
      <>
        <AlertBanner>One</AlertBanner>
        <AlertBanner side="bottom">Two</AlertBanner>
      </>
    )
    const sides = [...el.querySelectorAll<HTMLElement>("[data-slot=alert-banner]")].map((banner) => banner.dataset.side)
    expect(sides).toEqual(["top", "bottom"])
  })

  it("is a status region with Alert's variant classes", () => {
    const el = render(
      <AlertBanner variant="warning">
        <AlertDescription>Read-only</AlertDescription>
      </AlertBanner>
    )
    const banner = el.querySelector('[data-slot="alert-banner"]')!
    expect(banner.getAttribute("role")).toBe("status")
    expect(banner.className).toContain("pk-alert-variant-warning")
    expect(banner.className).toContain("pk-alert-banner")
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

  it("titles a rejection with no error option generically", async () => {
    render(<Toaster />)
    const p = Promise.reject(new Error("x"))
    await act(async () => {
      await toast.promise(p, { loading: "Syncing…", success: "Synced" }).catch(() => {})
    })
    expect(text("title")).toBe("Something went wrong")
    expect(text("description")).toBeNull()
    act(() => toast.dismiss())
  })
})

describe("UsageBar", () => {
  it("places parts in proportion and holds a sliver at the floor", () => {
    const places = usageBarPlaces(
      [
        { key: "a", value: 1000 },
        { key: "zero", value: 0 },
        { key: "b", value: 1 },
      ],
      2
    )
    expect(places.map((p) => p.key)).toEqual(["a", "b"])
    expect(places[1].width).toBe(2)
    expect(places[0].width).toBeCloseTo(98)
    expect(usageBarPlaces([{ key: "a", value: 50 }], 0, 50)[0].width).toBe(50)
  })

  it("is an image named by its parts without a legend, and hides the track behind one", () => {
    const items = [
      { key: "s", label: "Sessions", value: 3, display: "3 GB" },
      { key: "m", label: "Models", value: 1, display: "1 GB" },
    ]
    let el = render(<UsageBar label="Storage" items={items} />)
    const track = el.querySelector('[data-slot="usage-bar-track"]')!
    expect(track.getAttribute("role")).toBe("img")
    expect(track.getAttribute("aria-label")).toBe("Storage: Sessions 3 GB, Models 1 GB")
    act(() => root?.unmount())
    el = render(
      <UsageBar label="Storage" items={items}>
        <UsageBarTrack />
        <UsageBarLegend />
      </UsageBar>
    )
    expect(el.querySelector('[data-slot="usage-bar-track"]')!.getAttribute("aria-hidden")).toBe("true")
    expect(el.querySelectorAll('[data-slot="usage-bar-legend-item"]').length).toBe(2)
  })

  it("lists a part of zero only when asked, and gives it no room in the track", () => {
    const items = [
      { key: "s", label: "Sessions", value: 3 },
      { key: "m", label: "Models", value: 0 },
    ]
    const legend = (showEmpty: boolean) => {
      const el = render(
        <UsageBar label="Storage" items={items}>
          <UsageBarTrack />
          <UsageBarLegend showEmpty={showEmpty} />
        </UsageBar>
      )
      const count = (slot: string) => el.querySelectorAll(`[data-slot="${slot}"]`).length
      const found = [count("usage-bar-legend-item"), count("usage-bar-segment")]
      act(() => root?.unmount())
      return found
    }
    expect(legend(false)).toEqual([1, 1])
    expect(legend(true)).toEqual([2, 1])
  })

  it("reads its name in zh with Chinese punctuation", () => {
    const el = render(
      <KitProvider locale="zh">
        <UsageBar
          label="penguin-harness 的各 Agent 花费"
          items={[
            { key: "coder", label: "编码者", value: 42, display: "$42.00" },
            { key: "reviewer", label: "审查者", value: 18, display: "$18.00" },
          ]}
        />
      </KitProvider>
    )
    expect(el.querySelector('[data-slot="usage-bar-track"]')!.getAttribute("aria-label")).toBe(
      "penguin-harness 的各 Agent 花费：编码者 $42.00，审查者 $18.00"
    )
  })
})

describe("LoadingDots", () => {
  it("is a status named Loading in the kit's language, overridable", () => {
    let el = render(
      <KitProvider locale="zh">
        <LoadingDots />
      </KitProvider>
    )
    const dots = el.querySelector('[data-slot="loading-dots"]')!
    expect(dots.getAttribute("role")).toBe("status")
    expect(dots.getAttribute("aria-label")).toBe("加载中")
    expect(dots.querySelectorAll('[aria-hidden]').length).toBe(3)
    act(() => root?.unmount())
    el = render(<LoadingDots aria-label="Assistant is writing" />)
    expect(el.querySelector('[data-slot="loading-dots"]')!.getAttribute("aria-label")).toBe("Assistant is writing")
  })
})

describe("GlideHighlight", () => {
  it("moves one hidden fill to the hovered item and hides it on leave", () => {
    const el = render(
      <GlideHighlight>
        <a href="#a">A</a>
        <a href="#b">B</a>
      </GlideHighlight>
    )
    const box = el.querySelector<HTMLElement>("[data-slot=glide-highlight]")!
    const fill = el.querySelector<HTMLElement>("[data-slot=glide-highlight-fill]")!
    const [a, b] = el.querySelectorAll("a")
    // React listens for pointerover as mouseover-like bubbling events; pointerleave via pointerout.
    const over = (t: Element) => act(() => void t.dispatchEvent(new MouseEvent("pointerover", { bubbles: true })))
    // jsdom lays nothing out: give the links a box, B to the right of A.
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth")!
    const rect = Element.prototype.getBoundingClientRect
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 40 })
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const x = this.textContent === "B" ? 48 : 0
      return { x, y: 0, left: x, top: 0, right: x + 40, bottom: 40, width: 40, height: 40, toJSON() {} } as DOMRect
    }
    const snaps = new MutationObserver(() => {})
    snaps.observe(fill, { attributes: true, attributeFilter: ["data-snap"] })
    try {
      expect(fill.getAttribute("aria-hidden")).toBe("true")
      expect(box.hasAttribute("data-indicator")).toBe(false)
      over(b)
      expect(box.hasAttribute("data-indicator")).toBe(true)
      expect(fill.style.getPropertyValue("--indicator-x")).toBe("48px")
      // The first item it reaches it enters in place (a snap); only moves between items glide.
      expect(snaps.takeRecords().length).toBeGreaterThan(0)
      over(a)
      expect(fill.style.getPropertyValue("--indicator-x")).toBe("0px")
      expect(snaps.takeRecords()).toHaveLength(0)
      act(() => void box.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body })))
      expect(box.hasAttribute("data-indicator")).toBe(false)
    } finally {
      snaps.disconnect()
      Object.defineProperty(HTMLElement.prototype, "offsetWidth", width)
      Element.prototype.getBoundingClientRect = rect
    }
  })
})

describe("TagInputItem", () => {
  it("names its remove button with the tag in Chinese quotes in zh", () => {
    const el = render(
      <KitProvider locale="zh">
        <TagInputItem onRemove={() => {}}>阅读 Issue</TagInputItem>
      </KitProvider>
    )
    expect(el.querySelector('[data-slot="tag-input-item-remove"]')!.getAttribute("aria-label")).toBe("移除「阅读 Issue」")
  })
})

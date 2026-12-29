// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "../src/components/resizable"

// The panel library focuses a divider that is pressed with the mouse and blurs it after the drag.
declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  HTMLElement.prototype.setPointerCapture ??= () => {}
})

// Two panels of 300 px in a row, the divider between them at 300. The library measures as it mounts.
const boxOf = (el: Element): [x: number, width: number] => {
  if (el.matches('[data-slot="resizable-handle"]')) return [300, 1]
  if (el.matches('[data-slot="resizable-panel"]')) return el.previousElementSibling ? [301, 300] : [0, 300]
  return [0, 601]
}

beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const [x, width] = boxOf(this)
    return { x, y: 0, left: x, top: 0, width, height: 200, right: x + width, bottom: 200 } as DOMRect
  })
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return boxOf(this)[1]
  })
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
    return boxOf(this)[0]
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function row() {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  let handed: HTMLDivElement | null = null
  act(() =>
    root!.render(
      <>
        <textarea defaultValue="one two" />
        <ResizablePanelGroup>
          <ResizablePanel>One</ResizablePanel>
          <ResizableHandle elementRef={(el) => void (handed = el)} />
          <ResizablePanel>Two</ResizablePanel>
        </ResizablePanelGroup>
      </>
    )
  )
  const handle = host.querySelector<HTMLElement>('[data-slot="resizable-handle"]')!
  expect(handed).toBe(handle)
  return { handle, text: host.querySelector("textarea")! }
}

const pointer = (el: Element, type: string, clientX: number) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX, clientY: 100 })
  Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: "mouse" } })
  act(() => void el.dispatchEvent(event))
}

const drag = (handle: HTMLElement) => {
  pointer(handle, "pointerdown", 300)
  expect(handle.getAttribute("data-separator")).toBe("active")
  pointer(handle, "pointermove", 340)
  pointer(handle, "pointerup", 340)
  expect(handle.getAttribute("data-separator")).not.toBe("active")
}

describe("a divider dragged with the mouse", () => {
  it("leaves the focus where it was, which hears nothing of it", () => {
    const { handle, text } = row()
    text.focus()
    text.setSelectionRange(3, 3)
    const heard: string[] = []
    for (const type of ["focus", "blur"]) text.addEventListener(type, () => heard.push(type))
    drag(handle)
    expect(document.activeElement).toBe(text)
    expect(text.selectionStart).toBe(3)
    expect(heard).toEqual([])
  })

  it("keeps the focus it was given by the keyboard, and can still lose it", () => {
    const { handle } = row()
    act(() => handle.focus())
    drag(handle)
    expect(document.activeElement).toBe(handle)
    act(() => handle.blur())
    expect(document.activeElement).toBe(document.body)
  })
})

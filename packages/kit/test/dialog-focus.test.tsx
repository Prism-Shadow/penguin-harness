// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"

import { initialFocusOutsideFooter } from "../src/lib/focus"

// jsdom lays nothing out, so every element reports one client rect, as a rendered one would.
const rects = HTMLElement.prototype.getClientRects
afterEach(() => {
  HTMLElement.prototype.getClientRects = rects
  document.body.innerHTML = ""
})

function popup(html: string) {
  HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList
  const el = document.createElement("div")
  el.innerHTML = html
  document.body.append(el)
  return el
}

describe("initialFocusOutsideFooter", () => {
  it("passes over the dialog's own navigation and a tabbable scroll region for the first control", () => {
    const el = popup(`
      <nav><button id="nav">General</button></nav>
      <div tabindex="0" role="region" id="region"><input id="field" /></div>
      <div data-slot="dialog-footer"><button>Save</button></div>`)
    expect((initialFocusOutsideFooter(el) as HTMLElement).id).toBe("field")
  })

  it("falls back to the navigation when the dialog has no other control", () => {
    const el = popup(`<nav><button id="nav">General</button></nav><div data-slot="dialog-footer"><button>OK</button></div>`)
    expect((initialFocusOutsideFooter(el) as HTMLElement).id).toBe("nav")
  })

  it("never lands on a footer action", () => {
    const el = popup(`<p>Sure?</p><button data-slot="dialog-close" id="x">Close</button><div data-slot="dialog-footer"><button>Delete</button></div>`)
    expect((initialFocusOutsideFooter(el) as HTMLElement).id).toBe("x")
  })
})

describe("AlertDialogContent", () => {
  it("focuses the popup, not a footer action, when every control is in the footer", async () => {
    const React = await import("react")
    const { act } = React
    const { createRoot } = await import("react-dom/client")
    const { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogTitle } =
      await import("../src/components/alert-dialog")
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(
        <AlertDialog defaultOpen>
          <AlertDialogContent>
            <AlertDialogTitle>Delete the worktree?</AlertDialogTitle>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction>Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })
    const active = document.activeElement as HTMLElement
    expect(active.getAttribute("data-slot")).toBe("alert-dialog-content")
    act(() => root.unmount())
  })
})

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
    el.tabIndex = -1
    expect(initialFocusOutsideFooter(el)).toBe(el)
  })

  it("starts on the window itself, not on the corner X, and on a close button of the content before either", () => {
    const el = popup(`<p id="text">Loading</p><button data-slot="dialog-close" id="x">Close</button>`)
    el.tabIndex = -1
    expect(initialFocusOutsideFooter(el)).toBe(el)
    el.querySelector("#text")!.innerHTML = `<button data-slot="dialog-close" id="done">Done</button>`
    expect((initialFocusOutsideFooter(el) as HTMLElement).id).toBe("done")
  })

  it("passes over a '?' for the first control, and starts on the window itself when that is all there is", () => {
    const el = popup(`<h2>Defaults <button data-slot="info-popover-trigger" id="help">?</button></h2><p id="body"></p>
      <div data-slot="dialog-footer"><button>Done</button></div>`)
    el.tabIndex = -1
    expect(initialFocusOutsideFooter(el)).toBe(el)
    el.querySelector("#body")!.innerHTML = `<button id="first">Chat model</button>`
    expect((initialFocusOutsideFooter(el) as HTMLElement).id).toBe("first")
  })

  it("skips getClientRects on nav and close buttons when a main control is visible", () => {
    let rectCalls = 0
    HTMLElement.prototype.getClientRects = function (this: HTMLElement) {
      rectCalls += 1
      return [{}] as unknown as DOMRectList
    }
    const el = document.createElement("div")
    el.innerHTML = `
      <nav><button id="n1">A</button><button id="n2">B</button><button id="n3">C</button></nav>
      <button data-slot="dialog-close" id="x">Close</button>
      <input id="first" />
      <div data-slot="dialog-footer"><button>Save</button></div>`
    document.body.append(el)
    expect((initialFocusOutsideFooter(el) as HTMLElement).id).toBe("first")
    expect(rectCalls).toBe(1)
  })

  it("falls back to an earlier visible nav control in DOM order when no leaf container exists", () => {
    const el = popup(`
      <nav><button id="nav-first">Nav</button></nav>
      <div tabindex="0" id="outer"><nav><button id="nav-inner">Inner</button></nav></div>
      <div data-slot="dialog-footer"><button>Save</button></div>`)
    expect((initialFocusOutsideFooter(el) as HTMLElement).id).toBe("nav-first")
  })
})

describe("incrementFlag static ownership", () => {
  it("preserves statically rendered data attributes across cleanup and still ref-counts dynamic flags", async () => {
    const { incrementFlag } = await import("../src/lib/dom-flag")
    const host = document.createElement("div")
    host.setAttribute("data-has-description", "")
    const releaseStatic = incrementFlag(host, "data-has-description")
    releaseStatic()
    expect(host.hasAttribute("data-has-description")).toBe(true)

    const releaseA = incrementFlag(host, "data-has-body")
    const releaseB = incrementFlag(host, "data-has-body")
    expect(host.hasAttribute("data-has-body")).toBe(true)
    releaseA()
    expect(host.hasAttribute("data-has-body")).toBe(true)
    releaseB()
    expect(host.hasAttribute("data-has-body")).toBe(false)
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

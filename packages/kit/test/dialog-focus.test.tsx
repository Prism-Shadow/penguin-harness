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

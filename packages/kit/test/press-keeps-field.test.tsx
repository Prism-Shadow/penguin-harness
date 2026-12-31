// @vitest-environment jsdom
import { afterEach, expect, test } from "vitest"
import "../src/lib/return-focus"

afterEach(() => document.body.replaceChildren())

/** The mouse presses a menu's button while somebody writes: whether the field keeps the focus. */
function pressKeepsField(outside: string, pointerType = "mouse") {
  document.body.innerHTML = `<textarea></textarea><div class="${outside}"><button aria-haspopup="menu">Menu</button></div>`
  document.querySelector("textarea")!.focus()
  const button = document.querySelector("button")!
  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType }))
  const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true, detail: 1 })
  button.dispatchEvent(press)
  return press.defaultPrevented
}

test("a press on a menu's button leaves the focus with the field", () => {
  expect(pressKeepsField("style-penguin")).toBe(true)
})

test("a button that the kit does not draw is left to the browser", () => {
  expect(pressKeepsField("")).toBe(false)
})

test("a press with a finger is the browser's, and breaks nothing", () => {
  const seen: unknown[] = []
  const note = (event: ErrorEvent) => void seen.push(event.error)
  window.addEventListener("error", note)
  expect(pressKeepsField("style-penguin", "touch")).toBe(false)
  window.removeEventListener("error", note)
  expect(seen).toEqual([])
})

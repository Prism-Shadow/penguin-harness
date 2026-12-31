// @vitest-environment jsdom
/**
 * A toast goes with the button in it that was pressed (toast.tsx).
 *
 * - Given someone typing in a field, when they press the toast's action or its cross with the mouse,
 *   the browser leaves the keyboard in the field.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { Toaster, toast } from "../src/components/toast"

let root: Root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  root = createRoot(document.body.appendChild(document.createElement("div")))
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it("leaves the keyboard where it is when a button in the toast is pressed", async () => {
  const undo = vi.fn()
  await act(async () => root.render(<Toaster closeButton />))
  await act(async () => void toast("Changed", { action: { label: "Undo", onClick: undo } }))
  const buttons = document.querySelectorAll<HTMLElement>("[data-slot=toast-action], [data-slot=toast-close]")
  expect(buttons).toHaveLength(2)
  for (const button of buttons) {
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true })
    act(() => void button.dispatchEvent(press))
    // What moves the focus is the browser's own handling of the press.
    expect(press.defaultPrevented).toBe(true)
  }
  await act(async () => buttons[0]!.click())
  expect(undo).toHaveBeenCalledOnce()
})

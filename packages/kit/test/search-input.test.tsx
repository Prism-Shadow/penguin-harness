// @vitest-environment jsdom
/** SearchInput and PasswordInput are InputGroups under their own slot names: what the group does for its control, they do too. */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, expect, test } from "vitest"

import { PasswordInput } from "../src/components/password-input"
import { SearchInput } from "../src/components/search-input"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
})

test.each([
  ["search-input", SearchInput],
  ["password-input", PasswordInput],
])("%s shows its focus ring while the caret is in it", (slot, Field) => {
  const box = document.body.appendChild(document.createElement("div"))
  root = createRoot(box)
  act(() => root!.render(<Field aria-label="Field" />))
  const field = box.querySelector<HTMLElement>(`[data-slot=${slot}]`)!
  const input = field.querySelector("input")!
  act(() => input.focus())
  expect(field.hasAttribute("data-control-focus-visible")).toBe(true)
  act(() => input.blur())
  expect(field.hasAttribute("data-control-focus-visible")).toBe(false)
})

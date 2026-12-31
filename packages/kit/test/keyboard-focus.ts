import { vi } from "vitest"

/** jsdom never matches `:focus-visible`: here whatever has the focus has it from the keyboard. */
export function focusIsVisible() {
  const real = Element.prototype.matches
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
    return selector === ":focus-visible" ? this === document.activeElement : real.call(this, selector)
  })
}

import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

const css = readFileSync(new URL("../src/styles/style-penguin.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")

// An open menu or popover puts focus guards beside its button. A button pulled to the edge as its
// box's :first-child or :last-child would lose the pull and jump, so those rules count past them.
it("pulls no button to the edge by a selector that an open menu breaks", () => {
  const pulled = [...css.matchAll(/([^{};]*\.pk-button[^{};]*:(?:first|last|only)-child[^{};]*)\{([^{}]*)\}/g)]
    .filter(([, selector, body]) => /-m[se]-|margin-inline-(?:start|end):[^;]*-\d/.test(body) && /\.pk-button[\w-]*\)?:(?:first|last|only)-child/.test(selector))
    .map(([, selector]) => selector.trim())
  expect(pulled).toEqual([])
})

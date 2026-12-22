/**
 * A fade-through (DESIGN.md §Motion): one text takes another's place in a box that stays.
 * Under reduced motion the panels of Tabs and Dock cut: nothing outranks the kit's global jump.
 */
import { describe, expect, it } from "vitest"
import { panelFadeThrough } from "../src/lib/presence"

describe("fade-through", () => {
  it("lets the reduced-motion jump cut the panels", () => {
    expect(panelFadeThrough).not.toMatch(/motion-reduce:\S*(duration|ease)-/)
  })
})

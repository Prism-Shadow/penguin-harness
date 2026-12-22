import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// DESIGN.md §Elevation on Fluent 2 (.review/home-lab/ELEVATION-FLUENT.md §2.4): each surface takes
// its one level of the ramp. Menus and flyouts 16, tooltips and toasts 8, sheets and drawers 28
// (64 in dark), dialogs 64 over a Smoke scrim with no blur, interactive cards 4 → 8.
const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")
const toast = readFileSync(fileURLToPath(new URL("../src/components/toast.tsx", import.meta.url)), "utf8")

function rule(selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const m = css.match(new RegExp(`\\n\\s*${escaped} \\{\\n(?:\\s*/\\*[\\s\\S]*?\\*/\\n)?\\s*@apply ([^;]+);`))
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1]!.split(/\s+/)
}
const shadows = (classes: string[]) => classes.filter((c) => /(^|:)shadow-/.test(c))

describe("surface levels", () => {
  it.each([
    ".pk-popover-content",
    ".pk-hover-card-content",
    // The menus share one surface rule: context, dropdown and menubar menus and their submenus.
    ".pk-context-menu-content, .pk-context-menu-sub-content, .pk-dropdown-menu-content, .pk-dropdown-menu-sub-content, .pk-menubar-content, .pk-menubar-sub-content",
    ".pk-select-content",
    ".pk-combobox-content",
  ])("%s is a flyout at shadow-16", (selector) => {
    expect(shadows(rule(selector))).toEqual(["shadow-16"])
  })

  it.each([".pk-dialog-content", ".pk-alert-dialog-content"])("%s is a dialog at shadow-64", (selector) => {
    expect(shadows(rule(selector))).toEqual(["shadow-64"])
  })

  it.each([".pk-sheet-content", ".pk-drawer-popup", ".pk-floating-panel-content"])(
    "%s is a panel at shadow-28, 64 in dark",
    (selector) => {
      expect(shadows(rule(selector))).toEqual(["shadow-28", "dark:shadow-64"])
    }
  )

  it("tooltips and toasts are at shadow-8", () => {
    expect(shadows(rule(".pk-tooltip-content"))).toEqual(["shadow-8"])
    expect(toast).toMatch(/pk-toast [^"]*\bshadow-8\b/)
    expect(toast).not.toMatch(/pk-toast [^"]*\bshadow-lg\b/)
  })

  it("an interactive card lifts from 4 to 8; a flat card has no shadow", () => {
    expect(shadows(rule(".pk-card[data-interactive], .pk-entity-card:has(.pk-entity-card-link), .pk-item[data-interactive]"))).toEqual(["shadow-4", "hover:shadow-8", "active:shadow-4"])
    expect(shadows(rule(".pk-card"))).toEqual([])
  })

  it("the segmented thumb is at control elevation; the sidebar's current item is a fill, not a lift", () => {
    for (const sel of [".pk-sidebar-menu-button", ".pk-sidebar-menu-sub-button"])
      expect(rule(sel).filter((c) => /shadow/.test(c))).toEqual([])
    // The chip that slides to the chosen option, and the option's own chip before it is placed.
    const chips = ".pk-segmented-indicator, .pk-segmented:not([data-indicator]) > .pk-segmented-item[data-checked]"
    expect(shadows(rule(chips))).toEqual(["shadow-2"])
  })
})

describe("modal scrim", () => {
  it.each([".pk-dialog-overlay", ".pk-alert-dialog-overlay", ".pk-sheet-overlay", ".pk-drawer-overlay"])(
    "%s is Smoke, a dim with no blur",
    (selector) => {
      const classes = rule(selector)
      expect(classes).toContain("bg-overlay")
      expect(classes.filter((c) => /blur/.test(c))).toEqual([])
    }
  )
})

describe("forced colours", () => {
  it("every floating surface carries a transparent border", () => {
    const list = css.match(/:is\(([^)]*)\) \{\n\s*@apply border border-transparent;/)?.[1] ?? ""
    for (const s of [".pk-dialog-content", ".pk-alert-dialog-content", ".pk-popover-content", ".pk-dropdown-menu-content", ".pk-select-content", ".pk-combobox-content", ".pk-tooltip-content"]) {
      expect(list.split(/,\s*/)).toContain(s)
    }
  })
})

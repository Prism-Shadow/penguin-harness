import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Item } from "../src/components/item"
import { ModelSelectorBadges, ModelSelectorName } from "../src/components/model-selector"

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8")
const css = read("../src/styles/style-penguin.css")
const tokens = read("../src/styles/tokens.css")
const select = read("../src/components/select.tsx")
const classes = (html: string) => [...html.matchAll(/class="([^"]+)"/g)].map((m) => m[1]!.split(" "))
const dark = tokens.slice(tokens.indexOf("\n.dark {"))

describe("dark plane steps (d7 K1-01, DK)", () => {
  it("lifts muted and secondary to 0.335 in dark and leaves light at 0.97", () => {
    expect(dark).toMatch(/--muted: oklch\(0\.335 0 0\);/)
    expect(dark).toMatch(/--secondary: oklch\(0\.335 0 0\);/)
    expect(tokens).toMatch(/--muted: oklch\(0\.97 0 0\);/)
  })

  it("declares the flyout step on the dark root", () => {
    expect(dark).toMatch(/--flyout: color-mix\(in oklab, var\(--popover\), var\(--foreground\) 5%\);/)
  })

  it("puts menus, lists and popovers on the flyout, not dialogs or sheets", () => {
    const m = css.match(/\n\s*:is\(([^)]+)\):is\(\.dark \*\) \{\n\s*--popover: var\(--flyout\);/)
    expect(m).not.toBeNull()
    const list = m![1]!.split(/,\s*/)
    expect(list).toEqual(expect.arrayContaining([".pk-select-content", ".pk-popover-content", ".pk-dropdown-menu-content", ".pk-combobox-content"]))
    expect(list).not.toContain(".pk-dialog-content")
    expect(list).not.toContain(".pk-sheet-content")
    expect(list).not.toContain(".pk-tooltip-content")
  })

  it("steps a submenu one more and drops the sub-contents' own dark fills", () => {
    expect(css).toMatch(
      /:is\(\.pk-dropdown-menu-sub-content, \.pk-context-menu-sub-content, \.pk-menubar-sub-content\):is\(\.dark \*\) \{\n\s*--popover: color-mix\(in oklab, var\(--flyout\), var\(--foreground\) 5%\);/
    )
    expect(css).not.toMatch(/dark:\[--scroll-hint-surface:color-mix/)
  })

  it("gives the calendar's band and today a local muted step in dark", () => {
    expect(css).toMatch(/\.pk-calendar:is\(\.dark \*\) \{\n\s*--muted: color-mix\(in oklab, var\(--popover\), var\(--foreground\) 10%\);/)
  })
})

describe("model option row (d7 K1-02, K1-03)", () => {
  it("never wraps the name and lets the badges collapse from the end", () => {
    const [wrapName, badges, plain] = classes(
      renderToStaticMarkup(
        <>
          <ModelSelectorName wrap>DeepSeek V4.1 Flash</ModelSelectorName>
          <ModelSelectorBadges>x</ModelSelectorBadges>
          <ModelSelectorName>DeepSeek V4.1 Flash</ModelSelectorName>
        </>
      )
    )
    expect(wrapName).not.toContain("wrap-break-word")
    expect(wrapName).toEqual(expect.arrayContaining(["truncate", "shrink"]))
    expect(badges).not.toContain("shrink-0")
    expect(css).toMatch(/\.pk-model-selector-badges \{\s*@apply gap-1 flex-wrap h-5 overflow-hidden shrink-\[99999\];/)
    // K1-03: the trigger's name takes its content width (basis auto, not 0).
    expect(plain).toContain("flex-auto")
    expect(plain).not.toContain("flex-1")
  })
})

describe("select over its trigger (d7 K1-04)", () => {
  it("has no 1px pad beside the transparent border", () => {
    expect(select).not.toContain("data-[align-trigger=true]:px-px")
  })
})

describe("interactive cards (d7 K1-06, DM)", () => {
  it("marks an interactive Item and leaves a plain one flat", () => {
    expect(renderToStaticMarkup(<Item interactive>t</Item>)).toContain('data-interactive=""')
    expect(renderToStaticMarkup(<Item>t</Item>)).not.toContain("data-interactive")
  })

  it("gives Card, a stretched EntityCard and an interactive Item one recipe", () => {
    expect(css).toMatch(/\.pk-card\[data-interactive\], \.pk-entity-card:has\(\.pk-entity-card-link\), \.pk-item\[data-interactive\] \{\n\s*@apply relative shadow-none;/)
    // Its ring is the one of the shared rule at the top of the sheet.
    expect(css).toMatch(/\.pk-card\[data-interactive\]:has\(:focus-visible\),\n\s*\.pk-entity-card:has\(\.pk-entity-card-link\):has\(:focus-visible\),\n\s*\.pk-item\[data-interactive\]:has\(:focus-visible\) \{\n\s*@apply ring-2 ring-ring;/)
    expect(css).not.toMatch(/\.pk-entity-card:has\(\.pk-entity-card-link\) \{\n\s*@apply hover:bg-muted/)
  })
})

describe("sidebar current item (d7 K1-07, then the owner's reference sidebar)", () => {
  it("is the sidebar's light, hover and pressed parts of it, in both modes, with no weight of its own", () => {
    const n = css.match(/\.pk-sidebar-menu-button \{[\s\S]*?@apply ([^;]+);/)![1]!.split(/\s+/)
    const s = css.match(/\.pk-sidebar-menu-sub-button \{[\s\S]*?@apply ([^;]+);/)![1]!.split(/\s+/)
    for (const c of [n, s]) {
      expect(c).toContain("data-active:bg-sidebar-accent")
      expect(c).toContain("active:bg-sidebar-accent/75")
      // `data-active` adds no weight, so a plain `hover:` would take the current row's fill away.
      expect(c).toContain("not-data-active:hover:bg-sidebar-accent/50")
      expect(c).not.toContain("hover:bg-sidebar-accent/50")
      expect(c).not.toContain("data-active:font-medium")
      expect(c.filter((x) => /^(dark:)?data-active:(bg-background|bg-muted|shadow|inset-ring)/.test(x))).toEqual([])
    }
  })
})

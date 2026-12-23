import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// DESIGN.md §Elevation: depth follows Microsoft Fluent 2 (.review/home-lab/ELEVATION-FLUENT.md).
// The shadow ramp is Fluent's createShadowTokens geometry on two colours that dark doubles; the
// planes lighten upward in dark; the scrim is Smoke at 30%.
const style = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/styles/${name}`, import.meta.url)), "utf8")
const tokens = style("tokens.css")

// The token rule for a selector: tokens.css has several `:root` rules (motion, springs); the
// colour one is the one that declares --background.
function block(selector: string) {
  let start = tokens.indexOf(`\n${selector} {`)
  while (start >= 0) {
    const body = tokens.slice(start, tokens.indexOf("\n}", start))
    if (body.includes("--background:")) return body
    start = tokens.indexOf(`\n${selector} {`, start + 1)
  }
  throw new Error(`no ${selector} colour block`)
}
const root = block(":root")
const dark = block(".dark")
const shadows = tokens.slice(tokens.indexOf("@theme static {"), tokens.indexOf("}", tokens.indexOf("@theme static {")))

function value(scope: string, name: string) {
  const m = scope.match(new RegExp(`\\n\\s*${name}:\\s*([^;]+);`))
  if (!m) throw new Error(`no ${name}`)
  return m[1]!.trim()
}
const lightness = (v: string) => Number(v.match(/^oklch\(([\d.]+)/)?.[1])
const alpha = (v: string) => Number(v.match(/\/\s*([\d.]+)\)$/)?.[1])

describe("Fluent shadow ramp", () => {
  it.each([
    ["--shadow-2", "0 0 2px var(--shadow-ambient), 0 1px 2px var(--shadow-key)"],
    ["--shadow-4", "0 0 2px var(--shadow-ambient), 0 2px 4px var(--shadow-key)"],
    ["--shadow-8", "0 0 2px var(--shadow-ambient), 0 4px 8px var(--shadow-key)"],
    ["--shadow-16", "0 0 2px var(--shadow-ambient), 0 8px 16px var(--shadow-key)"],
    ["--shadow-28", "0 0 8px var(--shadow-ambient), 0 14px 28px var(--shadow-key)"],
    ["--shadow-64", "0 0 8px var(--shadow-ambient), 0 32px 64px var(--shadow-key)"],
    ["--shadow-sheet", "0 0 2px var(--shadow-ambient-soft), 0 1px 2px var(--shadow-key-soft)"],
  ])("%s has Fluent's geometry", (name, geometry) => {
    expect(value(shadows, name)).toContain(geometry)
  })

  it.each([
    ["--shadow-2xs", "0 1px 2px"],
    ["--shadow-xs", "0 1px 2px"],
    ["--shadow-sm", "0 2px 4px"],
    ["--shadow-md", "0 8px 16px"],
    ["--shadow-lg", "0 14px 28px"],
    ["--shadow-xl", "0 32px 64px"],
    ["--shadow-2xl", "0 32px 64px"],
  ])("Tailwind's %s aliases the ramp", (name, key) => {
    expect(value(shadows, name)).toContain(`${key} var(--shadow-key)`)
  })

  it("doubles both colours in dark", () => {
    expect([alpha(value(root, "--shadow-ambient")), alpha(value(root, "--shadow-key"))]).toEqual([0.12, 0.14])
    expect([alpha(value(dark, "--shadow-ambient")), alpha(value(dark, "--shadow-key"))]).toEqual([0.24, 0.28])
    expect([alpha(value(root, "--shadow-ambient-soft")), alpha(value(root, "--shadow-key-soft"))]).toEqual([0.06, 0.07])
    expect([alpha(value(dark, "--shadow-ambient-soft")), alpha(value(dark, "--shadow-key-soft"))]).toEqual([0.12, 0.14])
  })

  it("keeps --shadow-soft resolving as an alias", () => {
    expect(value(root, "--shadow-soft")).toBe("var(--shadow-key)")
  })
})

describe("planes", () => {
  it("are white on grey chrome in light", () => {
    expect(lightness(value(root, "--chrome"))).toBe(0.935)
    for (const name of ["--background", "--card", "--popover"]) expect(lightness(value(root, name))).toBe(1)
    expect(value(root, "--sidebar")).toBe("var(--chrome)")
  })

  it("lighten upward in dark: chrome < recessed < sheet < card = popover", () => {
    const ladder = ["--chrome", "--surface", "--background", "--card"].map((n) => lightness(value(dark, n)))
    expect(ladder).toEqual([0.145, 0.191, 0.239, 0.281])
    expect(lightness(value(dark, "--popover"))).toBe(lightness(value(dark, "--card")))
    // Chrome to sheet clears the 0.05 floor; muted and secondary fills sit above the card.
    expect(ladder[2]! - ladder[0]!).toBeGreaterThanOrEqual(0.05)
    expect(lightness(value(dark, "--muted"))).toBeGreaterThan(ladder[3]!)
  })

  it("hover and pressed are translucent washes", () => {
    expect(value(root, "--accent")).toBe("oklch(0 0 0 / 0.04)")
    expect(value(root, "--accent-pressed")).toBe("oklch(0 0 0 / 0.08)")
    expect(value(dark, "--accent")).toBe("oklch(1 0 0 / 0.06)")
    expect(value(dark, "--accent-pressed")).toBe("oklch(0 0 0 / 0.12)")
  })

  it("elevated surfaces keep a 1px edge, white in dark", () => {
    expect(value(root, "--edge")).toBe("oklch(0 0 0 / 0.1)")
    expect(value(dark, "--edge")).toBe("oklch(1 0 0 / 0.1)")
    expect(value(root, "--edge-soft")).toBe("oklch(0 0 0 / 0.06)")
    expect(value(dark, "--edge-soft")).toBe("oklch(1 0 0 / 0.07)")
  })
})

describe("scrim", () => {
  it("is Smoke, black at 30% in both modes", () => {
    expect(value(root, "--overlay")).toBe("oklch(0 0 0 / 0.3)")
    expect(value(dark, "--overlay")).toBe("oklch(0 0 0 / 0.3)")
  })
})

describe("theme-pack bridge planes", () => {
  const bridge = style("theme-pack.css")
  it.each([
    ["--chrome", "var(--ui-shell-field)"],
    ["--background", "var(--ui-shell-main-bg)"],
    ["--surface", "var(--ui-inset)"],
    ["--sidebar", "var(--chrome)"],
    ["--shadow-ambient", "var(--ui-shadow-ambient)"],
    ["--shadow-key", "var(--ui-shadow-key)"],
    ["--pk-shadow-4", "var(--ui-shadow-raised)"],
    ["--pk-shadow-16", "var(--ui-shadow-overlay)"],
    ["--pk-shadow-64", "var(--ui-shadow-modal)"],
  ])("maps %s to %s", (name, mapped) => {
    expect(value(bridge, name)).toBe(mapped)
  })

  it("no longer maps Tailwind's shadow names straight to the pack", () => {
    expect(bridge).not.toMatch(/^\s*--shadow-(?:2xs|xs|sm|md|lg|xl|2xl)\s*:/m)
  })
})

describe("scrims", () => {
  it("dim the page and never blur it, the search overlay's too", () => {
    const styles = style("style-penguin.css").replace(/\/\*[\s\S]*?\*\//g, "")
    expect(styles).toContain(".pk-dialog-overlay")
    expect(styles).not.toMatch(/backdrop-(filter|blur)/)
    expect(tokens).not.toMatch(/backdrop-(filter|blur)/)
  })
})

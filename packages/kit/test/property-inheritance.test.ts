import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const stylesDir = fileURLToPath(new URL("../src/styles", import.meta.url))

// Only private (`--_*`), Base UI-owned panel/dialog custom properties, and pre-existing kit
// animation/effect internals whose every reader is the element setting them may be registered
// with `inherits: false`. Registering any public or ancestor-set custom property (like
// `--clamped-text-lines` or `--dialog-nested-dim`) breaks inheritance into children or consumer
// overrides.
const ALLOWED_NON_INHERITED = new Set([
  // Base UI-owned (set inline on the popup/panel element and read only on that element)
  "--nested-dialogs",
  "--collapsible-panel-height",
  "--collapsible-panel-width",
  "--accordion-panel-height",
  "--accordion-panel-width",
  // cmdk-owned (set inline on the command list, read by nothing)
  "--cmdk-list-height",
  // Pre-existing kit animation/effect internals (present on branch base)
  "--scroll-fade-t",
  "--scroll-fade-b",
  "--scroll-fade-s",
  "--scroll-fade-e",
  "--scroll-fade-mask",
  "--scroll-fade-block",
  "--scroll-fade-inline",
  "--scroll-hint-surface",
  "--scroll-hint-gap",
  "--scroll-hint-pad",
  "--scroll-hint-pad-x",
  "--pk-stream-veil",
  // The app shell's tint over a window's material: set on the shell and read by its own background
  // alone. Inherited, each value of a held slider would restyle the whole page.
  "--sidebar-held",
  "--sidebar-tint",
  // How far an app shell's panes have folded: set on the page's surface and read by that box alone.
  // Inherited, every frame of the fold would restyle the page in it.
  "--fold",
  "--fold-x",
])

describe("kit @property registrations and outline-ring token contract", () => {
  it("never registers public or ancestor-inherited custom properties with inherits: false", () => {
    const violations: string[] = []
    for (const file of readdirSync(stylesDir)) {
      if (!file.endsWith(".css")) continue
      const css = readFileSync(join(stylesDir, file), "utf8")
      const re = /@property\s+(--[A-Za-z0-9_-]+)\s*\{([^}]*)\}/g
      let match: RegExpExecArray | null
      while ((match = re.exec(css)) !== null) {
        const name = match[1]!
        const body = match[2]!
        if (!/inherits\s*:\s*false\b/i.test(body)) continue
        if (name.startsWith("--_") || ALLOWED_NON_INHERITED.has(name)) continue
        violations.push(`${file}: ${name}`)
      }
    }
    expect(violations).toEqual([])
  })

  it("keeps --clamped-text-lines and --dialog-nested-dim inheritable", () => {
    const baseCss = readFileSync(join(stylesDir, "base.css"), "utf8")
    expect(baseCss).not.toMatch(/@property\s+--clamped-text-lines\b/)
    expect(baseCss).not.toMatch(/@property\s+--dialog-nested-dim\b/)
  })

  it("computes base outline-color from each element's own --ring (not a root-precomputed color)", () => {
    const tokensCss = readFileSync(join(stylesDir, "tokens.css"), "utf8")
    expect(tokensCss).not.toContain("--_ring-50")
    expect(tokensCss).toMatch(/@layer base\s*\{[\s\S]*?\*\s*\{[\s\S]*?@apply\s+border-border\s+outline-ring\/50;/)
  })
})

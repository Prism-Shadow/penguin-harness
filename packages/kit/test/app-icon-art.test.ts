import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// The app icons' files, read as the page loads them: the owner's drawings, one per app, plugin and
// idea to start from.
//
// - Every file is a square drawing on a clear ground, made of plain shapes: no script, no filter,
//   no picture and nothing fetched from elsewhere. An icon is painted again whenever the card
//   behind it changes colour, and a live blur costs more than the rest of the icon together.
// - A drawing keeps inside its canvas and stays small, so a page of them loads at once.
// - Two things never wear one drawing (owner 2026-12-24), but for a plugin that is one app, named in
//   `SAME` of app-icon.tsx, and one pair by the owner's word of 2026-12-24: the dock's Agents panel and
//   the sidebar's Agents are both `agents`. packages/web/test/page-drawings.test.ts holds that no
//   other page of the sidebar shares its drawing with a panel.

const dir = join(import.meta.dirname, "../src/assets/app-icons")
const files = readdirSync(dir)
const read = (file: string) => readFileSync(join(dir, file), "utf8")

describe("the app icons' files", () => {
  it("are plain square drawings on a clear ground", () => {
    expect(files.length).toBeGreaterThanOrEqual(69)
    for (const file of files) {
      expect(file).toMatch(/^[@\w-]+\.svg$/)
      const svg = read(file)
      expect(svg, file).toMatch(/^<svg[^>]* viewBox="0 0 240 240"/)
      expect([...svg.matchAll(/<(\w+)/g)].filter(([, tag]) => tag !== "svg" && tag !== "path"), file).toEqual([])
      expect(svg, file).not.toMatch(/\son\w+=|href|url\(|filter=|style=/)
      expect(svg.length, file).toBeLessThan(2048)
    }
  })

  it("have one for the default, and one for each idea", () => {
    expect(files).toContain("default.svg")
    expect(files.filter((file) => file.startsWith("idea--"))).toHaveLength(15)
  })
  it("are each their own: no two files hold one drawing", () => {
    const seen = new Map<string, string>()
    for (const file of files) {
      const svg = read(file).trim()
      expect(seen.get(svg), `${file} is the same drawing as`).toBeUndefined()
      seen.set(svg, file)
    }
  })

  it("are shared only by a plugin and the one app it is", () => {
    const source = readFileSync(join(import.meta.dirname, "../src/components/app-icon.tsx"), "utf8")
    const table = /const SAME[^{]*\{([^}]*)\}/.exec(source)![1]!
    const pairs = [...table.matchAll(/^\s*"?([\w-]+)"?: "([^"]+)",$/gm)].map(([, plugin, app]) => [plugin!, app!])
    expect(pairs.length).toBe(table.trim().split("\n").length)
    for (const [plugin, app] of pairs) {
      expect(files, `${plugin} wears an app's drawing`).toContain(`${app}.svg`)
      expect(app, `${plugin} wears an app's drawing, not a plugin's or an idea's`).not.toMatch(/^(@|idea--|default$)/)
      expect(files, `${plugin} has no drawing of its own`).not.toContain(`@penguinharness--${plugin}.svg`)
    }
    expect(new Set(pairs.map(([, app]) => app)).size).toBe(pairs.length)
  })
})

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

const dir = join(import.meta.dirname, "../src/assets/app-icons")
const files = readdirSync(dir)
const read = (file: string) => readFileSync(join(dir, file), "utf8")

describe("the app icons' files", () => {
  it("are plain square drawings on a clear ground", () => {
    expect(files.length).toBeGreaterThanOrEqual(67)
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
})

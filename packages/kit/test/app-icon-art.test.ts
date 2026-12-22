import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// The app icons' files (scripts/gen-app-icons.mjs), read as the page loads them.
//
// - No drawing holds an SVG filter: an icon is painted again whenever the card behind it changes
//   colour, and a live blur costs the graphics process more than the rest of the icon together.
// - A drawing in the tile form still stands off its tile: its shadow is drawn, in the tile's own
//   shade, and falls straight down, as the light comes from above.
// - The flat and the disc form have no shadow.
// - An idea's drawing (a suggested schedule, an AI example: `idea/<name>`) is a card's tile only.

const dir = join(import.meta.dirname, "../src/assets/app-icons")
const files = readdirSync(dir).filter((file) => file.endsWith(".svg"))
const read = (file: string) => readFileSync(join(dir, file), "utf8")
const isTile = (file: string) => !/\.(flat|disc)\.svg$/.test(file)

describe("the app icons' files", () => {
  it("hold no filter, which would blur again on every repaint", () => {
    expect(files.length).toBeGreaterThan(100)
    expect(files.filter((file) => /<filter|filter=|feDropShadow/.test(read(file)))).toEqual([])
  })

  it("draw the tile form's shadow straight down, and none in the small forms", () => {
    const shadow = /<g id="shadow"[^>]*>/
    expect(files.filter((file) => isTile(file) !== shadow.test(read(file)))).toEqual([])
    for (const file of files.filter(isTile)) {
      const moved = /id="shadow"[^>]*transform="translate\(([^)]*)\)"/.exec(read(file))
      expect(moved?.[1], file).toBe("0 1.1")
    }
  })

  it("give the ideas a tile, and only a tile", () => {
    const ideas = files.filter((file) => file.startsWith("idea--"))
    expect(ideas.length).toBeGreaterThanOrEqual(15)
    expect(ideas.filter((file) => !isTile(file))).toEqual([])
  })
})

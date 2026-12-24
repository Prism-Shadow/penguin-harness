/** Every drawing has a light (src/lib/app-icon-lights.ts), and it is a colour of that drawing, never a grey. */
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"
import { APP_ICON_LIGHTS, TILE_LIGHTS } from "../src/lib/app-icon-lights"

const dir = join(import.meta.dirname, "../src/assets/app-icons")
const names = readdirSync(dir).filter((file) => file.endsWith(".svg")).map((file) => file.slice(0, -4))
const channels = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16))
const strong = (hex: string) => Math.max(...channels(hex)) - Math.min(...channels(hex)) >= 90

it("gives every drawing a light, and none to a drawing that is gone", () => {
  expect(Object.keys(APP_ICON_LIGHTS).sort()).toEqual([...names].sort())
})

it.each(names)("%s lights up in a strong colour of its own", (name) => {
  const colors = readFileSync(join(dir, `${name}.svg`), "utf8").toLowerCase().match(/#[0-9a-f]{6}\b/g) ?? []
  expect(colors.filter(strong)).toContain(APP_ICON_LIGHTS[name])
})

it("gives a mark's tile the light of that tile", () => {
  const css = readFileSync(join(import.meta.dirname, "../src/styles/tokens.css"), "utf8")
  for (const [, hue, end] of css.matchAll(/--app-tile-(\w+): linear-gradient\(#\w+, (#\w+)\)/g))
    expect(TILE_LIGHTS[hue!], hue).toBe(strong(end!) ? end : undefined)
})

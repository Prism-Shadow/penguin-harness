/** The colors that tell kinds apart: the `color` a part takes, and the color a thing gets from its id. */
import { readFileSync } from "node:fs"
import type * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  Avatar,
  AvatarFallback,
  Badge,
  EmptyMedia,
  EntityCardMedia,
  IconTile,
  ItemMedia,
  KIND_COLORS,
  type KindColor,
  Progress,
  agentColorOf,
  kindColorOf,
  kindColorsOf,
  kindPaint,
} from "../src/index"

const html = (what: React.ReactElement) => renderToStaticMarkup(what)
const css = readFileSync(new URL("../src/styles/style-penguin.css", import.meta.url), "utf8")

const PARTS: readonly [string, (color?: KindColor) => React.ReactElement][] = [
  ["badge", (color) => <Badge color={color}>Docs</Badge>],
  ["avatar-fallback", (color) => <Avatar><AvatarFallback color={color}>AB</AvatarFallback></Avatar>],
  ["icon-tile", (color) => <IconTile color={color}>A</IconTile>],
  ["entity-card-media", (color) => <EntityCardMedia color={color}>A</EntityCardMedia>],
  ["item-media", (color) => <ItemMedia color={color}>A</ItemMedia>],
  ["empty-media", (color) => <EmptyMedia color={color}>A</EmptyMedia>],
  ["progress-root", (color) => <Progress color={color} value={40} aria-label="Room" />],
]

describe("a part's color", () => {
  it.each(PARTS)("%s carries the name, and nothing without one", (name, part) => {
    for (const color of KIND_COLORS) expect(html(part(color))).toMatch(new RegExp(`data-color="${color}"`))
    expect(html(part())).not.toContain("data-color")
    expect(html(part())).not.toContain(" color=")
    // The element that carries the name is the one the shared rule paints.
    expect(html(part("violet"))).toMatch(new RegExp(`pk-${name}`))
    expect(css).toMatch(new RegExp(`\\.pk-${name}[^{]*\\[data-color\\]`))
  })

  it("names a hue for every color, in the order of the tokens", () => {
    KIND_COLORS.forEach((color, i) =>
      expect(css).toContain(`[data-color="${color}"] {\n    --hue: var(--kind-${i + 1});`)
    )
  })
})

describe("the color of a thing", () => {
  const ids = Array.from({ length: 200 }, (_, i) => `thing-${i}`)

  it("is the same every time, and stays when the product is built again", () => {
    expect(["docs", "invoices", "gpu-box", "release-notes"].map((id) => kindColorOf(id))).toEqual(
      ["violet", "teal", "teal", "violet"]
    )
  })

  it("is never one that reads as a status, and uses all the others", () => {
    expect(new Set(ids.map((id) => kindColorOf(id)))).toEqual(new Set(["blue", "teal", "violet", "pink"]))
  })

  it("a person's own choice wins, and a word that is no color doesn't", () => {
    expect(kindColorOf("docs", "olive")).toBe("olive")
    expect(kindColorOf("docs", "#ff0000")).toBe(kindColorOf("docs"))
    expect(kindColorOf("docs", null)).toBe(kindColorOf("docs"))
  })

  it("up to four that stand together have a color each, the first ones their own", () => {
    for (let i = 0; i + 4 <= ids.length; i += 4) {
      const four = ids.slice(i, i + 4)
      const colors = kindColorsOf(four)
      expect(new Set(colors.values()).size).toBe(4)
      expect(colors.get(four[0])).toBe(kindColorOf(four[0]))
    }
  })

  it("a fifth shares one, and none is left out", () => {
    expect(kindColorsOf(ids).size).toBe(ids.length)
  })

  it("an Agent has the color of its penguin", () => {
    expect(new Set(ids.map(agentColorOf)).size).toBe(6)
    expect(agentColorOf("docs")).toBe(agentColorOf("docs"))
  })
})

it("a chart takes a color by its name, and any other as it is", () => {
  expect(kindPaint("blue")).toBe("var(--kind-1)")
  expect(kindPaint("green")).toBe("var(--kind-7)")
  expect(kindPaint("var(--chart-1)")).toBe("var(--chart-1)")
})

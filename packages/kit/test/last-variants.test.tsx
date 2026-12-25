/** What the screens made by hand until the kit had it: each variant says how it looks, and what a plain part looks like stays. */
import type * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  Badge,
  Button,
  CornerMark,
  Empty,
  IconTile,
  Item,
  ModelSelectorLogo,
  SearchInput,
  Toggle,
} from "../src/index"

const html = (what: React.ReactElement) => renderToStaticMarkup(what)
/** The classes of the outermost element. */
const worn = (what: React.ReactElement) => /class="([^"]*)"/.exec(html(what))![1]!.split(" ")

describe("a control as wide as its place", () => {
  it.each([
    ["Button", <Button align="start">Why did it fail?</Button>],
    ["Toggle", <Toggle align="start">Why did it fail?</Toggle>],
  ])("%s starts its words at the edge and wraps them", (_, control) => {
    expect(worn(control)).toEqual(
      expect.arrayContaining(["w-full", "justify-start", "text-start", "font-normal", "whitespace-normal"]),
    )
    expect(worn(control)).not.toContain("whitespace-nowrap")
  })
  it("lets a toggle grow with its lines", () => {
    expect(worn(<Toggle align="start" size="sm" />)).toEqual(expect.arrayContaining(["h-auto", "min-h-7"]))
  })
})

it("gives a finger its size only where it is asked for", () => {
  expect(worn(<Button touch />)).toContain("pointer-coarse:min-h-touch")
  expect(worn(<Toggle touch />)).toContain("pointer-coarse:min-h-touch")
  expect(worn(<SearchInput touch aria-label="Search" />)).toContain("pointer-coarse:min-h-touch")
  expect(worn(<Button />)).not.toContain("pointer-coarse:min-h-touch")
})

it("says which search field is plain, for the sheet that leaves its edge out", () => {
  expect(html(<SearchInput variant="plain" size="lg" aria-label="Search" />)).toMatch(/data-size="lg" data-variant="plain"/)
})

it("gives the chosen row its ground, and a class of the caller's still wins", () => {
  expect(worn(<Item selected />)).toContain("bg-accent")
  expect(worn(<Item selected className="bg-muted" />)).not.toContain("bg-accent")
})

it("sizes a tile by its edge and hides it from a screen reader", () => {
  const tile = html(<IconTile size={24} variant="brand" />)
  expect(tile).toContain('aria-hidden="true"')
  expect(tile).toContain("--icon-tile:1.5rem")
  expect(tile).not.toContain("bg-muted")
})

it("puts a large mark half outside its corner", () => {
  expect(worn(<CornerMark corner="top-start" size="lg" />)).toEqual(expect.arrayContaining(["-m-1.5", "start-0", "top-0"]))
})

it("passes no variant on to the page", () => {
  for (const what of [
    <Badge size="lg" shape="circle" />,
    <Empty variant="muted" />,
    <ModelSelectorLogo provider="Vertex" variant="ink" />,
    <Button align="start" touch />,
  ])
    expect(html(what)).not.toMatch(/ (size|shape|variant|align|touch)=/)
})

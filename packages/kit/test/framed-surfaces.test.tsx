import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { Card } from "../src/components/card"
import { Command } from "../src/components/command"
import { Empty } from "../src/components/empty"

it("a floating Card is a flyout, a plain Command has no surface, an outlined Empty has a frame", () => {
  expect(renderToStaticMarkup(<Card variant="floating" />)).toContain("pk-card-variant-floating")
  expect(renderToStaticMarkup(<Command variant="plain" />)).toContain("pk-command-variant-plain")
  expect(renderToStaticMarkup(<Empty variant="outline" />)).toMatch(/class="[^"]* border"/)
  expect(renderToStaticMarkup(<Empty />)).not.toMatch(/ border"/)
})

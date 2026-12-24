/** The kit's sidebar button mirrors its icon in right-to-left text, so no screen has to. */
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

it("the sheet mirrors whatever icon stands in SidebarTrigger", () => {
  const css = readFileSync(new URL("../src/styles/style-penguin.css", import.meta.url), "utf8")
  expect(css).toMatch(/\.pk-sidebar-trigger > svg \{\s*@apply [^;]*rtl:-scale-x-100/)
})

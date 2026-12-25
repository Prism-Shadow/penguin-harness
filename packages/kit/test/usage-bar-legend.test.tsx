// @vitest-environment jsdom
/**
 * A legend in columns shows each name whole, on two lines if need be, so none carries a title of
 * the same words; a legend in a row cuts a long name and says it in its title.
 */
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { UsageBar, UsageBarLegend } from "../src/components/usage-bar"

function legendLabel(columns: boolean) {
  const host = document.createElement("div")
  host.innerHTML = renderToStaticMarkup(
    <UsageBar label="Storage" items={[{ key: "chats", label: "Chats and their files", value: 3 }]}>
      <UsageBarLegend columns={columns} />
    </UsageBar>
  )
  return host.querySelector<HTMLElement>(".pk-usage-bar-legend-label")!
}

it("cuts no name of a legend in columns", () => {
  expect(legendLabel(true).className).not.toContain("truncate")
  expect(legendLabel(true).title).toBe("")
  expect(legendLabel(false).className).toContain("truncate")
  expect(legendLabel(false).title).toBe("Chats and their files")
})

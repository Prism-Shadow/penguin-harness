import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { KitProvider } from "../src/components/kit-provider"
import { PermissionRuleExample, PermissionRulePattern } from "../src/components/permission-rule"

const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

function rule(selector: string) {
  const m = css.match(new RegExp(`\\n\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{\\n\\s*@apply ([^;]+);`))
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1]!.split(/\s+/)
}

// R1-b-035 made the pattern one truncated line; d3-j-design-patterns-003 found that a pattern too
// wide for the row then wrapped under the effect badge while its sibling stayed beside it. The
// pattern is now its own column (pk-permission-rule-pattern: grow, basis-32) and wraps inside it,
// whole, never cut to an ellipsis and never with wrap-anywhere's mid-token breaks.
describe("PermissionRulePattern", () => {
  it("wraps inside its own column and shows the whole pattern", () => {
    const html = renderToStaticMarkup(<PermissionRulePattern>Bash(git push --force *)</PermissionRulePattern>)
    expect(html).toContain("pk-permission-rule-pattern")
    expect(html).toContain("wrap-break-word")
    expect(html).not.toContain("truncate")
    expect(html).not.toContain("wrap-anywhere")
    expect(html.replace(/<[^>]+>/g, "")).toBe("Bash(git push --force *)")
  })

  // d4 K2-04 (d4-i2-components-005, d4-j-design-patterns-002): wrap-break-word alone broke after
  // a hyphen ('--' / 'force *)') and inside a host ('gi' / 'thub.com'). Each word is now one box,
  // so lines break at spaces; a word wider than the column breaks after '(' ':' '/'.
  it("breaks only between words, and inside a word only after ( : /", () => {
    const html = renderToStaticMarkup(<PermissionRulePattern>Bash(git push --force *)</PermissionRulePattern>)
    expect(html.match(/data-code-word/g)).toHaveLength(4)
    expect(html).toContain('<span data-code-word="">--force</span>')
    const fetch = renderToStaticMarkup(<PermissionRulePattern>WebFetch(domain:github.com)</PermissionRulePattern>)
    expect(fetch).toContain('<span data-code-word="">WebFetch(<wbr/>domain:<wbr/>github.com)</span>')
    expect(rule(".pk-permission-rule-pattern [data-code-word]")).toEqual(["inline-block", "max-w-full", "wrap-anywhere"])
  })
})

// d3 K2-08 kept one anatomy (effect | pattern) per list with a fixed 24-unit column; d4 K2-04 sizes
// the column to the list's widest badge so a short badge leaves no hole, and starts the samples
// under the pattern.
describe("PermissionRule columns", () => {
  it("sizes the effect column from the list's widest badge, the pattern still a column of its own", () => {
    expect(rule(".pk-permission-rule-effect-cell")).toContain("w-(--permission-rule-effect-width,--spacing(24))")
    expect(rule(".pk-permission-rule > .pk-permission-rule-pattern")).toEqual(["grow", "shrink", "basis-32"])
    expect(rule(".pk-permission-rule > .pk-permission-rule-examples")).toEqual([
      "ps-[calc(var(--permission-rule-effect-width,--spacing(24))+--spacing(3))]",
    ])
  })
})

// R2-b-019: the screen-reader label before an example ended in an ASCII ": " in Chinese too.
describe("PermissionRuleExample", () => {
  it("labels a match with the locale's own colon", () => {
    const zh = renderToStaticMarkup(
      <KitProvider locale="zh">
        <PermissionRuleExample matched>npm test</PermissionRuleExample>
      </KitProvider>
    )
    expect(zh).toContain("匹配：")
    expect(zh).not.toContain("匹配:")
    const en = renderToStaticMarkup(<PermissionRuleExample>git push</PermissionRuleExample>)
    expect(en).toContain("Doesn’t match:")
  })
})

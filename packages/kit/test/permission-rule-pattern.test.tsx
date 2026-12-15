import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { KitProvider } from "../src/components/kit-provider"
import { PermissionRuleExample, PermissionRulePattern } from "../src/components/permission-rule"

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
    expect(html).toContain("Bash(git push --force *)")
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

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { KitProvider } from "../src/components/kit-provider"
import { PermissionRuleExample, PermissionRulePattern } from "../src/components/permission-rule"

// R1-b-035: at 390px the pattern broke inside tokens ("Bash(git push --" / "force *)"). It keeps
// one line, truncates, and gives its full text on hover.
describe("PermissionRulePattern", () => {
  it("keeps one line and titles itself with the full pattern", () => {
    const html = renderToStaticMarkup(<PermissionRulePattern>WebFetch(domain:github.com)</PermissionRulePattern>)
    expect(html).toContain('title="WebFetch(domain:github.com)"')
    expect(html).toContain("truncate")
    expect(html).not.toMatch(/wrap-(anywhere|break-word)/)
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
    expect(en).toContain("Doesn&#x27;t match:")
  })
})

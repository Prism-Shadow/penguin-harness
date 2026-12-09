import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { PermissionRulePattern } from "../src/components/permission-rule"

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

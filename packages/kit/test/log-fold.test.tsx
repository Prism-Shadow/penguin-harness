import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { LogFold } from "../src/components/log-view"

const html = (open: boolean) =>
  renderToStaticMarkup(
    <LogFold lines={["one", "two"]} defaultOpen={open} copyLabel="Copy log" aria-label="Install log">
      Show log
    </LogFold>,
  )

describe("LogFold", () => {
  it("offers to copy the log only while it is open", () => {
    expect(html(true)).toContain('aria-label="Copy log"')
    expect(html(false)).not.toContain('aria-label="Copy log"')
    expect(html(true)).toContain('aria-expanded="true"')
    expect(html(false)).toContain('aria-expanded="false"')
  })

  it("keeps the log in the page while it is folded", () => {
    expect(html(false)).toContain('aria-label="Install log"')
  })
})

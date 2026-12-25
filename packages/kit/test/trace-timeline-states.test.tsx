/** The states a trace row and a timeline bar take from outside: a lit row, and a range being framed. */
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { TimelineBar, Trace, TraceCollapsible, TraceCollapsibleTrigger, TraceLine } from "../src"

describe("a trace row lit from elsewhere", () => {
  const row = (matched?: boolean) =>
    renderToStaticMarkup(
      <Trace>
        <TraceCollapsible>
          <TraceCollapsibleTrigger matched={matched}>
            <TraceLine>Read a file</TraceLine>
          </TraceCollapsibleTrigger>
        </TraceCollapsible>
      </Trace>
    )
  it("takes the accent ground only while it is matched", () => {
    expect(row(true)).toMatch(/data-matched="true"[^>]*class="[^"]*\bbg-accent\b/)
    expect(row()).not.toMatch(/data-matched|\bbg-accent\b/)
  })
})

describe("a range on a timeline's axis", () => {
  it("lets the pointer through to the axis it is dragged on", () => {
    const html = renderToStaticMarkup(<TimelineBar variant="range" start={0.25} end={0.5} aria-hidden />)
    expect(html).toContain("pointer-events-none")
    expect(html).toContain("width:25%")
  })
})

/**
 * The chart key: a legend outside the plot.
 *
 * - Given entries, each has its name beside its mark, two dashes for a dashed line; no entry is a
 *   tab stop.
 * - Given callbacks, every entry is one, so the keyboard lights what the pointer does.
 * - Given a lit entry, it is marked, and the others are marked as faded.
 */
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { ChartKey } from "../src/components/chart"

const items = [
  { key: "a", label: "Alpha", color: "var(--kind-1)" },
  { key: "b", label: "Beta", color: "var(--kind-2)", shape: "dash" as const },
]
const entries = (html: string) => html.match(/<li.*?<\/li>/g) ?? []

describe("ChartKey", () => {
  it("names each entry beside its mark", () => {
    const [a, b] = entries(renderToStaticMarkup(<ChartKey items={items} />))
    expect(a).toContain('data-shape="square"')
    expect(a).toContain("Alpha")
    expect(b).toContain('data-shape="dash"')
    expect(b).toContain("Beta")
    expect(a + b).not.toContain("tabindex")
  })

  it("makes every entry a tab stop when it can be lit", () => {
    const html = renderToStaticMarkup(<ChartKey items={items} onItemEnter={() => {}} />)
    expect(entries(html).every((entry) => entry.includes('tabindex="0"'))).toBe(true)
  })

  it("marks the lit entry and fades the others", () => {
    const [a, b] = entries(renderToStaticMarkup(<ChartKey items={items} activeKey="a" />))
    expect(a).toContain("data-active")
    expect(a).not.toContain("data-dimmed")
    expect(b).toContain("data-dimmed")
  })
})

// @vitest-environment jsdom
// The parts the cards in a reply are made of: OptionList, Sparkline, ClockFace, Progress `variant`.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { ClockFace } from "../src/components/clock-face"
import { OptionList, OptionListItem, OptionListTitle } from "../src/components/option-list"
import { Progress } from "../src/components/progress"
import { Sparkline, sparklinePoints } from "../src/components/sparkline"

let host: HTMLElement
let root: Root
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const list = (props: React.ComponentProps<typeof OptionList>) => (
  <OptionList aria-label="Store" {...props}>
    <OptionListItem value="file">
      <OptionListTitle>One file</OptionListTitle>
    </OptionListItem>
    <OptionListItem value="server">
      <OptionListTitle>A server</OptionListTitle>
    </OptionListItem>
  </OptionList>
)
const rows = () => [...host.querySelectorAll<HTMLElement>("[data-slot=option-list-item]")]

it("picks at the press, one answer or several, and not while it is closed", () => {
  const pick = vi.fn()
  act(() => root.render(list({ onValueChange: pick })))
  act(() => rows()[1]!.click())
  expect(pick.mock.lastCall![0]).toEqual(["server"])
  act(() => rows()[0]!.click())
  expect(pick.mock.lastCall![0]).toEqual(["file"])

  act(() => root.render(<React.Fragment key="many">{list({ multiple: true, defaultValue: ["file"], onValueChange: pick })}</React.Fragment>))
  act(() => rows()[1]!.click())
  expect(pick.mock.lastCall![0]).toEqual(["file", "server"])

  pick.mockClear()
  act(() => root.render(<React.Fragment key="closed">{list({ disabled: true, value: ["server"], onValueChange: pick })}</React.Fragment>))
  act(() => rows()[0]!.click())
  expect(pick).not.toHaveBeenCalled()
  expect(rows()[1]!.getAttribute("aria-pressed")).toBe("true")
})

it("draws a figure's course between its own lowest and highest", () => {
  expect(sparklinePoints([5, 10])).toEqual(["0,22", "100,2"])
  expect(sparklinePoints([7, 7])).toEqual(["0,12", "100,12"])
  expect(renderToStaticMarkup(<Sparkline values={[1, 2]} label="Load" />)).toContain('aria-label="Load"')
})

it("shows the seconds hand only when it is told the second", () => {
  const face = (second?: number) => renderToStaticMarkup(<ClockFace hour={3} minute={0} second={second} label="3:00" />)
  expect(face()).not.toContain('data-hand="second"')
  expect(face(0)).toContain('data-hand="second"')
  // Three o'clock: the hour hand points right.
  expect(face()).toContain('d="M32 32L47 32"')
})

it("says on the bar which news its colour is", () => {
  expect(renderToStaticMarkup(<Progress value={90} variant="warning" />)).toContain('data-variant="warning"')
})

it("keeps the prose's own style out of what stands inside not-prose", () => {
  const css = readFileSync(join(import.meta.dirname, "../src/styles/style-penguin.css"), "utf8")
  const prose = css.slice(css.indexOf("\n  .pk-typography {"), css.indexOf("/* Footnotes (GFM)"))
  for (const tag of ["h1", "h2", "p", "ul", "ol", "li", "dl", "dt", "dd", "hr", "img"]) {
    const rules = [...prose.matchAll(new RegExp(`where\\([^{]*\\b${tag}\\b[^{]*\\{`, "g"))]
      .map(([rule]) => rule)
      // A task list's own, and the look shared by every heading, which leaves parts out itself.
      .filter((rule) => !/task-list|li >|not\(pre\)|h1, h2/.test(rule))
    expect(rules.length, tag).toBeGreaterThan(0)
    for (const rule of rules) expect(rule).toContain(".not-prose *")
  }
})

// @vitest-environment jsdom
/**
 * ChartBar: Recharts' Bar as one path. Recharts draws the same chart beside it, and is the measure.
 *
 * - Given stacked, grouped, negative and lying bars, holes and a widest bar, each series is one
 *   path whose bars stand where Recharts puts them, and Recharts itself mounts no bar.
 * - Given the first of three series hidden and shown again, it is back in its old place.
 * - Given a prop that needs an element for each bar, or an axis of numbers, it is Recharts' Bar.
 * - Given the keyboard, the tooltip reads what it reads with Recharts' Bar.
 * - Given new figures and a running tween, the bars move from the old ones; no tween sets them at
 *   once.
 */
import { act, type ReactElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Bar, BarChart, Cell, XAxis, YAxis } from "recharts"

import { ChartBar, ChartContainer, ChartTooltip, ChartTooltipContent } from "../src/components/chart"

type Kind = typeof Bar
const rows = [
  { day: "Mo", a: 4, b: 2, c: 7 },
  { day: "Tu", a: -3, b: 5, c: null },
  { day: "We", a: 0, b: 6, c: 1 },
  { day: "Th", a: 9, b: 3, c: 2 },
]
const config = { a: { label: "A" }, b: { label: "B" }, c: { label: "C" } }

const roots: Root[] = []
async function show(element: ReactElement) {
  const box = document.createElement("div")
  document.body.append(box)
  const root = createRoot(box)
  roots.push(root)
  const draw = (next: ReactElement) =>
    act(async () => {
      root.render(
        <ChartContainer config={config} initialDimension={{ width: 500, height: 200 }}>
          {next}
        </ChartContainer>
      )
    })
  await draw(element)
  return { box, draw }
}

/** Every series of `ours` has its bars where `theirs`, drawn by Recharts, has them. */
function expectSame(ours: Element, theirs: Element) {
  const series = [...theirs.querySelectorAll<SVGElement>(".recharts-bar")]
  expect(series.length).toBeGreaterThan(1)
  expect(paths(ours)).toHaveLength(series.length)
  expect(ours.querySelectorAll(".recharts-bar-rectangle")).toHaveLength(0)
  for (const bar of series) {
    const key = [...bar.classList].find((name) => name.length === 1)!
    const wanted = [...bar.querySelectorAll("path")].flatMap((p) => edges(p.getAttribute("d")!))
    const drawn = edges(ours.querySelector(`path.${key}`)!.getAttribute("d")!)
    expect(drawn, key).toHaveLength(wanted.length)
    drawn.forEach((one, i) => one.forEach((n, k) => expect(n).toBeCloseTo(wanted[i]![k]!, 1)))
  }
}

/** The four edges of every bar of a path. */
const edges = (d: string) =>
  d
    .split(/(?=M)/)
    .filter((one) => one.trim())
    .map((one) => {
      const [xs, ys]: [number[], number[]] = [[], []]
      let [x, y] = [0, 0]
      for (const [, letter, args] of one.matchAll(/([MLHVAhv])([^MLHVAhvZ]*)/g)) {
        const n = args!.trim().split(/[\s,]+/).map(Number)
        if (letter === "H") x = n[0]!
        else if (letter === "V") y = n[0]!
        else if (letter === "h") x += n[0]!
        else if (letter === "v") y += n[0]!
        else [x, y] = [n.at(-2)!, n.at(-1)!]
        xs.push(x)
        ys.push(y)
      }
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    })
const paths = (box: Element) =>
  [...box.querySelectorAll('path[data-slot="chart-bar"]')].map((p) => p.getAttribute("d")!)

const CASES: Record<string, (B: Kind) => ReactElement> = {
  stacked: (B) => (
    <BarChart data={rows}>
      <XAxis dataKey="day" />
      <YAxis />
      {["a", "b", "c"].map((key) => (
        <B key={key} dataKey={key} stackId="s" className={key} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      ))}
    </BarChart>
  ),
  "side by side, on both sides of zero": (B) => (
    <BarChart data={rows}>
      <XAxis dataKey="day" />
      <YAxis />
      {["a", "b", "c"].map((key) => (
        <B key={key} dataKey={key} className={key} radius={3} isAnimationActive={false} />
      ))}
    </BarChart>
  ),
  "lying, no wider than 10 px": (B) => (
    <BarChart data={rows} layout="vertical" barCategoryGap="20%" barGap={2}>
      <XAxis type="number" />
      <YAxis type="category" dataKey="day" />
      {["b", "c"].map((key) => (
        <B key={key} dataKey={key} className={key} maxBarSize={10} isAnimationActive={false} />
      ))}
    </BarChart>
  ),
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  // jsdom lays nothing out, and a chart without a size draws nothing.
  vi.spyOn(HTMLDivElement.prototype, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ width: 500, height: 200 })
  )
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
})
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("ChartBar", { timeout: 30_000 }, () => {
  it.each(Object.entries(CASES))("stands where Recharts puts its bars: %s", async (_name, chart) => {
    const { box: theirs } = await show(chart(Bar))
    const { box: ours } = await show(chart(ChartBar as unknown as Kind))
    expectSame(ours, theirs)
  })

  it.each([
    ["stacked", "s"],
    ["side by side", undefined],
  ])("gives a series its place back when it is shown again: %s", async (_name, stackId) => {
    const chart = (B: Kind, hide: boolean) => (
      <BarChart data={rows}>
        <XAxis dataKey="day" />
        <YAxis />
        {["a", "b", "c"].map((key) => (
          <B
            key={key}
            dataKey={key}
            stackId={stackId}
            className={key}
            hide={hide && key === "a"}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    )
    const { box: theirs, draw: drawTheirs } = await show(chart(Bar, false))
    const { box: ours, draw } = await show(chart(ChartBar as unknown as Kind, false))
    for (const hide of [true, false]) {
      await drawTheirs(chart(Bar, hide))
      await draw(chart(ChartBar as unknown as Kind, hide))
      expectSame(ours, theirs)
    }
  })

  it("is Recharts' Bar where every bar is an element, or the axis counts", async () => {
    const { box: cells } = await show(
      <BarChart data={rows}>
        <XAxis dataKey="day" />
        <ChartBar dataKey="b" isAnimationActive={false}>
          {rows.map((row) => (
            <Cell key={row.day} />
          ))}
        </ChartBar>
      </BarChart>
    )
    const { box: counted } = await show(
      <BarChart data={rows}>
        <XAxis dataKey="b" type="number" />
        <ChartBar dataKey="b" isAnimationActive={false} />
      </BarChart>
    )
    for (const box of [cells, counted]) {
      expect(paths(box)).toEqual([])
      expect(box.querySelectorAll(".recharts-bar")).toHaveLength(1)
    }
  })

  it("gives the tooltip the same rows, by keyboard", async () => {
    const read = async (B: Kind) => {
      const { box } = await show(
        <BarChart data={rows}>
          <XAxis dataKey="day" />
          <ChartTooltip content={<ChartTooltipContent />} />
          <B dataKey="a" stackId="s" isAnimationActive={false} />
          <B dataKey="b" stackId="s" isAnimationActive={false} />
        </BarChart>
      )
      const svg = box.querySelector<SVGElement>("svg.recharts-surface")!
      await act(async () => svg.focus())
      await act(async () => {
        svg.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
      })
      return box.querySelector(".recharts-tooltip-wrapper")!.textContent
    }
    const theirs = await read(Bar)
    expect(theirs).toContain("Tu")
    expect(await read(ChartBar as unknown as Kind)).toBe(theirs)
  })

  it("moves from the old bars to new figures while it tweens, and only then", async () => {
    const chart = (value: number, tween: boolean) => (
      <BarChart data={[{ day: "Mo", a: value }]}>
        <XAxis dataKey="day" />
        <YAxis domain={[0, 10]} />
        <ChartBar dataKey="a" isAnimationActive={tween} animationDuration={100} />
      </BarChart>
    )
    const { box, draw } = await show(chart(2, true))
    let due: FrameRequestCallback[] = []
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => due.push(f))
    vi.stubGlobal("cancelAnimationFrame", () => {})
    const step = (now: number) => due.splice(0).forEach((f) => f(now))
    const top = () => edges(paths(box)[0]!)[0]![1]!
    const low = top()
    await draw(chart(8, true))
    expect(top()).toBe(low)
    step(0)
    step(50)
    const half = top()
    expect(half).toBeLessThan(low)
    step(100)
    expect(top()).toBeLessThan(half)

    due = []
    await draw(chart(2, false))
    expect(top()).toBe(low)
  })
})

// @vitest-environment jsdom
/**
 * CodeBlockLines draws many lines in groups of 100.
 *
 * Given a code of 2,150 lines,
 * When a line is added, or its last group is finished and the next one begins,
 * Then every line that was there is the same element, only what is new is drawn, and each group
 * holds the room of its lines: their number, and the columns of the longest.
 */
import * as React from "react"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"

import { CodeBlock, CodeBlockContent, CodeBlockLines } from "../src/index"

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)

function show(lines: React.ReactNode[]) {
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  const draw = (next: React.ReactNode[]) =>
    act(() =>
      root.render(
        <CodeBlock>
          <CodeBlockContent>
            <CodeBlockLines lines={next} />
          </CodeBlockContent>
        </CodeBlock>
      )
    )
  draw(lines)
  const all = (slot: string) => [...host.querySelectorAll<HTMLElement>(`[data-slot="code-block-${slot}"]`)]
  return { draw, all }
}

const code = (n: number) => Array.from({ length: n }, (_, i) => [<span key={0}>{`line ${i}`}</span>])

it("keeps every line as it was while the code grows over the border of a group", () => {
  const lines = code(2150)
  const { draw, all } = show(lines)
  const before = all("line")
  expect(before).toHaveLength(2150)
  expect(all("group").map((group) => group.childElementCount)).toEqual([...Array(21).fill(100), 50])
  const made: Node[] = []
  const seen = new MutationObserver(() => {})
  seen.observe(document.body, { childList: true, subtree: true })
  const more = [...lines, ...code(2210).slice(2150)]
  draw(more)
  for (const { addedNodes, removedNodes } of seen.takeRecords()) {
    expect(removedNodes).toHaveLength(0)
    made.push(...addedNodes)
  }
  seen.disconnect()
  expect(made).toHaveLength(51) // 50 lines, and the group of the last ten
  expect(all("line").slice(0, 2150).every((line, i) => line === before[i])).toBe(true)
  expect(all("line").map((line) => line.textContent)).toEqual(more.map((_, i) => `line ${i}`))
})

it("gives a group the room of its lines", () => {
  const { all } = show([...Array(100).fill("ab"), "a\tb", "\u6e2f\u53e3\uff0c\u{1f9aa}", "", "const a"])
  // A tab goes on to the eighth column, wide characters and emoji take two.
  expect(all("group").map((group) => group.style.containIntrinsicSize)).toEqual([
    "auto 2ch auto 100lh",
    "auto 9ch auto 4lh",
  ])
})

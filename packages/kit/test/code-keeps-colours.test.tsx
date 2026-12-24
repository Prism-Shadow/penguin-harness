// @vitest-environment jsdom
/**
 * A code block that is still being written keeps its colours (use-highlighted-code.ts).
 *
 * Given a block with its colours,
 * When more of it is written, before the worker has answered for the new text,
 * Then every line it had keeps its coloured nodes, and only what is new is plain; also in a view
 * that mounts again. The worker is asked for one text at a time, and for the new lines only.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest"

import { useHighlightedCode } from "../src/hooks/use-highlighted-code"

type Token = { c: string; k?: string; f?: number }
type Asked = { id: number; code: string; lang: string; from: number; grammars?: number }

const asked: Asked[] = []
let answerTo: (message: { id: number; tokens: Token[][]; from: number; grammars: number }) => void = () => {}
/** The worker's answer to the oldest question: every line in one colour, by the languages it knows. */
function answer(grammars = 1) {
  const { id, code, from, grammars: had } = asked.shift()!
  const start = had === grammars ? from : 0
  const k = grammars === 1 ? "red" : "blue"
  const tokens = code.split("\n").slice(start).map((line) => (line === "" ? [] : [{ c: line, k }]))
  answerTo({ id, tokens, from: start, grammars })
}

let root: Root | null = null
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // The page makes one worker and keeps it.
  vi.stubGlobal(
    "Worker",
    class {
      set onmessage(listen: (event: { data: unknown }) => void) {
        answerTo = (data) => listen({ data })
      }
      postMessage(message: Asked) {
        asked.push(message)
      }
      terminate() {}
    }
  )
})
afterEach(async () => {
  await leave()
  asked.length = 0
})
afterAll(() => {
  vi.unstubAllGlobals()
})

function Code({ code }: { code: string }) {
  return useHighlightedCode(code, "ts").map((line, i) => <p key={i}>{line}</p>)
}
async function show(code: string) {
  if (!root) {
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  }
  await act(async () => root!.render(<Code code={code} />))
}
async function leave() {
  await act(async () => root?.unmount())
  host?.remove()
  root = null
}
const lines = () =>
  [...host.querySelectorAll("p")].map((p) => [
    [...p.querySelectorAll("span")].map((s) => s.textContent).join(""),
    p.textContent,
  ])

it("the lines there keep their nodes and colours, and only what is new is plain", async () => {
  await show("const a = 1\nconst b")
  expect(lines()).toEqual([["", "const a = 1"], ["", "const b"]])
  await act(async () => answer())
  expect(lines()).toEqual([["const a = 1", "const a = 1"], ["const b", "const b"]])
  const first = host.querySelector("span")

  await show("const a = 1\nconst b = 2\nconst c")
  expect(lines()).toEqual([
    ["const a = 1", "const a = 1"],
    ["const b", "const b = 2"],
    ["", "const c"],
  ])
  expect(host.querySelector("span")).toBe(first)
  expect(asked.map(({ from }) => from)).toEqual([1])

  // More comes before the worker is done: it is not asked again, and its answer still counts.
  await show("const a = 1\nconst b = 2\nconst c = 3\n\nlast")
  expect(asked).toHaveLength(1)
  await act(async () => answer())
  expect(lines()).toEqual([
    ["const a = 1", "const a = 1"],
    ["const b = 2", "const b = 2"],
    ["const c", "const c = 3"],
    ["", ""],
    ["", "last"],
  ])
  expect(asked.map(({ code }) => code)).toEqual(["const a = 1\nconst b = 2\nconst c = 3\n\nlast"])
  await act(async () => answer())
  expect(lines().map(([coloured]) => coloured)).toEqual(["const a = 1", "const b = 2", "const c = 3", "", "last"])
  expect(host.querySelector("span")).toBe(first)
})

it("a view that mounts again starts with the colours its text had", async () => {
  await show("let a\nlet b")
  await act(async () => answer())
  await leave()
  await show("let a\nlet b\nlet c")
  expect(lines()).toEqual([["let a", "let a"], ["let b", "let b"], ["", "let c"]])
})

it("a text that does not go on from the last one is plain until it has its own colours", async () => {
  await show("let m\nlet b")
  await act(async () => answer())
  await show("let x\nlet b")
  expect(lines()).toEqual([["", "let x"], ["", "let b"]])
  await act(async () => answer())
  expect(lines().map(([coloured]) => coloured)).toEqual(["let x", "let b"])
})

it("the lines kept are coloured anew when the worker has learned a language since", async () => {
  const colours = () => [...host.querySelectorAll("span")].map((s) => s.style.color)
  await show("# one\nlet a")
  await act(async () => answer())
  await show("# one\nlet a\nlet b")
  await act(async () => answer(2))
  expect(lines()).toEqual([["# one", "# one"], ["let a", "let a"], ["let b", "let b"]])
  expect(colours()).toEqual(["blue", "blue", "blue"])
})

it("blocks that are written beside others keep their own colours", async () => {
  const both = (a: string, b: string, more: string[] = []) =>
    act(async () => root!.render([a, b, ...more].map((code, i) => <Code key={i} code={code} />)))
  const plain = () => lines().filter(([coloured, text]) => coloured === "" && text !== "").map(([, text]) => text)
  await show("")
  await act(async () => answer())

  // Two with the same first line, written in turns.
  await both("use kit\nlet a", "use kit\nlet b")
  while (asked.length) await act(async () => answer())
  await both("use kit\nlet a\nend a", "use kit\nlet b\nend b")
  expect(plain()).toEqual(["end a", "end b"])
  while (asked.length) await act(async () => answer())

  // And with many others opened beside them, all coloured before the next piece is asked for.
  const others = Array.from({ length: 30 }, (_, i) => `other ${i}`)
  await both("use kit\nlet a\nend a", "use kit\nlet b\nend b", others)
  while (asked.length) await act(async () => answer())
  await both("use kit\nlet a\nend a\nmore a", "use kit\nlet b\nend b\nmore b", others)
  expect(plain()).toEqual(["more a", "more b"])
})

import { afterEach, expect, it, vi } from "vitest"

type Token = { c: string; k?: string }

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function colour(code: string, lang = "typescript", from?: number): Promise<Token[][]> {
  const answer = new Promise<{ tokens?: Token[][] }>((resolve) => {
    vi.stubGlobal("postMessage", resolve)
  })
  await import("../src/lib/highlight.worker")
  const worker = globalThis as unknown as { onmessage(event: { data: unknown }): void }
  worker.onmessage({ data: { id: 1, code, lang, from } })
  return (await answer).tokens!
}

it("colours a line to its end, however slow the machine", async () => {
  // Every look at the clock finds a second gone.
  let now = 0
  vi.spyOn(Date, "now").mockImplementation(() => (now += 1000))
  const [line] = await colour('const hit = "a"')
  expect(line!.find(({ c }) => c.includes("a"))).toMatchObject({ k: "var(--code-string)" })
})

it("leaves a line of thousands of characters plain, and colours the next one", async () => {
  const long = 'f("a");'.repeat(500)
  const [first, second] = await colour(`${long}\nconst hit = 1`)
  expect(first).toEqual([{ c: long }])
  expect(second!.length).toBeGreaterThan(1)
})

it("reads a code that grows from where it stood, with the colours of one read in one go", async () => {
  const samples = {
    typescript:
      '/* a\n * long note\n */\nconst say = `one\n${1 + 2} two\n`\n\nfunction go() {\n  return "x" // end\n}',
    python: 'def go():\n    """A note\n    over lines"""\n    return f"{1}"\n\nx = 3',
    html: "<style>\np { color: red }\n</style>\n<script>\nlet a = 1\n</script>\n<p class='a'>\n  text\n</p>",
    markdown: "# One\n\n```js\nlet a = 1\n```\n\n- **two**",
    ansi: "\u001b[31mred\u001b[0m\nplain\n\u001b[32mgreen\u001b[0m",
  }
  for (const [lang, code] of Object.entries(samples)) {
    let lines: Token[][] = []
    for (let end = 3; end < code.length + 5; end += 5) {
      const from = Math.max(0, lines.length - 1)
      lines = [...lines.slice(0, from), ...(await colour(code.slice(0, end), lang, from))]
    }
    // An empty line before it, so nothing it has read can help.
    const whole = await colour(`\n${code}`, lang)
    expect(lines, lang).toEqual(whole.slice(1))
  }
}, 60_000)

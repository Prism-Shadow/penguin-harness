import { afterEach, expect, it, vi } from "vitest"

type Token = { c: string; k?: string }

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

type Answer = { tokens?: Token[][]; from?: number; grammars?: number; error?: string }

async function ask(question: { code: string; lang: string; from?: number; grammars?: number }): Promise<Answer> {
  const answer = new Promise<Answer>((resolve) => {
    vi.stubGlobal("postMessage", resolve)
  })
  await import("../src/lib/highlight.worker")
  const worker = globalThis as unknown as { onmessage(event: { data: unknown }): void }
  worker.onmessage({ data: { id: 1, ...question } })
  return answer
}
const colour = async (code: string, lang = "typescript") => (await ask({ code, lang })).tokens!

/** A code that grows, asked for as the page does: the lines before the last one are kept. */
function growing(lang: string) {
  let lines: Token[][] = []
  let grammars: number | undefined
  return async (code: string) => {
    const answer = await ask({ code, lang, from: Math.max(0, lines.length - 1), grammars })
    expect(answer.error).toBeUndefined()
    grammars = answer.grammars
    lines = [...lines.slice(0, answer.from), ...answer.tokens!]
    return lines
  }
}
/** Read in one go: an empty line before it, so nothing the worker has read can help. */
const inOneGo = async (code: string, lang: string) => (await colour(`\n${code}`, lang)).slice(1)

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
    const grow = growing(lang)
    let lines: Token[][] = []
    for (let end = 3; end < code.length + 5; end += 5) lines = await grow(code.slice(0, end))
    expect(lines, lang).toEqual(await inOneGo(code, lang))
  }
}, 60_000)

it("colours a growing Markdown anew when a language in its fences is learned meanwhile", async () => {
  vi.resetModules()
  const code = "# One\n\n```js\nlet a = 1\nlet b = 2\n```\n\n```css\np { color: red }\n```\n\nend"
  const grow = growing("markdown")
  const upTo = (text: string) => code.slice(0, code.indexOf(text) + text.length)
  const plain = await grow(upTo("let b"))
  expect(plain[3]).toHaveLength(1)

  // Another block asks for JavaScript while this one is in the middle of its fence.
  await colour("let x = 1", "javascript")
  const now = await grow(upTo("let b = 2"))
  expect(now[3]!.length).toBeGreaterThan(1)
  expect(now).toEqual(await inOneGo(upTo("let b = 2"), "markdown"))

  await grow(upTo("p { color"))
  await colour("p { top: 0 }", "css")
  expect(await grow(code)).toEqual(await inOneGo(code, "markdown"))
}, 60_000)

it("colours two codes that grow in turns, each as if it grew alone", async () => {
  const codes = ["one", "two"].map((name) => `# Notes\n\n\`\`\`js\nlet ${name} = \`a\nb\`\nlet end = 1\n\`\`\`\n\n**${name}**`)
  const grow = codes.map(() => growing("markdown"))
  const lines: Token[][][] = []
  for (let end = 3; end < codes[0]!.length + 5; end += 5)
    for (const [i, code] of codes.entries()) lines[i] = await grow[i]!(code.slice(0, end))
  for (const [i, code] of codes.entries()) expect(lines[i]).toEqual(await inOneGo(code, "markdown"))
}, 60_000)

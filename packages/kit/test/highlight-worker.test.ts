import { afterEach, expect, it, vi } from "vitest"

type Token = { c: string; k?: string }

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function colour(code: string): Promise<Token[][]> {
  const answer = new Promise<{ tokens?: Token[][] }>((resolve) => {
    vi.stubGlobal("postMessage", resolve)
  })
  await import("../src/lib/highlight.worker")
  const worker = globalThis as unknown as { onmessage(event: { data: unknown }): void }
  worker.onmessage({ data: { id: 1, code, lang: "typescript" } })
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

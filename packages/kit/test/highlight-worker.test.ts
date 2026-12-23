import { afterEach, expect, it, vi } from "vitest"

afterEach(() => vi.restoreAllMocks())

it("colours a line to its end, however slow the machine", async () => {
  const answer = new Promise<{ tokens?: { c: string; k?: string }[][] }>((resolve) => {
    vi.stubGlobal("postMessage", resolve)
  })
  await import("../src/lib/highlight.worker")
  // Every look at the clock finds a second gone.
  let now = 0
  vi.spyOn(Date, "now").mockImplementation(() => (now += 1000))
  const worker = globalThis as unknown as { onmessage(event: { data: unknown }): void }
  worker.onmessage({ data: { id: 1, code: 'const hit = "a"', lang: "typescript" } })
  const [line] = (await answer).tokens!
  expect(line!.find(({ c }) => c.includes("a"))).toMatchObject({ k: "var(--code-string)" })
})

import { expect, it, vi } from "vitest"

/**
 * The key a code's colours are kept under. A long code still being written is hashed on from its
 * last text; given any texts asked for in between, its key is the one it has when hashed whole.
 */
it("gives a growing code the key of the whole text", async () => {
  const { highlightCacheKey: grown } = await import("../src/lib/highlighter")
  const code = Array.from({ length: 400 }, (_, i) => `const crate${i} = "${i * 7}"`).join("\n")
  const got = new Map<string, string>()
  for (let end = 1500; end <= code.length; end += 137) {
    for (const text of [code.slice(0, end), `other ${code.slice(0, end)}`, code.slice(0, end - 900)]) {
      got.set(text, grown("ts", text))
    }
  }
  for (const [text, key] of got) {
    vi.resetModules()
    const { highlightCacheKey: whole } = await import("../src/lib/highlighter")
    expect(whole("ts", text)).toBe(key)
  }
  expect(new Set(got.values()).size).toBe(got.size)
})

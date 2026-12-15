import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { ChangesPath } from "../src/components/changes"
import { Markdown } from "../src/components/markdown"
import { metaWraps } from "../src/components/trace"
import { endKeepCount } from "../src/components/truncate"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

// d4 K1-01: one priority for every row. The target gives way down to its least form; only then
// does the meta wrap. d3 K1-01's purpose (a file name never cut at its start, never a bare '/name')
// is kept by the path rule in truncate.test.tsx.
describe("row priority (d4 K1-01)", () => {
  it("keeps a command's first two words as its least form", () => {
    expect(endKeepCount("pnpm test session-list")).toBe("pnpm test".length)
    expect(endKeepCount("pnpm install")).toBe("pnpm install".length)
    expect(endKeepCount("ls")).toBe(2)
  })

  // The tool-calls pattern row '读取了 …/refresh.test.ts 118 毫秒' in its 320px frame: icon 16,
  // title 42, meta 52; the path's least form (`refr….ts`) is 63px.
  const row = { gap: 8, fixed: [16, 42, 52], keep: 63 }
  it("stays on one line at 320px, where the stem cut fits", () => {
    expect(metaWraps({ room: 320 - 32, ...row })).toBe(false)
  })
  it("wraps the meta at 180px, where even the least form does not fit", () => {
    expect(metaWraps({ room: 180, ...row })).toBe(true)
  })
  it("counts a trailing chevron as a part that never gives way", () => {
    expect(metaWraps({ room: 200, ...row })).toBe(false)
    expect(metaWraps({ room: 200, ...row, fixed: [...row.fixed, 16] })).toBe(true)
  })

  // d5 K1-01: the Trace dock Messages row at 390 (336px): icon 16, badge 'tool_call_output' 135,
  // time 57, chevron 16 (256 with gaps); the preview's end-cut least form is 86px. Per DE an
  // end-cut target gives way to nothing before the meta wraps, in a row of 240px or more.
  const dock = { gap: 8, fixed: [16, 135, 57, 16], keep: 86 }
  it("keeps an end-cut row on one line at 336px (d5 K1-01)", () => {
    expect(metaWraps({ room: 336, ...dock })).toBe(true)
    expect(metaWraps({ room: 336, ...dock, endCut: true })).toBe(false)
  })
  it("still wraps a path row whose least form does not fit at 336px (d5 K1-01)", () => {
    expect(metaWraps({ room: 336, ...dock, keep: 120 })).toBe(true)
  })
  it("keeps the end-cut least form below 240px (d5 K1-01)", () => {
    // message-scroller 'Sticky' failed row at 390: 193px, icon 16, title 50, meta 44, chevron 16.
    expect(metaWraps({ room: 193, gap: 8, fixed: [16, 50, 44, 16], keep: 70, endCut: true })).toBe(true)
  })

  it("lays a wrapped meta out last, so a trailing mark stays at the end of line 1", () => {
    expect(css).toMatch(/\.pk-trace-line\[data-meta-wrap\] > \.pk-trace-meta \{\s*@apply order-last ms-0 basis-full ps-0;/)
    expect(css).toMatch(/\.pk-trace-line\[data-meta-wrap\] > \.pk-trace-meta \+ \* \{\s*@apply ms-auto;/)
  })
})

// d4 K1-02: a box around a mark (a tooltip trigger) is the mark: one line tall at the line's
// start, so the row stays 20px. d3 K1-03's purpose (a mark on a wrapped row's first line) holds:
// the bare mark keeps h-[1lh] self-start.
describe("a wrapped mark (d4 K1-02)", () => {
  it("treats a wrapper holding a TraceIcon as the mark", () => {
    expect(css).toMatch(/\.pk-trace-line > :has\(> \[data-slot=trace-icon\]\):not\(\[data-slot\^=trace-\]\) \{\s*@apply flex h-\[1lh\] shrink-0 items-center self-start;/)
    expect(css).toMatch(/\.pk-trace-icon \{\s*@apply h-\[1lh\] w-4 self-start/)
  })
})

// d4 K1-03: a pipeline replaces the grammar, not the kit's punctuation pass.
describe("code chip punctuation with a pipeline (d4 K1-03)", () => {
  const pipeline = { remarkPlugins: [], rehypePlugins: [], streamingRehypePlugins: [] }
  it("glues the closing and opening marks to the chip, settled and streaming", () => {
    for (const streaming of [false, true]) {
      const html = renderToStaticMarkup(
        <Markdown pipeline={pipeline} streaming={streaming}>{"Stopped (`proc-8d24f7b1`). See `hooks#hook-points`、`hooks#matchers`."}</Markdown>
      )
      expect(html).toContain('<span class="pk-markdown-code-punct">(<code>proc-8d24f7b1</code>)</span>')
      expect(html).toContain('<span class="pk-markdown-code-punct"><code>hooks#hook-points</code>、</span>')
    }
  })
})

// d4 K1-06: one anatomy for a changed file's path: the code face, cut by the kit path rule.
describe("ChangesPath (d4 K1-06)", () => {
  it("renders the path through a middle Truncate in the code face", () => {
    const html = renderToStaticMarkup(<ChangesPath path="src/auth/refresh.ts" />)
    expect(html).toContain('data-position="middle"')
    expect(html).toContain('data-truncate-name-part="stem"')
    expect(html.replace(/<[^>]+>/g, "")).toBe("src/auth/refresh.ts")
    expect(css).toMatch(/\.pk-changes-path \{\s*@apply font-mono text-\[0\.8125rem\]/)
  })
  it("shows a bare file name whole, with no head", () => {
    const html = renderToStaticMarkup(<ChangesPath path="README.md" />)
    expect(html).not.toContain('data-truncate-part="head"')
    expect(html.replace(/<[^>]+>/g, "")).toBe("README.md")
  })
})

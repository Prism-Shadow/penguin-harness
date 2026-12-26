import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// Tailwind 4's `outline-none` sets `outline-style: none`, and `outline-2` only sets the width and
// `outline-style: var(--tw-outline-style)`, which `outline-none` already set to none. So a focus
// outline written `outline-none focus-visible:outline-2` draws nothing (F1-a11y-002: Suggestions,
// TimelineLanes, the Diff content and the TOC demo all shipped that way). Every `outline-2` (or
// wider) under a variant must name the style in the same class list: `<variant>:outline-solid`.
// The outline-none can sit in another file (Diff: TSX outline-none, CSS outline-2), so the rule is
// per class list, not per pair.
const roots = ["../src", "../../kit-site/src"].map((p) => fileURLToPath(new URL(p, import.meta.url)))

// The manifest is a sorted set of individual tokens, not a list used by any element.
// The source files that generate it are checked in their original class lists below.
const generatedManifest = fileURLToPath(new URL("../src/styles/layout.css", import.meta.url))

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (path === generatedManifest) return []
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path)
    return /\.(tsx?|css|mdx)$/.test(name) ? [path] : []
  })
}

const width = /(?:^|[\s"'`])((?:[\w-]+:|\[[^\]]+\]:)*)outline-(?:[2-8]|\[\d)/g

describe("focus outlines", () => {
  it("every variant outline width also sets outline-solid", () => {
    const bad: string[] = []
    for (const file of roots.flatMap(files)) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          for (const m of line.matchAll(width)) {
            const variant = m[1]
            if (!line.includes(`${variant}outline-solid`)) bad.push(`${file}:${i + 1} ${variant}outline-…`)
          }
        })
    }
    expect(bad).toEqual([])
  })
})

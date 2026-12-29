import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// The app icons' files, read as the page loads them: the owner's drawings, one per app, plugin and
// idea to start from.
//
// - Every file is a square drawing on a clear ground, made of plain shapes: no script, no filter,
//   no picture and nothing fetched from elsewhere. An icon is painted again whenever the card
//   behind it changes colour, and a live blur costs more than the rest of the icon together.
// - A drawing keeps inside its canvas and stays small, so a page of them loads at once.
// - Two things never wear one drawing (owner 2026-12-24), but for a plugin that is one app, named in
//   `SAME` of app-icon.tsx, and one pair by the owner's word of 2026-12-24: the dock's Agents panel and
//   the sidebar's Agents are both `agents`. packages/web/test/page-drawings.test.ts holds that no
//   other page of the sidebar shares its drawing with a panel.

const dir = join(import.meta.dirname, "../src/assets/app-icons")
const files = readdirSync(dir)
const read = (file: string) => readFileSync(join(dir, file), "utf8")

describe("the app icons' files", () => {
  it("are each their own: no two files hold one drawing", () => {
    const seen = new Map<string, string>()
    for (const file of files) {
      const svg = read(file).trim()
      expect(seen.get(svg), `${file} is the same drawing as`).toBeUndefined()
      seen.set(svg, file)
    }
  })
})

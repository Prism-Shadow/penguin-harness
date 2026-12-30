/**
 * What the home page says and shows (src/pages/home.tsx, src/home/).
 *
 * Given the apps' files,
 * Then what the page says of each is counted from them: the lines of the app, those of its drawings, and
 *   the kit's names without the types. The notes for our own checks are no line of the Agent's.
 *
 * Given the kit's names an app imports,
 * Then the kit's lines are those of the files behind them, each file once, without notes and empty lines.
 *
 * And no penguin of the app is on the page but the logo.
 */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"

import { count, countAll } from "./app-lines.mjs"
import { codeLines, kitLines, reached } from "./kit-lines.mjs"

const src = path.join(import.meta.dirname, "../../src")

test("what is said of an app is counted from its files", () => {
  const app = 'import * as React from "react"\nimport { Button, type Color } from "@prismshadow/penguin-kit"\n\n// ui-allow raw-color: a note\nexport default () => <Button />\n'
  const { kit, ...own } = count(app, "// a leaf\nexport const Leaf = null\n")
  assert.deepEqual(own, { lines: 4, drawing: 2, names: ["Button"] })
  assert.equal(kit, kitLines(["Button"]))
  assert.deepEqual(Object.keys(countAll()), ["darkroom", "florist", "menu", "roast", "wall"])
})

test("the kit's lines are the code behind the names", () => {
  assert.equal(codeLines("// a\nconst a = 1\n\n/** b\n c */\nexport const b = () => <p>\n {/* note */}\n hi\n</p>\n"), 4)
  assert.equal(kitLines(["FieldLabel", "Field"]), kitLines(["Field"]))
  const files = reached(["Button"]).map((file) => path.basename(file))
  assert.ok(files.includes("button.tsx") && !files.includes("index.ts") && !files.some((file) => /test/.test(file)), files.join())
  assert.throws(() => kitLines(["NoSuchPart"]))
})

test("no penguin of the app is on the page", () => {
  const files = fs.readdirSync(path.join(src, "home"), { recursive: true }).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(src, "home", f))
  for (const file of [path.join(src, "pages/home.tsx"), ...files]) assert.doesNotMatch(fs.readFileSync(file, "utf8"), /AgentAvatar|avatars\/|penguin[-\w]*\.(svg|png|webp)/i, file)
})

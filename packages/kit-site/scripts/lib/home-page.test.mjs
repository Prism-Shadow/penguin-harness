/**
 * What the home page says and shows (src/pages/home.tsx, src/home/).
 *
 * Given the apps' files,
 * Then what the page says of each is counted from them: the lines of the app, those of its drawings, and
 *   the kit's names without the types. The notes for our own checks are no line of the Agent's.
 *
 * Given the 33 builds,
 * Then the averages and the per cents are those of the published count, and every build that is called
 *   finished was not stopped.
 *
 * Given a wish,
 * Then the sentence for the Agent names the guide of this very site and ends with the wish.
 *
 * And no penguin of the app is on the page but the logo.
 */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"

import { count, countAll } from "../count-app-lines.mjs"
import { builds, characters, finished, less, mean } from "../../src/home/builds.ts"
import { sentenceFor } from "../../src/home/sentence.ts"

const src = path.join(import.meta.dirname, "../../src")

test("what is said of an app is counted from its files", () => {
  const app = 'import * as React from "react"\nimport { Button, type Color } from "@prismshadow/penguin-kit"\n\n// ui-allow raw-color: a note\nexport default () => <Button />\n'
  assert.deepEqual(count(app, "// a leaf\nexport const Leaf = null\n"), { lines: 4, drawing: 2, names: ["Button"] })
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(src, "home/app-lines.json"), "utf8")), countAll())
})

test("the comparison says what the builds were", () => {
  assert.deepEqual([builds.kit.length, builds.earlier.length], [15, 18])
  assert.deepEqual([finished("kit"), finished("earlier")], [14, 3])
  assert.deepEqual([mean("kit", "tokens").toFixed(1), mean("earlier", "tokens").toFixed(1)], ["12.2", "14.2"])
  assert.equal(less(mean("kit", "tokens"), mean("earlier", "tokens")), 14)
  assert.deepEqual([mean("kit", "css"), Math.round(mean("earlier", "css"))], [0, 1236])
  assert.equal(less(characters.kit, characters.earlier), 37)
})

test("the sentence for the Agent has the guide's address and the wish", () => {
  assert.equal(sentenceFor("en", "https://kit.example/", "I keep bees."), "Read https://kit.example/skills.md and use Penguin Kit to build this app: I keep bees.")
  assert.equal(sentenceFor("zh", "https://kit.example/", "我养蜂。"), "读一下 https://kit.example/skills.md，用 Penguin Kit 做这个应用：我养蜂。")
})

test("no penguin of the app is on the page", () => {
  const files = fs.readdirSync(path.join(src, "home"), { recursive: true }).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(src, "home", f))
  for (const file of [path.join(src, "pages/home.tsx"), ...files]) assert.doesNotMatch(fs.readFileSync(file, "utf8"), /AgentAvatar|avatars\/|penguin[-\w]*\.(svg|png|webp)/i, file)
})

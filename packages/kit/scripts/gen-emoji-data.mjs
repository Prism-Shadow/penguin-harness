#!/usr/bin/env node
/**
 * Writes the EmojiPicker's bundled data from Emojibase (emojibase-data, MIT, https://emojibase.dev),
 * so the picker works offline and asks no third party for anything. What an emoji is (its group,
 * version and skins) goes to src/data/emoji.json once, its words to src/data/emoji-<locale>.json in
 * the same order, each a list of its label and then its tags; the picker puts the two together as
 * frimousse's `EmojiData` and drops what the browser cannot draw at run time.
 *
 *   node scripts/gen-emoji-data.mjs <path to an unpacked emojibase-data package>
 *
 * (e.g. `npm pack emojibase-data@16 && tar xzf emojibase-data-*.tgz` gives ./package).
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { emojiFacts } from "../src/lib/emoji-table.ts"
import { packEmojis } from "./pack-emojis.mjs"

const here = path.dirname(fileURLToPath(import.meta.url))
const source = process.argv[2]
if (!source) throw new Error("Pass the emojibase-data directory.")
const version = JSON.parse(fs.readFileSync(path.join(source, "package.json"), "utf8")).version
const tones = ["none", "light", "medium-light", "medium", "medium-dark", "dark"]
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1)
let shared

function write(name, data) {
  const out = path.join(here, `../src/data/${name}.json`)
  fs.writeFileSync(out, JSON.stringify(data))
  console.log(out, (fs.statSync(out).size / 1024).toFixed(0) + " KB")
}

for (const locale of ["en", "zh"]) {
  const emojis = JSON.parse(fs.readFileSync(path.join(source, locale, "data.json"), "utf8"))
  const messages = JSON.parse(fs.readFileSync(path.join(source, locale, "messages.json"), "utf8"))
  const flags = messages.subgroups.find((s) => s.key === "country-flag" || s.key === "subdivision-flag")
  const words = []
  const facts = emojis
    .filter((e) => "group" in e)
    .map((e) => {
      const skins = e.skins?.filter((s) => typeof s.tone === "number")
      const aliases = e.skins?.filter((s) => Array.isArray(s.tone)).map((s) => s.emoji)
      words.push([
        capital(e.label),
        // A tag the label already holds adds nothing to a search (a label match finds the emoji
        // anyway) and only weighs on the bundle: test/emoji-search-tags.test.ts.
        ...(e.tags ?? []).filter((t) => !e.label.toLowerCase().includes(t.toLowerCase())),
      ])
      return {
        emoji: e.emoji,
        category: e.group,
        version: e.version,
        ...(flags && e.subgroup === flags.order ? { countryFlag: true } : {}),
        ...(skins?.length ? { skins: Object.fromEntries(skins.map((s) => [tones[s.tone], s.emoji])) } : {}),
        ...(aliases?.length ? { aliases } : {}),
      }
    })
  if (shared && !isDeepStrictEqual(shared, facts)) throw new Error(`${locale} lists other emoji than en.`)
  shared = facts
  write(`emoji-${locale}`, {
    locale,
    categories: messages.groups
      .filter((g) => g.key !== "component")
      .map((g) => ({ index: g.order, label: capital(g.message) })),
    skinTones: Object.fromEntries(messages.skinTones.map((s) => [s.key, capital(s.message)])),
    emojis: words,
  })
}
const table = packEmojis(shared)
const back = emojiFacts(table)
const off = shared.findIndex((facts, i) => !isDeepStrictEqual(facts, back[i]))
if (off >= 0) throw new Error(`${shared[off].emoji} follows none of the rules of src/lib/emoji-table.ts.`)
write("emoji", { emojibase: version, ...table })

#!/usr/bin/env node
/**
 * Writes the EmojiPicker's bundled data, src/data/emoji-<locale>.json, from Emojibase
 * (emojibase-data, MIT, https://emojibase.dev), so the picker works offline and asks no third
 * party for anything. The output is frimousse's `EmojiData` shape with each emoji's version kept;
 * the picker drops what the browser cannot draw at run time.
 *
 *   node scripts/gen-emoji-data.mjs <path to an unpacked emojibase-data package>
 *
 * (e.g. `npm pack emojibase-data@16 && tar xzf emojibase-data-*.tgz` gives ./package).
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const source = process.argv[2]
if (!source) throw new Error("Pass the emojibase-data directory.")
const version = JSON.parse(fs.readFileSync(path.join(source, "package.json"), "utf8")).version
const tones = ["none", "light", "medium-light", "medium", "medium-dark", "dark"]
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1)

for (const locale of ["en", "zh"]) {
  const emojis = JSON.parse(fs.readFileSync(path.join(source, locale, "data.json"), "utf8"))
  const messages = JSON.parse(fs.readFileSync(path.join(source, locale, "messages.json"), "utf8"))
  const flags = messages.subgroups.find((s) => s.key === "country-flag" || s.key === "subdivision-flag")
  const data = {
    locale,
    emojibase: version,
    categories: messages.groups
      .filter((g) => g.key !== "component")
      .map((g) => ({ index: g.order, label: capital(g.message) })),
    skinTones: Object.fromEntries(messages.skinTones.map((s) => [s.key, capital(s.message)])),
    emojis: emojis
      .filter((e) => "group" in e)
      .map((e) => {
        const skins = e.skins?.filter((s) => typeof s.tone === "number")
        const aliases = e.skins?.filter((s) => Array.isArray(s.tone)).map((s) => s.emoji)
        return {
          emoji: e.emoji,
          category: e.group,
          version: e.version,
          label: capital(e.label),
          // A tag the label already holds adds nothing to a search (a label match finds the emoji
          // anyway) and only weighs on the bundle: test/emoji-search-tags.test.ts.
          tags: (e.tags ?? []).filter((t) => !e.label.toLowerCase().includes(t.toLowerCase())),
          ...(flags && e.subgroup === flags.order ? { countryFlag: true } : {}),
          ...(skins?.length ? { skins: Object.fromEntries(skins.map((s) => [tones[s.tone], s.emoji])) } : {}),
          ...(aliases?.length ? { aliases } : {}),
        }
      }),
  }
  const out = path.join(here, `../src/data/emoji-${locale}.json`)
  fs.writeFileSync(out, JSON.stringify(data))
  console.log(out, (fs.statSync(out).size / 1024).toFixed(0) + " KB")
}

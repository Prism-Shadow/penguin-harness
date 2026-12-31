/**
 * The table of src/data/emoji.json (its form: src/lib/emoji-table.ts) from what Emojibase says of each
 * emoji: skin tones and pairs follow a rule, so only the rule's name is kept, a tenth of the bytes.
 */
const TONE = /[\u{1F3FB}-\u{1F3FF}]/gu

export function packEmojis(emojis) {
  const versions = [...new Set(emojis.map((e) => e.version))].sort((a, b) => a - b)
  const rows = []
  const pairs = {}
  for (const { emoji, category, version, countryFlag, skins, aliases } of emojis) {
    if (rows.at(-1)?.[0] !== category) rows.push([category, [], ""])
    const row = rows.at(-1)
    const mark = countryFlag ? "!" : skins ? String(skins.light.match(TONE).length) : ""
    row[1].push(emoji + mark)
    row[2] += String.fromCharCode(97 + versions.indexOf(version))
    if (aliases) {
      let n = 0
      pairs[emoji] = aliases[0].replace(TONE, () => String(++n))
    }
  }
  return { versions, rows: rows.map(([category, row, letters]) => [category, row.join(" "), letters]), pairs }
}

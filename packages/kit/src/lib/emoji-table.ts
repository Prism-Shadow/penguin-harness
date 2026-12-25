import type { EmojiData } from "frimousse"

/** What an emoji is, whatever the language: all of it but its words. */
type EmojiFacts = Omit<EmojiData["emojis"][number], "label" | "tags"> & { aliases?: string[] }

/** src/data/emoji.json, as scripts/pack-emojis.mjs writes it. */
export interface EmojiTable {
  /** The Emojibase version an emoji came with; each stands in `rows` as a letter, `a` for the first. */
  versions: number[]
  /**
   * One row for each category: its emoji, a space between two, and their versions, a letter each. After
   * an emoji `1` says that it takes a skin tone, `2` that both people in it take the same one, and `!`
   * that it is a country's flag.
   */
  rows: [category: number, emojis: string, versions: string][]
  /** The pairs in two skin tones, by the emoji of the pair: `1` and `2` stand where the tones go. */
  pairs: Record<string, string>
}

const TONES = ["light", "medium-light", "medium", "medium-dark", "dark"] as const
const TONE = ["\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"]

/** The tone stands after the person, in place of the sign that asks for a picture in colour. */
function inTone(emoji: string, tone: string, both: boolean) {
  const person = emoji.codePointAt(0)! > 0xffff ? 2 : 1
  const rest = emoji[person] === "\uFE0F" ? person + 1 : person
  return emoji.slice(0, person) + tone + emoji.slice(rest) + (both ? tone : "")
}

/** Every emoji of the table, in Emojibase's order, which the words of each language follow. */
export function emojiFacts({ versions, rows, pairs }: EmojiTable): EmojiFacts[] {
  return rows.flatMap(([category, emojis, letters]) =>
    emojis.split(" ").map((entry, i) => {
      const mark = "12!".includes(entry.at(-1)!) ? entry.at(-1) : undefined
      const emoji = mark ? entry.slice(0, -1) : entry
      const facts = { emoji, category, version: versions[letters.charCodeAt(i) - 97] } as EmojiFacts
      if (mark === "!") facts.countryFlag = true
      else if (mark) {
        facts.skins = Object.fromEntries(
          TONES.map((name, t) => [name, inTone(emoji, TONE[t], mark === "2")])
        ) as EmojiFacts["skins"]
      }
      const pair = pairs[emoji]
      if (pair) {
        facts.aliases = TONE.flatMap((one) =>
          TONE.filter((two) => two !== one).map((two) => pair.replace("1", one).replace("2", two))
        )
      }
      return facts
    })
  )
}

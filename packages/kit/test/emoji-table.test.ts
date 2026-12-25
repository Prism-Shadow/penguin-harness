import { expect, it } from "vitest"
import table from "../src/data/emoji.json"
import en from "../src/data/emoji-en.json"
import { emojiFacts, type EmojiTable } from "../src/lib/emoji-table"

const facts = emojiFacts(table as unknown as EmojiTable)
const of = (emoji: string) => facts.find((f) => f.emoji === emoji)!

it("the table of emoji gives each one back, in the order of the words", () => {
  expect(facts).toHaveLength(en.emojis.length)
  expect(en.emojis[facts.indexOf(of("👋"))][0]).toBe("Waving hand")
  expect(of("😀")).toEqual({ emoji: "😀", category: 0, version: 1 })
  expect(facts.filter((f) => f.countryFlag)).toHaveLength(259)
  expect(facts.every((f) => typeof f.version === "number")).toBe(true)
})

it("a skin tone stands after the person, and after both where two take the same one", () => {
  expect(of("👋").skins?.medium).toBe("👋🏽")
  expect(of("✌️").skins?.dark).toBe("✌🏿")
  expect(of("👩\u200D❤️\u200D👨").skins?.light).toBe("👩🏻\u200D❤️\u200D👨🏻")
})

it("a pair knows its twenty mixed tones", () => {
  const pair = of("🤝")
  expect(pair.aliases).toHaveLength(20)
  expect(pair.aliases?.[0]).toBe("🫱🏻\u200D🫲🏼")
  expect(new Set(pair.aliases).size).toBe(20)
})

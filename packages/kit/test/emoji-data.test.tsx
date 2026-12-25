import * as React from "react"
import type { EmojiDataResolver } from "frimousse"
import { renderToString } from "react-dom/server"
import { expect, it, vi } from "vitest"
import { EmojiPicker, KitProvider } from "../src"

const given = vi.hoisted(() => ({ resolve: undefined as unknown }))
vi.mock("frimousse", async (load) => ({
  ...(await load<object>()),
  EmojiPicker: {
    Root: (props: { resolveEmojiData: unknown }) => {
      given.resolve = props.resolveEmojiData
      return null
    },
  },
}))

it.each([
  ["en", "Grinning face", "cheerful"],
  ["zh", "嘿嘿", "笑脸"],
] as const)("hands the picker each emoji with its words in %s", async (locale, label, tag) => {
  renderToString(<KitProvider locale={locale}><EmojiPicker /></KitProvider>)
  const data = await (given.resolve as EmojiDataResolver)(locale, { emojiVersion: 16 })
  expect(data.locale).toBe(locale)
  const [first] = data.emojis
  expect(first).toMatchObject({ emoji: "😀", category: 0, version: 1, label })
  expect(first!.tags).toContain(tag)
  const hand = data.emojis.find((e) => e.emoji === "👋")
  expect(hand?.skins?.dark).toBe("👋🏿")
  expect(data.emojis.every((e) => typeof e.label === "string" && Array.isArray(e.tags))).toBe(true)
})

import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { emojiFacts } from "../src/lib/emoji-table"

// The emoji data leaves out a tag its own label already contains (gen-emoji-data.mjs). The picker's
// search (frimousse) keeps an emoji when the query is in its label or in any tag, so a dropped tag
// can never be the only thing a query matched. These are the result sets the full tags gave, per
// query: the count and a fingerprint of the sorted emoji. A trim that changed what a search finds
// fails here.
const BEFORE: Record<"en" | "zh", Record<string, [number, string]>> = {
  "en": {
    "smile": [
      26,
      "c940dce95015"
    ],
    "heart": [
      46,
      "afff6d33b136"
    ],
    "cat": [
      51,
      "9dd60de5f990"
    ],
    "fire": [
      11,
      "4dd56bd6f374"
    ],
    "thumbs": [
      2,
      "42ac5894c227"
    ],
    "face": [
      165,
      "f383b663facf"
    ],
    "hand": [
      75,
      "88e94cd24355"
    ],
    "flag": [
      275,
      "437ce32a8069"
    ],
    "red": [
      61,
      "6a4b21ab3269"
    ],
    "party": [
      13,
      "6e383e7a25c4"
    ],
    "rocket": [
      4,
      "ee43e85a1a97"
    ],
    "check": [
      6,
      "9b62a441ddc4"
    ],
    "tree": [
      6,
      "cccbbd98e591"
    ],
    "sun": [
      17,
      "8541a5e18f79"
    ],
    "laugh": [
      6,
      "aa1bc3a68ce3"
    ],
    "cry": [
      9,
      "554385c3dd36"
    ],
    "food": [
      56,
      "e7bd3b75ffd7"
    ],
    "car": [
      81,
      "3fb97422872b"
    ],
    "star": [
      16,
      "6917eb044215"
    ],
    "music": [
      19,
      "5011d13fa80f"
    ],
    "ok": [
      51,
      "85624a3ab048"
    ],
    "eye": [
      36,
      "fea87f31f7ef"
    ]
  },
  "zh": {
    "笑": [
      40,
      "50f424c8c127"
    ],
    "心": [
      83,
      "418ecf77afcd"
    ],
    "猫": [
      14,
      "1137526c610e"
    ],
    "火": [
      35,
      "404fcdc983c4"
    ],
    "手": [
      119,
      "f6418028f167"
    ],
    "脸": [
      141,
      "53907c7e4af2"
    ],
    "旗": [
      275,
      "d9c75925332f"
    ],
    "红": [
      50,
      "25f916b5be7d"
    ],
    "树": [
      13,
      "7d1b65b3c4e9"
    ],
    "太阳": [
      12,
      "9f8434a4840b"
    ],
    "哭": [
      6,
      "bd1319502f8e"
    ],
    "车": [
      56,
      "1444e21ac70b"
    ],
    "星": [
      44,
      "727d496d788b"
    ],
    "音乐": [
      19,
      "bfca720edf55"
    ],
    "眼": [
      33,
      "2ecb296a9a4a"
    ]
  }
}

type Emoji = { emoji: string; label: string; tags: string[] }

function search(emojis: Emoji[], query: string) {
  const q = query.toLowerCase().trim()
  return emojis.filter((e) => e.label.toLowerCase().includes(q) || e.tags.some((t) => t.toLowerCase().includes(q)))
}

describe.each(["en", "zh"] as const)("emoji search (%s)", (locale) => {
  // The picker puts the shared file and the language's words together by their place in the list.
  const read = (file: string) =>
    JSON.parse(readFileSync(path.resolve(__dirname, `../src/data/${file}.json`), "utf8"))
  const shared: Pick<Emoji, "emoji">[] = emojiFacts(read("emoji"))
  const words: [string, ...string[]][] = read(`emoji-${locale}`).emojis
  const data = { emojis: words.map(([label, ...tags], i) => ({ ...shared[i]!, label, tags })) }

  it("has words for every emoji", () => expect(data.emojis.every((e) => e.emoji && e.label)).toBe(true))
  it("lists as many as the shared file", () => expect(data.emojis).toHaveLength(shared.length))

  it.each(Object.entries(BEFORE[locale]))("finds the same emoji for %s", (query, [count, print]) => {
    const found = search(data.emojis, query).map((e) => e.emoji).sort().join("")
    expect([search(data.emojis, query).length, createHash("sha1").update(found).digest("hex").slice(0, 12)]).toEqual([count, print])
  })

  it("keeps no tag its label already holds", () => {
    const repeated = data.emojis.filter((e) => e.tags.some((t) => e.label.toLowerCase().includes(t.toLowerCase())))
    expect(repeated.map((e) => e.emoji)).toEqual([])
  })
})

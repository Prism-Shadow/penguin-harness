/**
 * Notes that are for the people who work here and not for a reader of the site: who asked for a rule, their
 * words, the number of a review, the plans in docs/ui-rewrite. DESIGN.md, the component pages and the examples' comments are published as
 * they are written (Markdown variants, llms-full.txt, the skill), so such a note gets out from any of them.
 * The rule and its reason stay; a date may stay as "(since 2026-12-24)" or 「（自 2026-12-24 起）」.
 */
const DAY = String.raw`20\d\d-\d\d`
const NOTES = [
  // Who asked for it: "(owner, 2026-12-24", "the owner's call", "负责人 2026-12-24", "负责人的决定".
  new RegExp(String.raw`\b(?:owner|user|lead|reviewer)(?:['’]s)?[ ,(]{1,3}${DAY}`, "i"),
  /\bowner(?:['’]s)? (?:call|ruling|word|decision|principle|reference|request)\b/i,
  /\b(?:with|by|for|ask) the owner(?:['’]s word)?(?=[);:]|, 20| \(20)/i,
  /\b(?:user|open) decision\b/i,
  /\buntil it is ruled\b/i,
  new RegExp(String.raw`(?:负责人|所有者|用户|评审人?)[ ，,（(]{0,2}${DAY}`),
  /(?:负责人|所有者)(?:的?决定|的?裁定|指定|的?要求)|等负责人|裁定/,
  // Their words, after a date in brackets: "(since 2026-12-24: 「…」)".
  new RegExp(String.raw`[（(][^（()）\n"'{]{0,60}${DAY}(?:-\d\d)?[^（()）\n"'{]{0,60}[:：] ?(?:\\?["“「])`),
  // A review and its number: "review d1", "D9", "V3R5-cc-010", "d1 评审".
  /\breview [a-z]\d+\b|\b[a-z]\d+ 评审|\bV\dR\d+-[a-z]+-\d+/i,
  // The plans of the work, which a reader of the site has not got.
  /docs\/ui-rewrite/,
]

/** The notes in a text, each with the words around it. */
export function internalNotes(text) {
  const found = []
  for (const note of NOTES) {
    for (const m of text.matchAll(new RegExp(note.source, `${note.flags}g`))) {
      found.push(text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, " ").trim())
    }
  }
  return found
}

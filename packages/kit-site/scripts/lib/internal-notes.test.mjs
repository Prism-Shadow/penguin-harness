import assert from "node:assert/strict"
import { test } from "node:test"

import { internalNotes } from "./internal-notes.mjs"

test("a note on who asked, their words or a review is found, in both languages", () => {
  for (const text of [
    "a dialog's padding is 24px (owner 2026-12-24); the gap",
    "(owner, 2026-12-25, of a tile torn out of the page",
    "slides to the new option (owner's call, 2026-12: a chip",
    "is an open decision (review d1, D9, with the owner); until it is ruled",
    "keeps its size (user decision, 2026-09-29)",
    'on its own surface (since 2026-12-24: "the icons have to stay")',
    "hides its controls once the media fails (V3R5-cc-010)",
    "对话框内边距为 24px（用户 2026-12-24）；",
    "以 `spatial.fast` 滑到新选项（负责人的决定，2026-12：",
    "尚未决定（d1 评审的 D9，等负责人裁定）",
    "Reviewers check screenshots against it (docs/ui-rewrite/review-loop.md).",
    "（自 2026-12-24 起：「顶栏和正文是一个材质的」）",
  ])
    assert.equal(internalNotes(text).length > 0, true, text)
})

test("a rule with its date, and the words of the product, are none", () => {
  for (const text of [
    "a dialog's padding is 24px (since 2026-12-24); the gap",
    "it hangs over the line (since 2026-12-24; a mask fade before, which lay over words)",
    "对话框内边距为 24px（自 2026-12-24 起）；",
    "Only the project’s owner can change keys and model settings.",
    "Agree on the owner, what evidence to collect and when the team",
    "用户自己选的颜色优先。更换账单负责人",
    '{ date: "2026-04-01", running: 245 }',
    'React.useState<DatePickerRange>({ from: "2026-06-24", to: "2026-06-30" })',
    'e.jsx(n.h3,{id:"2026-05-17-default-spacing",children:"2026-05-17 Default Spacing"})',
    "Pinned by the user: keep it when the chat is compacted.",
  ])
    assert.deepEqual(internalNotes(text), [], text)
})

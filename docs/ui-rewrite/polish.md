# Patterns polish backlog

This is what is left after the patterns v2 review loop (rounds 1–15, branch `patterns/v2`). None of it is P0 or P1. Shots are under `.review/patterns-v2/round-15/` unless a line says otherwise. Each round's `findings.json` has the full list.

## P2

- **Glossary coverage for pattern-page words** (R15-norms-001). The pattern pages use several words that have no glossary entry:
  - dialog 对话框
  - field 字段
  - confirmation 确认
  - permission rule 权限规则
  - Ask (the rule action) 询问
  - inline 内联
  - Do / Don’t 推荐 / 避免

  Without an entry, `check-glossary` cannot catch drift such as 弹窗. Add `proposed` entries with forbidden variants, and keep the missing-term and pair-forbidden counts at their baselines. Shots: `patterns_choosing-a-surface/light-zh-1440.png`, `patterns_notification-hierarchy/light-zh-1440.png`, `tool-approval-hero-4-light-zh.png`.

## P3, recurring (seen in three or more rounds)

- **Two warning shields in the Waiting state.** The tool row and the approval card title each show one. Shot: `tool-approval-hero-1-light-en.png`.
- **Blocked state has no separator.** The deny-rule row sits on the conversation without a hairline; do/don’t pair 3 has one. Shot: `tool-approval-hero-3-light-en.png`.
- **Banner wraps inside the narrow frame.** The banner in Notifications Do 1 wraps and drops Retry to its own line; the hero keeps it inline. Shot: `patterns_notification-hierarchy/light-en-1440.png`.
- **Mobile toast is out of line.** In the Notifications hero at 390, the toast starts about 4px left of the card. Shot: `patterns_notification-hierarchy/light-zh-390.png`.
- **Dashed placeholder.** The archived row in Notifications Do 3 is the only dashed border on the site. Shot: `patterns_notification-hierarchy/light-en-1440.png`.
- **zh guideline bullets and footer break inside words at 390.** Examples: 对/话框, 某一/行, 源代码/在. `break-keep` covers only short status and error lines (DESIGN.md §Long content); decide whether guideline list items get it too. Shots: `patterns_choosing-a-surface/light-zh-390.png`, `patterns/light-zh-390.png`.
- **Unequal frame space.** Do/don’t frames are stretched to equal height with the specimen top-aligned, so the shorter frame has empty space under it. Shot: `patterns_tool-approval/light-en-1440.png` (Don’t 2).
- **Kbd hints (Y, N, J) show on touch widths.** Shot: `patterns_tool-approval/light-en-390.png`.

## P3, single round

- **Allowed and Blocked hero states.** The column is left-aligned inside the wide stage (R15-visual-001).
- **Deny description breaks after the code.** "…denies / this command." (R15-visual-003). Shot: `patterns_tool-approval/light-en-1440.png`.
- **Surfaces pair 1 alerts differ.** The Don’t alert lacks the description line that the Do alert has (R15-visual-004).
- **Surfaces state caption repeats the tab.** "Detail in place" restates the selected tab (R15-visual-005).
- **zh 旁支任务 reads as translated** (R15-visual-006).
- **Callout guideline scope.** Guideline 2 says "whole page", but the hero shows the callout inside one card (R15-visual-007).
- **Index thumbnail edges.** The Tool approval thumbnail does not share top and bottom edges with the other two (R15-visual-008).
- **Segmented control gap.** The last segmented item looks wider (R15-norms-002). The segments are equal width, so this is a kit question.
- **zh Latin ellipsis.** The zh pages draw the ellipsis in the API key `sk-or-v1-8f2c…` from the CJK face. Mark identifier values `lang="en"` (R14-norms-004).
- **zh agent line.** 改为… reads as translated (R14-visual-004).

## Outside patterns

- **Straight apostrophes in site copy.** English copy outside the pattern pages still uses straight apostrophes; DESIGN.md §Voice asks for typographic quotes.
- **zh label 侧边面板 in `dock-start-page`.** The en label is "Side panel", not the Sheet component, so the shared word is ambiguous.
- **智能体 in `settings-page.tsx`.** `packages/kit-site/src/blocks/settings-page.tsx:130` uses 智能体, which the glossary forbids (it wants Agent). Raised in R12-norms.

## General patterns (forms … long content), left after review round 4

The loop stopped at the 4-round cap. Rounds went P1 5/5 → 1/3 → 0/2 → 0/0 (visual/norms); round 4 P2s were fixed, these stay. Reviews: `.review/patterns-general/r{1..4}/review-{visual,norms}.md`.

- **Do/don’t frames end at different heights when one caption wraps** (shared `DoDont` template; a subgrid would fix it). Shots: `.review/patterns-general/r4/patterns_destructive-actions/light-en-1440.png`, `…/patterns_empty-states/light-en-1440.png`.
- **Kit `Status` `stopped` is a square and its default word is Stopped.** The degraded pages pass Paused/Offline; a square reads as a checkbox in a list row. Shot: `.review/patterns-general/r4/states/degraded-service-2-light-en-1440.png`.
- **Truncate middle cut leaves a gap after the ellipsis** (text-overflow on the head span stops at a glyph boundary). Shot: `.review/patterns-general/r4/patterns_long-content/light-en-1440.png`.
- **`formatHotkey` keeps the stored order and `HotkeyInput` records `mod` first,** so a rebound ⇧⌘O prints ⌘⇧O; the kit should sort modifiers per platform (Apple ⌃⌥⇧⌘, Windows Ctrl+Alt+Shift).
- **DESIGN.md R5’s example “Upload image ⌘U”** uses a key the keyboard-shortcuts note reserves for the browser.
- **No glossary rows for Tooltip (工具提示 vs 提示) and Spinner.**
- **zh page descriptions break inside words at 390** (shared template), e.g. the Forms description.
- **Finished notes disagree with the new ones:** notification-hierarchy writes the undo toast `Archived {name}` (destructive-actions quotes the name), and tool-approval’s queue reads “项等待审批” where Status uses “项待审批”.
- **P3 nits from round 4:** empty-states pair 2/3 and disabled pair 2 still differ in a button besides their point; the destructive “Loses a lot” dialog sits over a Sessions list; the loading stage jumps from the list card to the indexing card; “mac-mini” breaks at its hyphen at 390; the Disabled thumbnail reads as grey lines; examples lack the 500 ms loading minimum, the Retry -ing label and `Empty` in the search no-results state; the workspace delete description lacks “This can’t be undone.”

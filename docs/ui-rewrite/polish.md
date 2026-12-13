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

## Agent patterns: provenance to cost (branch `patterns/agent-a`, rounds 1–4)

The review loop stopped at its cap of four rounds. No P0 or P1 is left. Shots are under `.review/patterns-<slug>/r7/`, with the round-4 fixes checked in `r8/`.

### P2

- **zh body text breaks inside words at 390 on most Agent pages.** Examples: 用/户, 拦/截, 编/辑, 代/码, 标/签页. The cause is site-wide: `keep-all` is set only on the page h1. This is the recurring P3 above. Segmenting zh guideline, description and caption text (BudouX or `Intl.Segmenter` plus `<wbr>`) would fix every page at once.
- **Streaming “Scrolled up” doesn’t look scrolled.** In zh the reply ends above the pane’s bottom edge, so nothing is visibly cut off under “Jump to latest”. Fix: give `Window at="earlier"` enough text to overflow in both languages. Shot: `patterns-streaming-output/r8/hero-2-1440-light-zh.png`.
- **Streaming code pair: the raw paragraph still sets differently from the Markdown body.** Also, the backticks look tiny.
- **Review hero at 390: Changes and Diff headers truncate their titles** (“3 files chang…”) next to their actions. This is kit-level.

### P3

- **The log pair’s rows differ.** The Do uses a kit Tool row with an elapsed time; the Don’t uses a plain running line.
- **The tool-calls failure output wraps “expiry” to column 0 at 390.**
- **The permission-modes block-escalate caption says “turn every check off”.** Allow all still applies deny rules. Better: “To run one call, the person has to switch the whole session to Allow all.”
- **The Decisions list uses shield icons, while In chat uses circle icons.**
- **The cost near-dialog Don’t slices the reply behind the dialog.** The by-tool colours “Replies and thinking” and the sub-agent are close in light mode.
- **The killed-mid-edit Don’t fails on a file already listed as edited.**
- **Background tasks:**
  - Its hero has no state captions.
  - The notification asks about `npm publish` from a token-refresh task.
  - The system notification uses a drawn “PH” tile rather than the logo mark.
  - The notes disagree on when a toast shows.
- **The Retry hero doesn’t name the failed step.**
- **Agent replies outside the provenance page carry no byline.** This is kept on purpose so the provenance point isn’t repeated, but `_about.md` doesn’t say so yet.
- **Elapsed time has three formats:** “4m 12s” on tool rows, “12 min” on tasks, “14.0s” on the log. Either settle on one or write the split into the glossary.
- **Notes:**
  - “`RUN_FINISHED` with an interrupt” follows AG-UI’s interrupt draft, as `tool-approval` does. Say so once in `_about.md`.
  - `RunAgentInput.state` sits in the events column of permission-modes.
  - The provenance States row says the status is “under the byline”, but the picture shows it under the reply.
- **Review notes and demo:**
  - “Decide again” and “Review again” are not in the copy table.
  - The page’s pairs run in the reverse order of its guidelines.
- **The cost demo’s “End here” resets the spend instead of showing an Ended state.**
- **Outside these pages:**
  - zh.json maps “Writing” to 写作, but the streaming table uses 正在写入.
  - `tool-approval.zh.mdx` still pairs Tool as 工具调用 Tool.

## Agent pattern pages (branch `patterns/agent-b`)

Context window, Sub-agents, Tool results, Reasoning, Citations, Verification, Asking the user, Feedback. Four review rounds (two fresh reviewers each); each round still found P2s, each a different one, so the loop stopped at round 4 as the brief asks. The round-4 P2s (four descriptions repeating guidelines, hand-made reason chips) are fixed in the last commit without a fifth round. Findings: `.review/patterns-b/r1/` … `r4/` (`findings-visual.json`, `findings-norms.json`). Final shots: `.review/patterns-b/r5/<slug>/`.

### P2, kept

- **Caption length shifts the frames** (R4-visual-001). In a pair where one caption wraps to two lines and the other doesn't, the frames end about 20px apart, because each figure is a flex column whose frame is `flex-1`. Fix in `pattern-template.tsx` (`DoDont`: figures as `grid-rows-subgrid row-span-2`); it touches every pattern page, so it waits for the template owner. Shots: `.review/patterns-b/r5/subagents/light-en-1440.png` (pair 1), `.review/patterns-b/r5/asking-the-user/light-en-1440.png` (pair 2).
- **Changes card: paths in the UI face, border plus `shadow-sm`** (R3-norms-001). This is the kit's Changes component, used as-is in the Tool results hero; §Typography wants paths in the code face and §Elevation a 10% ring for a card. Fix in `.pk-changes` / `ChangesPath`, or write the exception into DESIGN.md. Shot: `.review/patterns-b/r5/tool-results/light-zh-1440.png`.
- **Glossary 思考中… against a live clock** (R3-norms-004, R2-visual-006). The kit renders 「思考中」 followed by the clock (「思考中 3 秒」), and the pages quote it that way; the approved glossary entry says 思考中…. The user rules on whether the ellipsis drops when a clock follows.

### P3, kept

- **Citation chip before punctuation.** The marker is a 16px chip, so “minutes¹,” reads with a gap before the comma; the markers and their punctuation no longer wrap apart. Shot: `.review/patterns-b/r5/citations/light-en-1440.png`.
- **“Ran `npm test`: 24 passed”.** The code chip's padding reads as a space before the colon. Shot: `.review/patterns-b/r5/verification/light-en-1440.png`.
- **Verification legend repeats the group headings** (Verified / Assumed / Skipped). Kept: the pins name the parts.
- **Sub-agents copy: “Awaiting approval” (read-out, kit string) vs “Waiting for approval” (chip).**
- **zh 测试执行者** in the shared demo string “Test runner” (zh.json, used by other demos); the pattern pictures say 测试运行者.
- **Feedback Related has no pattern link;** zh Related pairs 「上下文 Context」 and 「思考 Reasoning」 where the pages say 用量指示 and 思考过程.
- **Agent notes:** straight apostrophes in prose (the reference notes do the same); some References labels point at a site root; the asking-the-user notes could name the AG-UI `resume` entries (`status: "resolved"` / `"cancelled"`) and the sub-agents notes `Interrupt.subagentRunId`.
- **Glossary entries for the agent pages' recurring words:** 评价, 重试, 分支, 版本, 审查, 标注, 来源, 已验证 / 假设 / 已跳过, 主 Agent, 用量指示.

## Design section

These are left after the Design review loop (rounds 1–7, branch `design/guidelines`). The loop was capped at round 7 and its fixes are in. None of these items is P0 or P1. Shots are under `.review/guidelines/rv8/` unless a line says otherwise; `rvN/compare/` holds the side-by-side sheets against M3, Carbon and Primer.

### P3

- **Footer is off centre on Tokens.** On the wide Tokens page the site footer centres on the viewport, not on the content column, so it sits left of the content (D7-14). Shot: `design_tokens/light-en-1440.png`.
- **No Primer principles capture.** The Primer principles page renders blank in headless capture, so Principles was compared only with M3, Carbon and the Primer text.
- **Iconography has no size comparison.** The page never shows the same icons at 16px and 14px side by side, so the size step and the 1.75 stroke are hard to see (D7-15). Shot: `design_iconography/light-en-1440.png`.

### Settled in review (don't reopen)

- **Motion curves.** Each curve is drawn over its own spring's settle time, as m3e.kyralabs.dev does, not on a shared time axis (D2-8).
- **Motion pattern demos.** "Where it moves" keeps one demo per pattern. Merging them into one list demo was rejected (D3-10).
- **Dark elevation.** In dark mode the elevation levels look alike, because DESIGN.md §Elevation says dark elevation is mostly the ring (D1-20).
- **Radius labels on Shape.** They are plain mono text in the right margin, with a leader line to each corner. Reviewers swung between chips in the demo, no leaders and leaders before this was settled (D3-8, D4-18, D5-5).
- **Focus rows.** The order is Hover, Rest, Selected, Disabled. Hover and Selected share a fill by norm; the pointer glyph and the medium weight tell them apart (D4-5, D5-7).
- **外环 for the card ring in zh.** 描边 and 细边 were both rejected, because they read as a border and the norm says cards have none (D4-19, D6-22).

### Proposed DESIGN.md edits (not made)

- **§Voice is missing two Chinese rules.** It should carry 你, never 您, and no 。 at the end of a label, button or short status. Today these rules live only in the glossary typography section, so `writing.md` (which is §Voice verbatim) doesn't have them.
- **`--duration-toast` and `--duration-drawer-enter`.** These two are still defined in `tokens.css` and listed in DESIGN.md §Motion, but after the motion rework no overlay uses them. The Tokens page and `tokens.md` skip them. Remove them, or say what they are still for.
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
# Polish backlog

These are review findings we chose not to fix during the copy cleanup (P3.4). Some are visual and go beyond copy. Others the reviewers kept reversing between rounds, or they need a design decision first. Each item names the finding it came from, in `.review/content-cleanup/review-r*.json`.

## Charts

- **Tooltip charts show the raw date key.** tooltip-default, tooltip-line-indicator, tooltip-no-indicator and tooltip-icons label the tooltip "2026-07-16" (R4). The docs section shows these next to tooltip-label-formatter, which formats the label. Formatting all of them would remove the contrast the section is there to show. To change this, give the data a display label rather than adding a formatter.
- **Two-series, pie and radial charts have no legend** (R2-021, R3). Upstream has no legend on these either. If we add one, add it to every variant in a family at once.
- **Radial ring labels are hard to read.** White text on the lightest rings ("Other", "Sonnet") has low contrast (R2-021, R4). The fix is a label colour that depends on the fill, or labels outside the ring.
- **Figures disagree between cards.** The pie total is 925 and the bar total is 1,224 over the same six months. The radial gauge fill does not match Opus's share. bar-negative's month-over-month directions do not match the monthly data (R3). Every chart file has its own upstream dataset; to fix this, share one dataset across all of them.
- **chart-demo zh axis ticks** fall on uneven days (R3, R4 P3).

## Layout

- **/blocks dashboard preview** stops part-way through the table's first row (R4). The frame height in the block's `meta.height` needs to be measured again.
- **Home fade** cuts cards mid-content at 1440 and 390 (R4). The fade should end on a card edge.
- **file-browser** clips code lines at the right edge (R3).
- **dashboard at 390** clips the Status column (R3).
- **tabs-demo**: the tab strip shifts about 12 px between tabs, because two cards have a description and two don't (R5). Top-align the demo; adding descriptions would only pad the cards.
- **questionnaire-card**: the "Question 1 of 2" counter sits off the title's baseline (R5).
- **charts at 390**: the 3-month daily area chart turns into noise. Aggregate it by week, or default to 30 days on narrow screens (R5).
- **dock-start-page**: the session pane shows one line about a waiting approval above empty space. It should show the approval card itself (R3, R6).
- **settings-page at 390**: the section nav is cut off mid-word with no edge fade, so "Danger zone" looks missing (R7). It needs the TabsList edge fade, or the nav should wrap.
- **Screenshot race**: a /blocks preview frame sometimes captures blank in one of the four variants (R5, R7). shots.mjs should wait for each preview frame's load event.
- **card-image** still uses a grey gradient where the image should be (R5).

## Copy the reviewers kept reversing

- **cleanup-review lead "Nothing is removed until you confirm."** R2 said rewrite it, R3 said delete it. It was deleted in 141a68847.
- **session-list empty body.** R2 asked for "Pick one on the left.", then R3 said delete it. It is kept as "Pick one on the left." / 「从左侧选一个。」.
- **filter-sidebar quick views "Sees images" / "Thinks first"** repeat the "Can use" checkboxes (R2, R3). Removing them changes the block's filter model, so that is the block owner's call.
- **dashboard "Input and output, all models" note** on the Tokens card (R2 said delete, R3 said rewrite it as a cached-input figure). It is kept, because it is the only place the card names its scope.

## Known leftovers

- **Fruit placeholders** remain in select-demo, select-groups, select-disabled, select-invalid and native-select-*. Only select-align-item was rewritten.
- **checkbox-table roles** (Owner / Member / Viewer) stay English in zh. demo-i18n skips the `role` field because it treats it as data.
- **input-form's address placeholder "123 Main St"** is the same in zh.
- **Number units in zh**: the dashboard's table and the sparkline values are data strings ("412k", "18.2k") shared by en and zh. Giving zh 「41.2 万」 means formatting the numbers per locale. The "By model" card's "Millions of tokens" also needs value labels on the bars (R3, R5).
- **Native file input text** ("Choose File / No file chosen") comes from the browser.
- **Approval-mode labels** (「每次都询问 / 允许编辑文件 / 允许项目内的一切操作」) are pending the glossary's approval-mode-names ruling.
- **The questionnaire's zh "下一页"** comes from the kit's shared `next` string, which pagination also uses. Saying 「下一题」 needs its own key.
- **Trace page length (v3r1-cc-028).** The page still renders all nine More Patterns demos inline. shadcn's page lists the patterns in a two-column table (Pattern / Shows) and keeps one demo per pattern. Dropping queue-descriptions, terminal-error, test-results-suites and stack-trace-frames is a page-structure change for a later pass. Only the repeated TraceCollapsible sentence was cut.
- **Sidebar resize demo copy.** sidebar-resize-handle's header line "Drag the sidebar's edge" narrates the demo. (sidebar-demo now tells demo-data's story: v3 r3.)
- **Block previews on a phone.** At 390, sidebar-* previews show the phone layout, with the sidebar in its sheet behind the trigger. That is the real phone behaviour, but the stage shows no sidebar until it is opened.
- **Questionnaire Controlled demo.** "Now answering: …" sits on the progress row, absolutely positioned. A long question label would run into the counter.

## Left by the v3 round 1 site fixer

- **/docs/installation packages table at 390** (V3R1-site-rest-027, P3) still stacks into label/value cards. Stacking is the site-wide rule for three-column docs tables on a phone (mdx-components `Table`); keeping this one as a sideways-scrolling table means a per-table opt-out (or a rule that short-celled tables stay tables), checked against every docs table at 390.
- **compaction.mdx em dash** in a table cell (V3R1-ca-006) is component content, left to the components fixer.
- **Provider marks**: `src/blocks/demo-data.ts` stores each model's provider as a name ("Anthropic", "OpenAI", "Google") so the Simple Icons task can map it to a mark (DESIGN.md §Iconography). No marks were added.

## Patterns and Design, v3 review round 1

Logged by the fixer of `.review/v3/r1/patterns-design` (screenshots in `.review/v3/r1-fix/patterns-design/`).

- **SubagentChip still marks a waiting agent with a bare warning dot.** SubagentTree now uses Status's hourglass (V3R1-pd-007); the chip is a separate component and was not in the finding.
- **Two pairs still differ by one line**, not on the reviewer's list: sub-agents pair 2 (a named or an anonymous approval title) and Who did what pair 3 (a commit with or without its trailer).
- **The citation card in the Citations pictures is drawn still** with the popup surface (path + CodeBlock), because the kit's CitationContent is a positioned popup. A static mode for popups would let pictures use the real card.
- **The Background tasks browser tab stays drawn by hand.** The finding suggested TabBar, but the kit's TabBar is the phone's bottom bar, not a browser tab strip. Its favicon and the notification tile are now the logo.
- **Context window, Do pair 1**: at the do/don't frame's width the composer truncates "Claude Opus 5.5" beside "Compacts at 95%".


## V3 R1 components a (accordion to dropdown-menu)

- **View Code peek covers line 2** of the code under every preview (ca-021). The peek is shared ComponentPreview chrome, owned by the code-block fixer.
- **API-table layout and the copy button** (ca-006, ca-007) belong to the `mdx-components.tsx` fixer. Only compaction's `—` defaults were changed here.
- **Command page at 390**: a command name wraps after its hyphen (ca-027). It needs a no-break rule in the shared inline-code style.
- **command-dialog demo** shows only a button until pressed, like the menu demos. An open-by-default dialog would cover the page.
- **zh page bodies** for these pages are still English (ca-020); only titles, descriptions and demo copy are translated.

## Patterns and Design, v3 review round 2

Logged by the fixer of `.review/v3/r2/patterns-design` (screenshots in `.review/v3/r2-fix/patterns-design/`).

- **Iconography shows only Lucide** (V3R2-pd-015, P3). Kubai Icons and Simple Icons have no example on the page until the icon swap lands; then add a sidebar fragment and a provider row (two marks and an initial tile), with the lead “Lucide for the UI, 16px in controls and 14px in dense rows.”
- **Motion chart and race labels** (V3R2-pd-016, P3): the chart's “fast 223ms” never says the time is when it settles (“fast settles 223ms” / “fast 223ms 停稳”), the axis unit sits under “start”, and each race badge repeats the speed its row already names (a plain dot would let the eye follow position).
- **Questionnaire's actions are a grid with two auto columns**, so they can't wrap. The Asking the user hero overrides it to a wrapping flex row below sm; a kit fix would make every questionnaire wrap at narrow widths.
- **PromptInputTools scrolls sideways** when its chips don't fit. Onboarding's pair 3 wraps its three chips instead, so the picture keeps them in view.
- **Subagent component pages** (`subagent-tree.mdx`, `subagent-chip.mdx`) changed one line each for the visible status word. If their Chinese pages were written meanwhile, they need a re-stamp.
- **Cost-per-agent pair** (sub-agents 3) is still the Do with one column removed; it was not on the rework list.

## V3 R2 components a (accordion to dropdown-menu)

- **Code block highlight under the scroll fade** (V3R2-ca-015): the highlighted-line band fades with the content under the right-edge mask. Keeping it solid means masking only the text layer, a change to the shared `scroll-fade-x` utility.
- **App shell hero shows no sidebar at 1440** (V3R2-ca-016): taste, accepted by the reviewer.
- **Chat header avatar shows initials** (V3R2-ca-020): an agent mark or model icon waits on the Simple Icons swap now under way.
- **Context ring text wraps before a comma after inline code** (V3R2-ca-021), and drawer had the same: a no-break between a code chip and the punctuation that follows belongs in the shared inline-code style (`mdx-components.tsx`). Drawer's line was rephrased; context's was left.
- **Color picker popover sits off-centre in the open hero** (V3R2-ca-022): the popover aligns to its trigger's start; centring it needs a hero-only stage layout.
- **Upstream leads that restate their heading** (V3R2-ca-030): the Basic, Icons, Avatar and Complex leads were cut; leads that name a prop ("Use the `multiple` prop…", "You can also…") remain on accordion, alert dialog, avatar, carousel, chart, combobox, data table and drawer.
- **Data table at 390**: the session title truncates and the cost and actions columns sit off-screen behind a sideways scroll. Hiding Machine below `sm` or stacking rows is a demo-layout decision.
- **Unused code-block examples**: `code-block-height`, `code-block-show-more` and `code-block-typeset` are no longer previewed on the page after the Long Code and In a Conversation merge (V3R2-ca-012).
- **Demo dates stay English on zh pages**: the date demos format with date-fns in English; a zh date format needs a locale hook the demos don't have.

## V3 R2 components c (plan to video)

- **Stat demo descriptions wrap at 1440** ("12 more than / last week", cc-011). The tiles hit `--stat-min` in a three-up group; the `%` gap is fixed, the wrap is left as the narrow-tile behaviour the kit documents.
- **The English quote and apostrophe pass** is left to the mechanical pass after this round.
- **The old shadcn sidebar diagrams** (`public/images/sidebar-*.png`) stay on disk: Image's own page still uses `sidebar-menu.png` as its sample picture. The Sidebar page now draws both diagrams live, in neutrals.

## V3 R2 site rest (shell, docs, blocks, charts)

- **The charts tell a different story from the blocks** (V3R2-site-rest-014): about 305 sessions a month and 275 Opus sessions in six months on /charts, against the dashboard's 1,284 sessions in 30 days. Scale the chart datasets from `src/blocks/demo-data.ts` (`monthSessions`, `tokensByModel`) when they are rebuilt.
- **26 demo strings still use straight quotes** (check-copy 43's baseline, all in `src/examples`). They were left to the component fixers working there; each fix drops an entry with `--update-baseline`.
- **The dashboard's trends** for cost and sessions (+8.1%, −4.2%) are written, not derived; only the tokens trend is computed for 7 days (the series does not reach back past the month). The model filter still does not filter.
- **i18n zh at 390**: the long `<KitProvider strings={…}>` chip at the end of a sentence wraps, leaving its 。 alone on the next line.

## V3 R2 components b (editable-text to permission-rule)

- **Item image thumbnails are office photos** that don't match the file names beside them (R2-b-016). It needs file-preview images in `public/`; none exist yet.
- **Find Bar hero clips the 「策略」 heading** at the top of its scrolled card (R2-b-016). The scroll offset comes from the demo's match-into-view logic; not changed here.
- **Mermaid's error title is the library's English** ("Parse error on line 3") on zh (R2-b-017). The kit has `t.diagramError`; showing it as the title, with the library line on hover, is a kit change that needs a rendering test of the error state.
- **PermissionRulePattern at 390 truncates** "Bash(git push --force…" (R2-b-018). It already carries `title` with the full pattern, which touch can't reach; wrapping at spaces would reopen R1-b-035. A tap-to-expand or a tooltip would settle it.
- **The frame chip of FileUploadOverlay stacks its icon above its label** although its CSS asks for a row: the card's base `flex-col` in the TSX wins.
- **Unused upstream demos remain in `src/examples`** (`input-group-tooltip`, `input-group-label`, `input-group-with-*`, `input-group-basic`, …): no page shows them, but their shadcn copy is still in zh.json.

## V3 R3 patterns and design

- **Subagents at 390: a finished row's cost leaves the column.** A done row's status is sr-only, and the status column's `min-w-22` applies from `sm` up, so Researcher's $0.31 sits flush right while the others sit before their status. The hero and the cost pair show it. A fixed status width at every size, in the kit's SubagentTree, would settle it.
- **Forms pair 2 and Disabled pair 1 teach nearly the same lesson** (a grey control that doesn't say why), on two pages. Now that the Disabled Don't shows the person asking, the Forms one could show the submit doing nothing on press instead.

## V3 R3 site rest (home, docs, blocks, charts)

- **The dashboard's trends are now derived** (supersedes the R2 note above): the 7 days compare with the week before from the series, the 30 days with a given previous month (`previousMonth` in demo-data.ts). Because a period's cost is the month's cost by its share of tokens, the 7-day Cost trend always equals the Tokens trend (+14.3%). A per-model cost would split them. The model filter still does not filter.
- **The month now has 1,283 sessions, not 1,284**: they are the sum of the daily series (`dailyTokensK[].sessions`), scaled to about 1,284 and rounded per day. The charts note above should read the series, not `monthSessions`, which no longer exists.
- **Other demos label the mode picker "Approval mode"** (`dropdown-menu-radio-icons`, `typography-small`). Their mode names are already the glossary's; the label could become Permission mode too. That's left to the component fixers.
- **The bento's budget bar is labelled "Last 7 days"** for assistive tech, the same as the visible stat label. "Weekly budget" would describe the bar better.
- **zh approval reason breaks `fix/session-list` at the hyphen** in the home card's narrow column.

## V3 R3 components a (accordion to dropdown-menu)

- **zh punctuation after inline code or a link can open a line** at 390 (code-editor, code-block, data-table, drawer; en `;` and `,` on command and combobox). The punctuation is its own text node after the inline element. A word joiner inserted by the MDX pipeline before closing punctuation would settle it site-wide; the pipeline belongs to the shell fixer.
- **A long code-block filename runs under the copy icon** at 390 (data-table `app/sessions/data-table-features.ts`, date-picker `components/example-date-picker.tsx`). The title needs end padding or an ellipsis; that is the copy-button owner's file.
- **Drawer's Styling variables table scrolls sideways at 390** because the `--drawer-*` names set the first column's width. The shared table layout could stack two-column tables on a phone as it does the attribute list.
- **Dock's tab strip clips its last tab at 390** with no fade, so the half globe icon reads as a stray "(". A fade at the scrolling edge is a kit change to the dock tab list.
- **Date demos stay English on zh pages** (still): `format(date, "MMM d, yyyy")` and "In 2 days" on date-picker. Needs a locale hook the demos don't have.
- **Two stages leave empty space at rest**: the dock "Right, in the app shell" terminal (about 1000px at 390) and the closed collapsible.

## V3 R3 components b (editable-text to permission-rule)

- **Mermaid diagrams on one page set text at different sizes** (V3R3-b-007): each SVG scales to fit the stage, so the wide flowchart reads smaller than the states diagram. One size for all would mean `useMaxWidth: false` plus horizontal scroll for wide diagrams, a kit change of its own. The overlapping labels and the heavier arrowheads are fixed.
- **Three demos outside this slice still end a placeholder in "..."** ("Ask the agent to change your code..." in `prompt-input-demo`, `prompt-input-input-group` and `suggestion-demo`).
- **Item image thumbnails are still office photos** (R2-b-016). `public/images/login-error.svg`, drawn for the Message attachment demo, could stand in for `login-error.png` there.

## V3 R4 components a (accordion to dropdown-menu)

- **The Changes row's hint still reserves its width while invisible** (V3R4-ca4-006). On a fine pointer `ChangesItemHint` is `opacity-0` until hover, so a narrow window (the 390 capture runs with a mouse) loses about 60px of the path. On a touch screen the hint is visible by design, so hiding it there, as proposed, removes the only cue that a row opens something. Collapsing it to zero width until hover would move the stat on every hover. A container query on the list could drop it below 24rem, but `container-type` would collapse a Changes that sizes to its content. The file name already has `title={path}`.
- **Still open from R3**: zh punctuation opening a line after an inline code chip (code-block 「，Shiki」, code-editor 「，而不是」 and 「。普通文字」, data-table, drawer) comes from `.kit-prose code` being `inline-block` in `app.css`, the shell fixer's file. The Drawer variables table and the dock tab strip are as logged in R3.
- **Date demos now follow the page language** (closes the R3 entry): they format with `toLocaleDateString` and `useKitLocale()`. The natural-language demo still parses English phrases only, by design.

## V3 R5 components c (plan to video)

- **Tool parameters still wrap at a hyphen** (V3R5-cc-007): `CodeBlockContent wrap` breaks `--short` or `penguin-harness` where the line runs out, which is ordinary line breaking, not `wrap-anywhere`; `wrap-normal` would not change it. The hero no longer carries the `cwd` that wrapped at 390. Keeping tool input on one scrolling line would be a kit decision for every Tool.
- **check-zh-pages compares descriptions for component pages only.** Six docs pages disagree on `description` and twelve design pages on `descriptionZh` between their `.mdx` and `.zh.mdx`; those owners can widen the check once their files agree.
- **Scroll Area keeps shadcn's demos**: the horizontal one shows three Unsplash photos with their photographers' credits, and the vertical one lists `v1.2.0-beta.N` tags. Releases (`v0.3.N`) and session screenshots would fit the product; the photos need replacing as assets.
- **Slider's vertical demo is labelled Bass and Treble** for assistive tech only. Nothing on screen shows it.
- Closes the R3 b entry: the "..." placeholders in `prompt-input-demo`, `prompt-input-input-group`, `suggestion-demo`, `prompt-input-select` and `spinner-input-group` now end in "…".

## V3 R5 components a (accordion to dropdown-menu)

- **Terminal-style blocks wrap inside names at 390**: code-block's lint output breaks `message-/list.tsx` and the dock terminal breaks `--repeat-each` from its `20`. Both wrap on purpose (the `wrap` toggle is on), and a wrapping terminal breaks where the browser can. The non-wrapping variants scroll instead.
- **Chinese dates read spaced on screen but are unspaced in the DOM** (「2026年12月12日」): the browser's `text-autospace` adds the gap. The rt scan and AutoCorrect see the literal string; no change needed unless we drop autospace.

## V3 R5 components b (editable-text to permission-rule)

- **Message scroller replies can split a number from its unit at 390** ("200 / ms" in the upload-suite reply). The text is a shared zh.json key across five demos; a no-break space there would ride along into every copy. Not raised by the reviewer.
- **The model-selector dropdown trigger joins "Effort" and its value with `{" "}`**, which reads 「思考等级 中」 in innerText. On screen the space is inside an inline-flex with a gap, so nothing shows; left alone.

## v3 round 6 leftovers (lead)

- **V3R6-pd-002, zh short bullets at 390 break inside words** (失/去多少, 提/供清除, 之/间切换) on design/iconography, design/shape, destructive-actions, choosing-a-surface, empty-states, response-feedback, review-and-undo, tool-approval, tool-results. Ordinary Chinese line breaking allows these; the reflow came with round 5's pretty wrapping and lone-last-character fix. A real fix needs phrase-aware breaking (`word-break: auto-phrase`, Chromium only, needs `lang="zh"` on the element) applied to short zh list items; try it when Safari ships it.

## V3 R6 components a (accordion to dropdown-menu)

- **`subagent-details.tsx` shows the model id `anthropic/claude-sonnet-5-5.5`** (a doubled version). Outside this slice; code-block-wrap, which had the same typo, now reads `anthropic/claude-sonnet-5.5`.
- **Confirmation and compaction demos run `npm`** (`npm test`, `npm run lint`, `Bash(npm test *)`), where PenguinHarness itself uses pnpm. The commands read as a user's project, not ours, so they were left; switch them if the reviewer wants the agent's own repo everywhere.
- **The right Dock's overlay breakpoint is the window (38rem), not its AppShellBody.** A container query would need `container-type` on the body, which adds layout containment and would trap fixed-position descendants; the shell is always the window in practice.

## V3 R7 components b (editable-text to permission-rule)

- **The backup story in Message Scroller's Anchoring and Opening Position demos is its own**: build-box-02's disk is at 100% and the 02:00 backup failed, while demo-data has two sessions running there and its nightly dependency audit finishing at 02:00. Nothing contradicts a count, but a full disk under two running sessions is a stretch; moving the story to a fourth, offline machine would need one in demo-data.
- **Native Select's API section keeps upstream's one-line descriptions** ("The main select component that wraps the native HTML select element."). The snippets under them now use models and effort levels; the sentences still restate the part names.
- **Avatars on other slices still mix pictures**: `avatars/02.png` is Mia (person.avatar) in demo-data and most demos, but avatar-agent uses it for the Builder agent and avatar-badge-icon gives `03.png` to Priya Nair. Outside this slice.
## V3 R7 components a (accordion to dropdown-menu)

- **Confirmation Queue's next button reads "3 waiting for approval"** for three requests from one session, while demo-data has one waiting session. The label is the kit's `ConfirmationQueueNext` string; rewording it to "3 requests" is a kit i18n change for another round.
- **zh Confirmation title puts 「。允许吗？」 after an inline code span**, so at 390 the full stop can start a line after `fix/session-list`. Shared pattern with other code-then-punctuation titles.
- **The split Diff scrolls sideways at 390** (two `minmax(14rem,1fr)` columns); the right column is off screen until you scroll. Intended by the kit, but a reader may not see the added lines.
- **Outside this slice:** `sidebar-demo.tsx` still says "Log out" and `input-group-button.tsx` still shows `10.0.4.18:7391`; both should follow Sign out and `machines.buildBox.address`.
- **Compaction's pinned path breaks inside the file name at 390** (`fi/eld.tsx`) in the code-face chip.
- **V3R8-ca-004, "Email" is 邮箱 in zh.json.** Right for the form fields that use it (input demos, login, settings), slightly off where Email is a notification channel (segmented, dropdown submenu), which would read 邮件. zh.json keys by the English string, so splitting needs a distinct English label for the channel (for example "Email notifications").
- **patterns-design r8 audit: the revoked-key error is still OpenRouter's.** Long content and Notifications show `sk-or-v1-8f2c` and “Create a new one in the OpenRouter console”, and forms.md quotes the same; demo-data's providers are Anthropic, OpenAI and Google and it has no API-key fact. Add one (provider and masked key) and read it in both pictures and the agent `.md`.

## V3 R8 components c (plan to video)

- **Table Footer scrolls sideways at 390**: only Session and a sliver of Model show at rest, so the footer total is off screen. Table Demo drops its Model column at that width; the footer demo could do the same, but hiding a column is a layout choice for the Table page's owner.
- **Tool Demo's `git status` result wraps inside file names at 390** (`field` / `.tsx`, status letters on their own line) because the output block wraps anywhere. Same cause as Compaction's pinned path above.
- **Tool Action hides "Running" below `sm`** (`max-sm:sr-only`), so at 390 the row reads `pnpm e2e 4m 12s` with no verb. Intended to save room; a status icon in its place would keep the meaning.
- **Outside this slice, found by the site-wide sweep for V3R8-cc-001:** code-block-languages' notes.txt line doesn't wrap at 1440 (last word cut), item-icon ellipsizes `git push origin fix/session-…` at 390 in en, and item-avatar's stack shows one avatar at 390 under "3 teammates not invited".
- **V3R9-b-006, the Permission Rule Remove toast shows the pattern in the sans face.** Toast titles are plain strings by the kit's API; a code-face pattern needs a node title, which the kit's toast doesn't take yet.

## P4 parity c (waiting)

- **p4-parity-c-006, the Traces timeline has no range slider.** Zoom is the 1.5× button group, and you pan by scrolling, Shift+wheel or the arrow keys. To reach one exact window you now zoom several times and then scroll. The reviewer accepted this simplification. Bringing range zoom back means drag-to-select on the axis lane (zoom plus scroll from one gesture), which is new interaction work for the chart, not a contained fix.
- **p4-parity-c-009, hovering a /usage legend item or bar no longer fades the other series.** No figure is lost: the tooltip and arrow-key inspection still give every value. The kit's `ChartLegendContent` does not pass the Legend's hover or focus handlers to its items, so a highlight needs a kit change (an active key on the legend items) before the usage charts can dim the other Bars and Lines.

## P4 review round 1 (a)

- **p4-r1-motion-009, literal `duration-150` left in library files.** path-capsule.tsx (organization), conversation-outline.tsx and dock-drag.tsx (session), plugin-cover.tsx (plugin), plugin-config-enum-cell.tsx and archived-sessions-section.tsx (setting), workbench-frame.tsx (workbench): `transition-colors` alone already runs on `--duration-state`. The shell's one case and the dead `icon-swap` / `banner-shimmer` keyframes are gone; the `md-body` row hover (120ms) and stream veil (360ms) go with the AssistantText kit gap (p4.md KG-2).

## P4 review round 1 (e): the Forms pattern

- **The composer's goal budget box still holds its save button while the value is not a budget.** It is an inline popover field beside the composer, not a form dialog, and it already names the rule live under the box (`chat.goalBudgetInvalid`). Converting it to check on press is contained (library/session chat-input.tsx, `goalBudgetDraftInvalid`) but changes a composer interaction, so it waits for the session slice's owner.
- **Plugin config cards mark no optional field.** Most plugin settings have defaults, so nearly every field would say "(optional)"; the Forms pattern says that many optional fields is a reason to look at the form, not to mark them all. Left for the settings owner with the plugin schemas in hand.
- **Pickers beside 36px fields are 30px tall** in Create agent (the Skills directory picker) and the schedule form (Model, Workspace): `ModelCatalogSelect` / `WorkspaceSelect` `variant="form"` and the directory picker size themselves as `sm`. One control height per form (DESIGN.md Density) wants them at the field size.

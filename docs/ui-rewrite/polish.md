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

# Apps that Agents build get a design of their own

- **Date:** 2026-12-28
- **Type:** feature
- **Scope:** `plugins/agent-development`, `library/ui-rules`, `packages/kit-site`

[中文版](2026-12-28-apps-with-a-face.zh.md)

An Agent that builds an app now designs it first. It writes down who opens the app, what the page works out for them and what the app is like, and draws the first view with characters before it writes code. The controls still come from penguin-kit; the order of the page, its colors, its large type and its drawings are the Agent's own.

## Details

- The penguin-plugin Skill has a new page, `reference/design.md`: the note to write, where a page's face can sit, what has to be seen before anybody scrolls, and five questions to answer from the pictures. The Skill's steps and page rules were rewritten around it.
- Once the app works, the Agent goes over it a second time as the person who asked: it fills the app with a month of records, names the three weakest things in the pictures and repairs them before it hands the app over.
- `look.mjs` measures the first view at 1280 × 800 and on a phone. It names a colored area that stands over the work, a first row that repeats the area above it, work that starts low, a chart cut off by the edge, a column that ends early beside one that runs on, the same picture, mark or words on every row, rows so high that few fit, a send button far from its fields, and words that touch the edge of their colored ground.
- New composition `lead`: one large answer beside a drawing that the figures move. `list-and-detail`, `filter-list`, `figures-chart`, `steps` and `ask-agent` were drawn anew, with counted choices, larger names and actions in the row.
- The starts `list` and `detail` open on what waits. `dashboard` says its answer large.
- The hints after a load no longer name an area or a block of a page as made by hand. Controls made by hand are still named.

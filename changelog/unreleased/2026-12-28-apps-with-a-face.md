# Apps that Agents build get a design of their own

- **Date:** 2026-12-28
- **Type:** feature
- **Scope:** `plugins/agent-development`, `library/ui-rules`, `packages/kit-site`

[中文版](2026-12-28-apps-with-a-face.zh.md)

An Agent that builds an app now designs it first. It looks at four finished apps, goes through one real use of the new one step by step, and writes down who opens it, what the page works out for them and what the app is like, and draws the first view with characters before it writes code. The controls still come from penguin-kit; the order of the page, its colors, its large type and its drawings are the Agent's own.

## Details

- The penguin-plugin Skill has a new page, `reference/design.md`: the note to write, where a page's face can sit, what has to be seen before anybody scrolls, and five questions to answer from the pictures. The Skill's steps and page rules were rewritten around it.
- The Skill holds four finished apps, `examples/`, with their code and a picture of each on a desktop and on a phone. The Agent opens the pictures before it designs. They are stored as text, and `examples.mjs` writes them out.
- The note begins with one use of the app, moment by moment. Where the person would reach for a clock, a calculator or their memory, the page does it. It also says what a week and a month do to a record: it comes due, is over, is forgotten.
- `look.mjs --sync` installs, checks and looks at an app in one command. It also takes a picture of what a press opens, on a desktop and on a phone. The new `call.mjs` asks an app's handler, several requests at a time.
- Once the app works, the Agent goes over it a second time as the person who asked: it fills the app with a month of records, names the three weakest things in the pictures and repairs them before it hands the app over.
- `look.mjs` measures the first view at 1280 × 800 and on a phone. It names a colored area that stands over the work, a first row that repeats the area above it, work that starts low, a chart cut off by the edge, a column that ends early beside one that runs on, the same picture, mark or words on every row, rows so high that few fit, a send button far from its fields, words that touch the edge of their colored ground, words too large for the tile they stand in, names that don't begin on one line from row to row, a title that only repeats the text under it, buttons that stand under a long text instead of over it, and content that sticks to the side of its card or to the title row.
- `design.md` gives each app one place that is seen first and in which people work: the record that matters now, the place where something is put in, one answer, the pictures, or the tool. Its form and color come from the thing itself, so that two apps don't share one banner. The four examples have four forms.
- `look.mjs` no longer names a drawing that runs past the edge, the app's own title row, or a place to drop files as faults. `check.mjs` asks for the App Center's state after the load.
- `reference/data.md` says that several requests to a handler run at the same time, and that a page says "saved" only after the handler's answer. Files dropped together are all kept.
- New composition `lead`: one large answer beside a drawing that the figures move. `list-and-detail`, `filter-list`, `figures-chart`, `steps` and `ask-agent` were drawn anew, with counted choices, larger names and actions in the row.
- The starts `list` and `detail` open on what waits. `dashboard` says its answer large.
- The hints after a load no longer name an area or a block of a page as made by hand. Controls made by hand are still named.

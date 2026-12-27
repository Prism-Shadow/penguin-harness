# The Harness Map tells what PenguinHarness does

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`, `ui`
- **PR:** [#2371](https://github.com/Prism-Shadow/penguin-harness/pull/2371)

[中文版](2026-12-22-harness-map-canvas.zh.md)

[Harness Map](https://penguin.ooo/map/) is the technical map of PenguinHarness: one page for what it does, how it runs and what it is made of. It begins in plain words and goes into the code as you ask for it. **Copy for your Agent** at its head gives a prompt that has your Agent read the whole map.

## Details

- **What it does** is a block diagram: the seventeen features as boxes in four blocks, each with a name and a phrase, the side panel standing beside the others. The eighteenth, the multimodal tools, has a box for each of its eight: search the web, read a page, read an image, make an image, a video or speech, transcribe, write. Beneath them stands what all features share. Under it five numbers say how big the product is, and each leads to the view that breaks it down. A box opens a drawer: what the feature is for, what to know before relying on it, what you can do with it and how to begin.
- **How it runs** is one drawing with three routes to choose from: a sentence typed on the page, a message from a chat app, and a set time. The computer in it is yours or a remote machine; both work the same. The steps of the chosen route are numbered in the drawing and named beside it; a step tells more where it stands.
- **Modules and hot update** is two drawings. One shows how a plugin joins: choose a built-in plugin to see which slots of the server, the CLI, the interface and the Agent it fills, or a slot to see which plugins fill it. The other shows step by step how the server is exchanged for a new version while it runs, and how it stays on the old one when the new one does not start.
- **What it is made of** opens on charts: one bar for how the code divides among the groups, and a row to a feature with its lines of code, commands, characters of Skills in the context and entries of the data folder, each a number and a bar on a common line. Beside them stands whether it has documents for people, for Agents and for the Agents that develop it. A row opens to how a person and an Agent use the feature, and to the paths, commands, Skills, files and documents themselves.
- The other views show one tree at a time: the code, the CLI's commands, the data folder, the Skills. Lines join each feature with what is made for it, sizes stand beside the entries, and the number of entries is shown with the limit CI holds it to.
- **Repositories** is a drawing of how what each repository holds reaches the product. Choose one to read below it what it takes, how that gets to people and which Skill to develop with, and to copy a prompt to begin with.
- **Take part** says in three steps how to set up a development copy with your coding agent, and which Skill is for which task. **Good to know** has three tables, one at a time: the defaults to watch, the versions and releases, and the three kinds of documents.
- Every place, tree, route and step has its own address, and Back returns to the one before. Ctrl+K (Cmd+K on a Mac) finds a place by its name in either language.
- The site's navigation bar has the page under **More**.
- The GitHub link in the sites' navigation bar shows only the mark when the number of stars is not known, in place of a dash.

# The Harness Map tells what PenguinHarness does

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`, `ui`
- **PR:** [#2371](https://github.com/Prism-Shadow/penguin-harness/pull/2371)

[中文版](2026-12-22-harness-map-canvas.zh.md)

[Harness Map](https://penguin.ooo/map/) shows on one page what PenguinHarness does, how it runs and what it is made of. It begins in plain words and goes into the code as you ask for it.

## Details

- **What it does** has the seventeen features in four groups, each a name and a phrase, together on one screen. A click opens a drawer: what the feature is for, what to know before relying on it, what you can do with it and how to begin. Its last line leads a developer to the feature's row further down.
- **How it runs** is one drawing with three routes to choose from: a sentence typed on the page, a message from a chat app, and a set time. The computer in it is yours or a remote machine; both work the same. The steps of the chosen route are numbered in the drawing and told beside it; a step opens where it stands.
- **What it is made of** opens on a table with a row to a feature: its lines of code, commands, Skills in characters of context and files of the data folder, how a person and an Agent use it, and whether it has documents for people, for Agents and for the Agents that develop it. What is missing is said in words and counted in the head. A row opens to the paths, commands, Skills, files and documents themselves.
- The other views show one tree at a time: the code, the CLI's commands, the data folder, the Skills. Lines join each feature with what is made for it, sizes stand beside the entries, and the number of entries is shown with the limit CI holds it to. The repositories have a list with their development Skills and a prompt to copy.
- **Take part** says in three steps how to set up a development copy with your coding agent, and which Skill is for which task. **Good to know** holds the defaults to watch, the versions and releases, and the three kinds of documents, closed until you open them.
- Three steps for the first time, from the download to the first sentence, and three worked examples that go through the features step by step.
- Every place, tree, route and step has its own address, and Back returns to the one before. Ctrl+K (Cmd+K on a Mac) finds a place by its name in either language.
- The site's navigation bar has the page under **More**.
- The GitHub link in the sites' navigation bar shows only the mark when the number of stars is not known, in place of a dash.

# The Harness Map is seven diagrams

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#2371](https://github.com/Prism-Shadow/penguin-harness/pull/2371)

[中文版](2026-12-22-harness-map-canvas.zh.md)

[Harness Map](https://penguin.ooo/map/) is a page with seven tabs. Each answers one question with a kind of diagram many people already know.

## Details

- **Architecture** opens first: the scenarios, the ways in, the 16 capabilities, the libraries, the engine and the system as a stack of layers, with the extensions beside it.
- **Runtime** shows what runs on your computer and what runs outside. **One Task** follows a message from top to bottom as a sequence diagram.
- **Code** shows the packages, the libraries and the command tree, with how many there are and the limits CI holds them to. **Ecosystem** shows plugins and repositories as tiles in categories. **Release** is a run graph of the steps from a change to the user. **Conventions** holds tables of defaults, version numbers and kinds of documents.
- One click on a box marks it and what it is connected with, and opens its text, its numbers with a link to the line each was read from, its CLI commands and its code beside the diagram. A second click, Escape or the empty page lets go of it.
- Every place and every tab has its own address, and Back returns to the one before.
- Ctrl+K (Cmd+K on a Mac) finds a place by its name in either language. Worked examples number their steps in the Architecture diagram.
- What has not shipped yet is marked as planned. In **Release** it appears, dashed, once **Planned** is checked.

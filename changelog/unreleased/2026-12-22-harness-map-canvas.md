# The Harness Map is one page of trees

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#2371](https://github.com/Prism-Shadow/penguin-harness/pull/2371)

[中文版](2026-12-22-harness-map-canvas.zh.md)

[Harness Map](https://penguin.ooo/map/) shows PenguinHarness on one page, as plain trees like a file listing. The features stand in the middle, and a line joins each of them with everything made for it.

## Details

- **Four trees** stand round the features: the CLI's commands, the repository's packages and libraries, the data folder, and the plugins with their Skills. Entries every feature uses are grey, and entries that serve no feature have a dashed line under their name.
- Sizes stand beside the entries, as a number and a bar: lines of code, or subcommands. The number of entries is shown with the limit CI holds it to.
- Pointing at a feature marks what is made for it, and pointing at an entry marks the features it is for. A click keeps the choice and opens its details. A second click, Escape or the empty page lets go of it.
- **How it runs** is one drawing of a message's way, on your computer and on a remote machine, with chat apps and schedules.
- **Repositories** lists every public repository by purpose. For the core ones it says what goes in, which Skill to develop with and how a change reaches users, and it has a prompt to copy.
- **Which Skill for what** has three lists by reader and tells similar Skills apart. **Good to know** holds the defaults to watch, the versions and releases, and the three kinds of documents, closed until you open them.
- **Copy setup prompt** gives your coding agent all it needs to set up a development copy.
- Every place has its own address, and Back returns to the one before. Ctrl+K (Cmd+K on a Mac) finds a place by its name in either language. On a phone the trees stand one below the other, without lines.

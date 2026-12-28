# The Harness Map explains PenguinHarness in pictures

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`, `ui`
- **PR:** [#2371](https://github.com/Prism-Shadow/penguin-harness/pull/2371)

[中文版](2026-12-22-harness-map-canvas.zh.md)

[Harness Map](https://penguin.ooo/map/) is the technical map of PenguinHarness: one picture of the whole, ten that explain why it is built this way, and the lists last. **Copy for your Agent** at its head gives a prompt that has your Agent read the whole map.

## Details

- **The first screen** is one diagram. In the middle runs the Agent engine: the model calls a tool and sees the result until the work is done, and every step goes to the Trace. The eighteen features stand around it and beside its tools in five groups, with arrows that say how each group meets the engine. A box opens a drawer: what the feature is for, what to know before relying on it and how to begin.
- **Key designs** are ten figures with one idea each, in three chapters.
  - Long tasks keep going: long output becomes a file, Skills are read only when used, requests keep the same start so that caching works, and a subagent hands back only its answer.
  - Safe to leave to it: approval and the sandbox are two gates (the figure says that both are open by default), a restart goes on from the Trace, and work goes on while a new version takes over.
  - It learns to do more: a model that cannot see asks one that can, one plugin extends four places, and practice improves the Agent's own Skill.
  - Four of them have measured numbers beside them, from published blog posts; **How it works** gives the conditions and the source.
- **Repositories and taking part** begins with a setup prompt to copy. The diagram below it shows how what each repository holds reaches the product. Choose one to read what it takes, how that gets to people, which Skills to develop with and how they differ, and to copy a prompt to begin with.
- **The lists** are all behind one switch, one at a time: by feature, code, CLI, data folder, Skills, defaults, versions, documents.
  - By feature gives each group and each feature its lines of code, commands, characters of Skills in the context and entries of the data folder, as numbers and bars on common lines, and says whether it has documents for people, for Agents and for the Agents that develop it.
  - Code, CLI, data folder and Skills are a tree each, with lines to the features served, and with the count and the limit CI holds it to.
- Every place and every list has its own address, and Back returns to the one before. Ctrl+K (Cmd+K on a Mac) finds a place by its name in either language.
- The site's navigation bar has the page under **More**.
- The GitHub link in the sites' navigation bar shows only the mark when the number of stars is not known, in place of a dash.

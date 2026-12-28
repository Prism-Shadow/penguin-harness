# The Harness Map explains PenguinHarness in pictures

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`, `ui`
- **PR:** [#2371](https://github.com/Prism-Shadow/penguin-harness/pull/2371)

[中文版](2026-12-22-harness-map-canvas.zh.md)

[Harness Map](https://penguin.ooo/map/) is the technical map of PenguinHarness on one page, in five parts: an introduction, the world map, the numbers, the scenarios, and what we learned. **Copy for your Agent** at its head gives a prompt that has your Agent read the whole map.

## Details

- **World map** shows one of three pictures.
  - Product: the Agent engine in the middle, where the model calls a tool and sees the result until the work is done, and the 19 components around it in five groups. A box opens a drawer: what the component is for, what to know before relying on it and how to begin.
  - Code: the layers from the ways in, over the server, the libraries and the engine, down to the data folder, with the plugins beside them. Choose a component to see where its code is and how much.
  - Repositories: how what each public repository holds reaches the product, which Skills to develop with, and a setup prompt to copy.
- **In numbers** puts seven lists behind one switch.
  - Components is a table: lines of code, commands and data entries of each one, and its three guides with their length, one for people, one for coding agents that change it and one for Agents that use it. An open row says what good means for the component and lists its files.
  - Code, CLI, data folder and Skills are a tree each, with lines to the components served. Defaults and versions are tables.
- **Scenarios** are the five long-term goals. Each is a way through the components, step by step, and says how many steps work, how many of them a test walks every night, and what is missing.
- **What we learned** has the design principles, what quality, cost and speed mean with the numbers that were published, and how an idea is tried before it is kept. Each column leads to its Skill in the repository.
- Every place, picture and list has its own address, and Back returns to the one before. Ctrl+K (Cmd+K on a Mac) finds a place by its name in either language.
- The site's navigation bar has the page under **More**.
- The GitHub link in the sites' navigation bar shows only the mark when the number of stars is not known, in place of a dash.

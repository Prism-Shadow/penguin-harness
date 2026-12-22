# The Harness Map is a canvas to zoom into

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#2371](https://github.com/Prism-Shadow/penguin-harness/pull/2371)

[中文版](2026-12-22-harness-map-canvas.zh.md)

[Harness Map](https://penguin.ooo/map/) opens on the whole of PenguinHarness: what people need and where they start, the 16 capabilities, and the libraries, engine, plugins, rules and repositories that carry them.

## Details

- The first screen names what is in every region: the scenarios, the ways in, the three bands of libraries, the parts of the engine, plugins and rules, and the first repositories.
- Choosing a capability lights what carries it: the ways in, the libraries, the packages and the plugins, by name. A panel beside the map holds its text, its numbers with a link to the line each was read from, its CLI commands with the file that registers them, and its code.
- Scroll, pinch or double-click to go in: a closed place lists what it holds, an open one shows it. Every place, and every view from inside one, has its own address, and Back returns to the view before.
- The parts of a capability say where they live: the files with what each does, and the plugin or command that belongs to them. An open capability shows its HTTP routes, CLI commands and plugins beside its name.
- Libraries stand in three bands taken from their dependencies in server code: assembly, domains and foundation. Each has its one sentence.
- Ctrl+K (Cmd+K on a Mac) finds a place by its name in either language and flies there. Worked examples are followed step by step on the map.
- **Show** has two switches: the count of libraries, packages, commands and dependencies against their limits, and planned abilities, drawn dashed.
- The map works from the keyboard (arrow keys, Enter, Escape, + and -), follows the reduced-motion setting, and is also a list, which is what a phone opens with.

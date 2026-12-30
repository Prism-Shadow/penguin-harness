# The Harness Map shows PenguinHarness as a world map

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`, `ui`
- **PR:** [#2371](https://github.com/Prism-Shadow/penguin-harness/pull/2371)

[中文版](2026-12-22-harness-map-canvas.zh.md)

[Harness Map](https://penguin.ooo/map/) is the technical map of PenguinHarness on one page. It begins with a prompt to copy: with it your Agent reads the whole map and explains how to look after the project.

## Details

- **World map**: the Agent engine is the hub, and the 19 components are the cities around it, in four groups. Around the map are four trees with one number each: repositories in lines of code, files by count, CLI commands by the characters their help prints, and Skills by their characters.
  - Point at a component to light its entries in the four trees and its share of each number; point at an entry to light the components it is for. A click holds the choice, and the address remembers it.
  - The map can be moved and enlarged by dragging, with the buttons, with two fingers, or with Ctrl (Cmd on a Mac) and the wheel.
  - Below the map stand the principles every component follows, or the one of the chosen component. **Learn more** opens its details.
- **Document check** lists for each component its document for people, for coding agents that change it and for Agents that use it, with a link to each, and says where one is missing.
- **Scenarios** tells in a sentence each how an Agent takes five ways through the product, with its quality, cost and speed where they were measured. A button copies the prompt that has an Agent walk it.
- The site's navigation bar has the page under **More**.
- The GitHub link in the sites' navigation bar shows only the mark when the number of stars is not known, in place of a dash.

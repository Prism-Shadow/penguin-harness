# The Harness Map shows how PenguinHarness is built, on a canvas

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`, `ui`
- **PR:** [#2371](https://github.com/Prism-Shadow/penguin-harness/pull/2371)

[中文版](2026-12-22-harness-map-canvas.zh.md)

[Harness Map](https://penguin.ooo/map/) is the technical map of PenguinHarness on one page. It begins with a prompt to copy: with it your Agent reads the whole map and explains how to look after the project.

## Details

- **One canvas** holds the modules, four trees and the repositories.
  - The Agent engine stands in the middle, and around it the 19 modules in four layers, with a line to each layer that says how the two work together.
  - Below them stand four trees with one number to an entry: the project's code in lines, the data folder of a new installation in disk space, the CLI commands by the characters their help prints, and the Skills by their characters.
  - At the foot stand the seven repositories, with what belongs in each and what one does for another. A click opens the repository on GitHub.
  - Point at a module to light its way to the engine, its entries in the trees with its share of each number, and the principle it follows. Point at an entry to light the modules it is for. A click holds the light, and the address remembers it.
  - The canvas can be moved and enlarged by dragging, with the buttons, with two fingers, or with Ctrl (Cmd on a Mac) and the wheel.
- **Document check** lists for each module its document for people, for coding agents that change it and for Agents that use it, with a link to each, and says where one is missing.
- **Scenarios** stand in a list with the chosen one beside it: its steps on screen, what to press and what you should see. Its quality, cost and speed stand above them, each with the change since the last version and a small line over the versions; a click shows the large chart and every run. A button copies the steps for an Agent, and each scenario has an address of its own.
- The site's navigation bar has the page under **More**.
- The GitHub link in the sites' navigation bar shows only the mark when the number of stars is not known, in place of a dash.
- The shared UI package offers its dialog, line chart and sparkline to the public sites, in their colours. A sparkline with a single value shows it at the newest end.

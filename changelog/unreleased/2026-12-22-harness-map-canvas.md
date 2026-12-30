# The Harness Map shows how PenguinHarness is built, on a canvas

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`, `ui`
- **PR:** [#2371](https://github.com/Prism-Shadow/penguin-harness/pull/2371)

[中文版](2026-12-22-harness-map-canvas.zh.md)

[Harness Map](https://penguin.ooo/map/) is the technical map of PenguinHarness on one page. It begins with a prompt to copy: with it your Agent reads the whole map and explains how to look after the project.

## Details

- **Architecture** is a canvas: the Agent engine in the middle, and around it the 19 modules in four layers, with a line to each layer that says how the two work together.
  - Point at a module to light its way to the engine, its entries in the four trees below, and its share of each number. A click opens its details at the side, and the canvas keeps it in view.
  - The canvas can be moved and enlarged by dragging, with the buttons, with two fingers, or with Ctrl (Cmd on a Mac) and the wheel.
  - Between the canvas and the trees stand the principles every module follows, or the one of the module that is pointed at.
- **Four trees** with one number each: project files by count, the data folder of a new installation by files, CLI commands by the characters their help prints, and Skills by their characters. Point at an entry to light the modules it is for; a click holds it, and the address remembers it.
- **Repositories** says what belongs in each of the seven repositories and what one does for another.
- **Document check** lists for each module its document for people, for coding agents that change it and for Agents that use it, with a link to each, and says where one is missing.
- **Scenarios** are steps on screen: what to press, and what you should see. Beside each stand its quality, cost and speed with a small line over the versions; a click shows the large chart and every run. A button copies the steps for an Agent.
- The site's navigation bar has the page under **More**.
- The GitHub link in the sites' navigation bar shows only the mark when the number of stars is not known, in place of a dash.
- The shared UI package offers its dialog, line chart and sparkline to the public sites, in their colours. A sparkline with a single value shows it at the newest end.

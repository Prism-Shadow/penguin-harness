# The Harness Map shows how PenguinHarness is built, on a canvas

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`, `ui`
- **PR:** [#2371](https://github.com/Prism-Shadow/penguin-harness/pull/2371)

[中文版](2026-12-22-harness-map-canvas.zh.md)

[Harness Map](https://penguin.ooo/map/) is the technical map of PenguinHarness on one page. It begins with a prompt to copy, in one row that unfolds to be read: with it your Agent reads the whole map and explains how to maintain the project.

## Details

- **One canvas** holds the modules, the official plugins, four trees and the repositories.
  - The Agent engine stands in the middle with its loop: the model reasons, calls tools, and they return results. In it stand the seven abilities that every Agent comes with: MCP, Skills, sandbox, memory, vault, Agent API and scheduled tasks. The other 19 modules stand around it in four layers, with a line to each layer that says how the two work together.
  - Below them stand the official plugins that come with an installation, by where each takes effect: on the default Agent, of the system Agent, or only on demand. Pointing at one lights its modules, code, commands and Skills, and a click holds them.
  - Four trees follow, with one number to an entry: the project's code in lines, the data folder of a new installation in disk space, the CLI commands by the characters their help prints, and the Skills by their characters. The smallest entries of a level are in one last row, which opens.
  - At the foot stand the seven repositories, `penguin-harness` as a bar and the others in a row under it, in a colour of their own, with what one does for another. A click opens the repository on GitHub.
  - Point at a module to light its way to the engine, its plugins, and its entries in the trees with its share of each number. Point at an entry to light the modules it is for. A click holds the light until a second one, a click on the ground or Esc.
  - The canvas is as wide as the rest of the page and as high as the window, and opens with the whole board in sight. The wheel zooms at the pointer, and scrolls the page down while the whole board is in sight; a pressed mouse drags, and scrollbars show when there is more than fits. Buttons and the keys `+`, `-`, `0` and `F` zoom, show all and fill the screen; a double click goes to 100% on the spot and back. On a touchscreen two fingers move and zoom.
  - Nothing on the canvas changes the address or moves the page. On a phone the areas stand below each other.
- **Scenarios** stand in a list with the chosen one beside it: its steps on screen, what to press, and beside it what you should see. Its quality, cost and speed stand above them, each with the change since the last version, in percentage points for quality and in percent for the others, and a small line over the versions. The change is grey while it lies within the spread of single runs. A click shows the large chart and every run. A button copies the steps for an Agent, and each scenario has an address of its own.
- **Document check** lists for each module its document for people, for coding agents that change it and for Agents that use it, with a link to each, and marks with a cross where one is missing.
- The site's navigation bar has the page under **More**.
- The GitHub link in the sites' navigation bar shows only the mark when the number of stars is not known, in place of a dash.
- The shared UI package offers its dialog, line chart and sparkline to the public sites, in their colours. A sparkline with a single value shows it at the newest end.

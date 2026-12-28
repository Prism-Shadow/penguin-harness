# The Harness Map replaces the API reference on the site

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `docs`, `landing`, `ui`, `ci`
- **PR:** [#2347](https://github.com/Prism-Shadow/penguin-harness/pull/2347)

[中文版](2026-12-22-harness-map.zh.md)

The site has a new first-level page, [Harness Map](https://penguin.ooo/map/): the whole of PenguinHarness on one page, from what it is for down to the line of code. It stands in the main bar and the docs sidebar, where the API reference was.

## Details

- Packages, dependencies, layers, plugins, CLI commands, routes, default values and counts are read from the code when the site is built (`packages/docs/map/src`). Written content (`packages/docs/map/content`) holds only what code cannot say, and names what it is about; a path, symbol, key or route that is gone fails the build with the file that names it.
- Every place has its own address, `/map/<place>/`. The generated code pages moved from `/docs/reference/` to `/map/code/`, follow the site's light and dark setting, and link back to their place on the map. Every old address forwards to the new one, anchors included.
- CI checks on every pull request that each library, package, plugin, CLI command and titled Web App page has a place on the map, and that the number of libraries, packages, commands and outside dependencies stays within `packages/docs/map/budgets.json`. Over a limit, fold the new thing into an existing one or raise the limit there with the reason.
- Four trees are read from the code as well: the CLI's commands, the repository's folders with its packages and libraries, the data folder, and the Skills. Each entry is linked to the capabilities it was made for. The check also fails on a Skill, a root folder, or a file of the data folder that nobody has placed.
- For each of the 19 components the build counts what it consists of: lines of source by the paths it owns, its commands, its Skills in characters of context, and its entries in the data folder. Each component needs three guides: a short one for people, one for coding agents that change it, and one for Agents that use it. A guide that is missing or too long, a path that is gone, and a path with two owners fail the build.
- The principles, the goal of each component and the scenarios are those of the Skills `design-principles` and `project-goals`. The build fails when one has what the other has not, and when a scenario names a test that does not exist.
- The whole map is also one Markdown text in each language (`/harness-map.md`, `/harness-map.zh.md`), written from the same data, for an Agent to read.
- The docs bundle an installation keeps under `$PENGUIN_HOME/docs` is unchanged.
- The gallery's main bar follows the chosen language; it stayed Chinese in English.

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
- Four trees stand below the diagram, each with one number: the folders of the repository by lines of code, the data folder by the disk space of a new installation, the CLI by the characters each `--help` prints, and the Skills by the characters of each `SKILL.md`, with the default system prompt, its parts and the line of each Skill among them. Each component lights what is its own. The check also fails on a Skill, a root folder, or a file of the data folder that nobody has placed.
- Two of these numbers are kept in files: `packages/docs/map/cli-help.json`, which a test of the CLI package holds true, and `packages/docs/map/data-folder.json`, written by hand with `map:measure-data` from an installation that has held one conversation.
- The seven public repositories are a diagram of their own: what belongs in each, and what one does for another.
- For each of the 26 components the build counts what it consists of: lines of source by the paths it owns, its commands, its Skills in characters of context, and its entries in the data folder. Each component needs three guides: a short text for people on the map, one for coding agents that change it, and one for Agents that use it. A guide that is missing or too long, a path that is gone, and a path with two owners fail the build. A checklist shows which component also has a page or section of the documentation, and names the gaps.
- Everything PenguinHarness fetches from outside is listed (`packages/docs/map/content/downloads.ts`) with the lines of code that have a mirror in China by default and go to it when the original address does not answer; what is missing is shown as missing. A download that is not listed fails the check.
- The plugins that come with an installation are read from the code, by where they take effect: installed on the default Agent, of the system Agent (its apps, and what the product runs by itself), or there on demand. A plugin whose place cannot be read fails the build.
- The principles, the principle of each component and the scenarios are those of the Skill `penguin-harness-dev`. The build fails when one has what the other has not, and when a scenario names a test that does not exist.
- A scenario is written as steps on screen: what to do, by the words on the buttons, and what to see. The prompt for an Agent is made from the steps. Quality, cost and speed are kept run by run for each version in `packages/docs/map/content/scenario-results.json`; a release adds a version.
- The map is also one Markdown text in each language (`/harness-map.md`, `/harness-map.zh.md`), written from the same data for an Agent that explains how the repositories are maintained.
- The docs bundle an installation keeps under `$PENGUIN_HOME/docs` is unchanged.
- The gallery's main bar follows the chosen language; it stayed Chinese in English.

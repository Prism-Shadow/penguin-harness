# Installing a plugin is one run, from Install to Open

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `web`, `server`, `ui`
- **PR:** [#2099](https://github.com/Prism-Shadow/penguin-harness/pull/2099)

[中文版](2026-12-09-plugin-install-one-line.zh.md)

Installing a plugin from the Plugins page now takes one Install, a choice of Agents and a second
Install, and ends on Open. Before, a market plugin with a workbench was installed on the server
with no question about Agents, and had to be installed a second time to reach one. The dialog
works like the machine dialog: a step line that marks each step pending, running, done or
failed, a failure that says why at its step, Retry that picks up there, and a log folded behind
**Show log**.

## Details

- The guide has three pages: **About**, **Location** and **Install**. A market package nobody has
  downloaded yet asks where it goes, since most packages carry something for Agents; a package
  known to hold server modules alone skips the question.
- The run's steps are: download the package, start or enable its server module, hand it to a
  machine and wait for that machine's library (for a machine's install), add it to each chosen
  Agent, and prepare its app. Steps already done are not run again on Retry.
- **About** names where the plugin comes from — built in, installed on this server, a link, the
  official market, the catalogue the release carries, or another index by its host — with its
  npm package, version and links to its repository and homepage when the package carries them.
- The install stream (`POST /api/projects/:id/plugins/installed`, `text/event-stream`) sends a new
  `log` event, `{ line }`, one line per thing it does: the registry asked, the source tried, what
  landed in the library, the App re-assembled. Clients that do not know it skip it.
- `GET /api/plugins/registry` rows carry `listedBy`, the source that listed them (`builtin` or an
  index address).
- Uninstalling from an Agent and uninstalling from the server run in the same dialog: the
  confirmation (what goes, the data kept unless deleted too), then the steps in reverse. An admin
  uninstalling the last Agent's copy may tick **Also remove it from the plugin library**
  (unticked by default).
- The market list keeps its order while it is read: rows that arrive later (a slow index source,
  a machine's catalogue) join at the end instead of moving the rows on screen. The order is
  decided again when the category, the search or a filter changes.
- `@prismshadow/penguin-ui` gains `StepLine` (a vertical step list) and `LogFold` (a log folded
  behind a toggle), with a gallery board. The machine dialog now draws its steps and log with them.

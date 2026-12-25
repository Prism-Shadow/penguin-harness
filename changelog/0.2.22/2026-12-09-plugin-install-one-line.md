# Installing a plugin is one run, from Install to Open

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `web`, `server`, `ui`
- **PR:** [#2099](https://github.com/Prism-Shadow/penguin-harness/pull/2099)

[中文版](2026-12-09-plugin-install-one-line.zh.md)

Installing a plugin from the Plugins page now takes two presses of Install — the row's, then the
dialog's — and ends on Open. Before, a market plugin with a workbench was installed on the server
with no question about Agents, and had to be installed a second time to reach one. The dialog
works like the machine dialog: a step line that marks each step pending, running, done or
failed, a failure that says why at its step, Retry that picks up there, and a log folded behind
**Show log**.

## Details

- The dialog opens on one page set out like a phone's app store: a large icon, the name and
  publisher, one source line, a short description and one muted line of what it adds — no
  explanatory paragraphs. **Install to** names one Agent: the General Agent, else the Agent last
  in use. **Change** opens the list of Agents, one choice at a time, with **New blank agent** last;
  choosing it has the install create the Agent, named after the plugin, as one of its steps. A
  market package nobody has downloaded yet asks where it goes, since most packages carry
  something for Agents; a package known to hold server modules alone does not.
- The run's steps are: download the package, start or enable its server module, hand it to a
  machine and wait for that machine's library (for a machine's install), add it to each chosen
  Agent, and prepare its app. Steps already done are not run again on Retry.
- The source line names where the plugin comes from — built in, installed on this server, a
  link, the official market, the catalogue the release carries, or another index by its host —
  and its version, with one small link to its repository (else its homepage) when the package
  carries one. The npm package is in its tooltip.
- The install stream (`POST /api/projects/:id/plugins/installed`, `text/event-stream`) sends a new
  `log` event, `{ line }`, one line per thing it does: the registry asked, the source tried, what
  landed in the library, the App re-assembled. Clients that do not know it skip it.
- `GET /api/plugins/registry` rows carry `listedBy`, the source that listed them (`builtin` or an
  index address).
- Uninstalling from an Agent and uninstalling from the server run in the same dialog: the
  confirmation (what goes, the data kept unless deleted too), then the steps in reverse. An admin
  uninstalling the last Agent's copy may tick **Also remove it from the plugin library**
  (unticked by default). The dialog stays on top until it is closed: the plugin's detail no
  longer mounts again over it when the uninstall changes the row.
- The market list keeps its order while it is read: rows that arrive later (a slow index source,
  a machine's catalogue) join at the end instead of moving the rows on screen. The order is
  decided again when the category, the search or a filter changes.
- `@prismshadow/penguin-ui` gains `StepLine` (a vertical step list) and `LogFold` (a log folded
  behind a toggle), with a gallery board. The machine dialog now draws its steps and log with them.

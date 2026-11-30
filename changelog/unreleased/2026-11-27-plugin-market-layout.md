# The plugin market keeps its covers, gives each plugin a page, and installs and uninstalls in one run

- **Date:** 2026-11-27
- **Type:** feature
- **Scope:** `web`, `ui`, `ui-gallery`, `server`
- **PR:** [#1930](https://github.com/Prism-Shadow/penguin-harness/pull/1930)

[中文版](2026-11-27-plugin-market-layout.zh.md)

Reworked the plugin market's layout, install and uninstall after the app stores people already
know: cover cards four to a row, a page of its own for each plugin, an install that asks one thing
and then runs to the end with its progress and log in view, and an uninstall that runs the same
way backwards.

## Details

- Made the market's cards smaller: a 16:9 cover at the card's width with the version in its
  corner, the name, one line of description, a short line of facts (the agents using it as the
  agent glyph and a count) and one button at the foot. The grid holds four cards a row at most —
  four at desktop widths, then three and two as it narrows, two narrow cards on a phone — with
  1.75rem between columns, 1.25rem between rows and wider margins; the market's column widens with
  the screen, so a wide screen gives the four cards (and their covers) more room. The list view is
  one ruled row per plugin, led by its icon, two abreast where they fit.
- Gave each plugin its own page at `/plugins/<name>` (with `?machine=<id>` for a machine's card),
  its cover as the page's key art beside the icon, name, one line, tags, the button with quick
  start, Uninstall, the count of its agents and a More menu (disabling a module, export), and a line
  of facts; an Updated row joined the facts column. A compact bar with the same
  button stays at the top once the head scrolls away. The old detail address
  `/plugins?plugin=<name>` opens the page; Back returns to the market's tab, search and scroll
  position.
- Replaced the install sheet with one decision and one run. Install (or "Add to agent", for a
  plugin an admin put on the server that no agent has yet) opens a small popover anchored to the
  button — a sheet on a phone — that asks only which agents get the plugin, one pre-selected (the
  agent of the conversation or Agent settings you came from, else the Project's default agent),
  with the commands of any stdio server it brings and one line saying where it installs. After its
  one press the install runs without another question: looking up, the download's percent,
  installing and starting on the server, then adding it to the chosen agents, on the button's
  words and staged bar while the card's cover dims under the install ring, which fills with the
  download when the server reports its size (the button says the percent, once). It ends on Open or Quick start.
  Enabling a module the build ships, with nothing for agents, starts on the press.
- Showed a run on the plugin's page under its buttons, the way a phone's store shows a download
  (the head's button then carries only its words, no small bar of its own): the staged bar, the step in words and the bytes ("12.3MB / 45.6MB") when the server reports
  them, or why it stopped; and under that a folded "Show log" — the machine install's log fold,
  now shared — with one timed line a step: what was looked up, which source served it, the bytes
  downloaded, the sha512 check, the files unpacked, the module started, each agent it was added to,
  and the failure in the server's words. A retry carries the log on; the last run's log stays to
  read for the page load. An install still cannot be cancelled once it starts, which the popover
  says.
- Made Uninstall, beside the page's button, the install backwards: the same popover asks once —
  which agents to remove it from (all that have it, ticked) and, for an admin, whether it leaves
  this server too (ticked when no other agent there uses it; then every agent there loses it, and
  agents in other projects are counted). A plugin the build ships says it stays on the server.
  After the one press it runs to the end — off each agent, then off the server, its module stopped
  and its files deleted — on the same bar and log, the button ending back on Install. One that
  stops says where and why, and Retry carries on from there. It replaces the More menu's "Uninstall
  from server" and its confirm.
- Made a stopped install say why in place of the card's description and on the plugin's page, its
  bar left where the server last reported, and its button Retry, which runs again what had not
  happened with the same agents: the whole install, or only adding it to the agents that did not
  take it. A member is offered "Ask an admin" in the popover.
- Kept a running install for the page load, so it carries on across the grid, the plugin's page,
  leaving the market and an Agent's Plugins tab, and adds the plugin to its agents even when the
  page that started it is gone.
- Moved a plugin's per-agent management (add, update, uninstall, set up its MCP servers, a new
  blank agent) to the list its page's count of agents opens.
- On All, shelved the plugins into the grouping's sections, two rows each with See all, and added
  an Installed view (`?view=installed`, from the header's Installed button) listing plugins in use
  with updates first and Update all.
- Moved Fix with AI beside the note that says what this build cannot run of a plugin.
- The server's install stream now logs each step as a `log` event (`{ at, level, text }`), and a
  download from the registry made without npm reports its bytes, as a release channel's already
  did (npm's own downloads stay npm's to report); uninstalling a plugin from the server answers a
  `log` of its steps too.
- Added `ConfirmPopover`, `InstallButton`, `StoreCard`, `StoreGrid`, `LogFold`, a `catalog` page
  width, a status slot under `ProductHero`'s actions and a filling `InstallRing` to the shared UI
  package, with gallery specimens.

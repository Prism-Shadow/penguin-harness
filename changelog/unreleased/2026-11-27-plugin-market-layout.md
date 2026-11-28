# The plugin market keeps its covers, gives each plugin a page, and installs in one press

- **Date:** 2026-11-27
- **Type:** feature
- **Scope:** `web`, `ui`, `ui-gallery`
- **PR:** [#1930](https://github.com/Prism-Shadow/penguin-harness/pull/1930)

[中文版](2026-11-27-plugin-market-layout.zh.md)

Reworked the plugin market's layout and install after the app stores people already know:
smaller cover cards in more columns, a page of its own for each plugin, and an install that asks
one thing and then runs to the end on the plugin's button.

## Details

- Made the market's cards smaller: a 16:9 cover at the card's width with the version in its
  corner, the name, one line of description, a short line of facts (the agents using it as the
  agent glyph and a count) and one button at the foot. The grid holds as many columns of at least
  12rem as fit, never fewer than two (two narrow cards side by side on a phone), 1.25rem apart, and
  the market's column now widens with the screen, so a wide screen shows more cards rather than
  wider ones. The list view is one ruled row per plugin, led by its icon, two abreast where they
  fit.
- Gave each plugin its own page at `/plugins/<name>` (with `?machine=<id>` for a machine's card),
  its cover as the page's key art beside the icon, name, one line, tags, the button with quick
  start, the count of its agents and a More menu (disabling a module, uninstalling from the server,
  export), and a line of facts; an Updated row joined the facts column. A compact bar with the same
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
  words and staged bar while the card's cover dims under the install ring. It ends on Open or
  Quick start. Enabling a module the build ships, with nothing for agents, starts on the press.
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
- Added `ConfirmPopover`, `InstallButton`, `StoreCard`, `StoreGrid` and a `catalog` page width to the
  shared UI package, with gallery specimens.

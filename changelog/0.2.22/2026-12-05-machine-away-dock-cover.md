# A remote conversation's dock shows the machine-away cover over its panels

- **Date:** 2026-12-05
- **Type:** feature
- **Scope:** `web`, `ui`, `terminal`, `browser`
- **PR:** [#2065](https://github.com/Prism-Shadow/penguin-harness/pull/2065)

[中文版](2026-12-05-machine-away-dock-cover.zh.md)

While a conversation's machine is out of reach, the dock's panels show the same cover as the input box. The cover gives the machine's alias and state, the retry row with its presses, and the note "The panels resume once it's back." The cover sits over every panel's body: Files, Terminal, Browser, Memory and the rest. The tab strip and the dock's header buttons stay usable. The cover leaves as soon as the machine is back. Conversations on this server and on connected machines see no change.

## Details

- The UI package has one cover module, `feedback/away-cover`. `AwayCover` lays out the words, as the input box's cover did, and `CoveredPane` lays a cover over a pane it keeps mounted. The input box's card and the dock both use it, along with its focus hand-over. `ComposerCover` is renamed `AwayCover`. The component gallery's Retry board shows each state on the input box and over a dock panel.
- The panels stay mounted under the cover, so nothing reloads when the machine comes back. While covered, the terminal panel keeps its shell tabs and the screen it had, scrollback included, until the terminal list hears from the machine again. It starts a shell only on a machine the list has heard from. A shell that fails to start while the dock is covered raises no toast, because the cover already says the machine is out of reach. Anywhere else, the toast gives the reason in words, for example "Could not start a terminal: This machine isn't connected right now; try again once it is." It never shows the request path or the server's raw JSON. The `not_connected` error code now has its own wording in both languages. The built-in browser's page leaves the panel while the panel is covered.
- A docked page's tab is never labelled with its internal key, such as `:app:session-tool/terminal/…`. A Session tool's page reads as its tool and any other page as "App". A Session tool page opened for a machine known to be away now gives the machine's state by its alias, not the raw "No live forward to <id>" error, and opens once the machine is back.

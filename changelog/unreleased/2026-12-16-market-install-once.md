# One Install puts a market app on its Agent, and market apps show their icon before download

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `core`, `server`, `web`
- **PR:** [#2273](https://github.com/Prism-Shadow/penguin-harness/pull/2273)

[中文版](2026-12-16-market-install-once.zh.md)

The install guide no longer installs a plugin on the server alone when it opens before this server's Agents have been read. Its location now says it is loading, and Install waits. Once the Agents are in, the location takes its default (the General Agent, then the current one), and one Install downloads the package, adds it to that Agent and prepares its apps. Before, a guide opened while the Agents were still being read had no location. Its Install then only put the package in the library, so the row read Install again and the app needed a second install. The location follows the default until someone picks one from the list.

The market draws an app's mark before the app is downloaded. A published index entry may pin its `icon` with `iconIntegrity`, the sha512 of the served `icon.svg`, as it already could `colorIcon`. `iconTint: true` says the mark paints with `currentColor` alone. The listing then draws it tinted on the app's tile without fetching it first, and a value that is not a boolean is ignored. The official nightly index may now read each entry's own `icon.svg` from the project's Pages site, as well as its `color-icon.svg`. The server verifies the bytes before serving them, as it does for the colour icon.

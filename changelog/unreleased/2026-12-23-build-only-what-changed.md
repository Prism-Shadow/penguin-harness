# The app's build makes each plugin and table once

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `scripts`, `server`, `cli`, `desktop`, `plugins`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2379](https://github.com/Prism-Shadow/penguin-harness/pull/2379)

[中文版](2026-12-23-build-only-what-changed.zh.md)

On a quiet 4-core Linux machine, building and packaging the app took 229 seconds instead of 515. More than half of that came from the install image: it takes the plugins and interface tables that the packages' builds have just made, where it used to make them again. These times were measured before the built-in libraries became plugins of their own ([#2425](https://github.com/Prism-Shadow/penguin-harness/pull/2425)). Since then the image also builds the libraries again each time, without type declarations, and takes longer.

- **Plugins** are built together and packed side by side. Each pack is kept, so a change to one plugin builds that plugin: 9 seconds instead of 104.
- **Interface tables and plugin docs** are generated again only when a file they were made from has changed. The server's and the CLI's tables read the library's sources, not every source file in the repository.
- **Core and the libraries** come out the same when nothing in them changed, so building them again no longer makes the plugins that bundle them build again too.

Computer Use goes to version 0.1.7 because its build settings changed. It works as before.

Files are compared by content, never by date. To build everything again, delete `node_modules/.cache/penguin-plugins` and `node_modules/.cache/penguin-tables`.

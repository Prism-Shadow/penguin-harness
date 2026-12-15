# The Agent settings page's Plugins tab opens faster

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `core`, `web`, `library/agent`, `library/http`, `library/workbench`
- **PR:** [#2245](https://github.com/Prism-Shadow/penguin-harness/pull/2245)

[中文版](2026-12-14-agent-plugins-tab-speed.zh.md)

The first time the Plugins tab opened after the server started, it listed the Agent's workbenches, which loads every one of them, and each load told the page so. The page then read all of its lists again for each workbench, and the App read its Agent list again for each one. On an Agent with 21 workbenches that came to 113 requests and 4.5 MB, and the tab took about 9 seconds to show its rows. The tab now reads its lists again at most once while a read is out, however many loads report in, and the Agent list is read the same way. The same open now takes 21 requests, 0.46 MB and about 2.4 seconds.

A workbench load now parses the compiler's default libraries, Node's types and the page runtime's types once per process instead of once for each of its type checks. A declaration that changes on disk is parsed again. Listing the 21 workbenches right after a start took 7.1 seconds before this change and takes 2.3 seconds now.

The plugin library keeps what it last read of each plugin package while nothing under the package's directory has changed. It checks the files' sizes and times on every call. Editing a Skill or a hook script still takes effect at once. The library listing, an Agent's plugin lists, every plugin icon and the Agent list no longer read every package's files again on each request.

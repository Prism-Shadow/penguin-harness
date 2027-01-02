# Plugin downloads go on when you leave the Plugins page

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2449](https://github.com/Prism-Shadow/penguin-harness/pull/2449), [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519)

[中文版](2026-12-24-plugin-download-goes-on.zh.md)

If you installed several plugins at once and went to another page, only the plugin under way was installed. The panel in the corner stood still, and the rest never started. Now the download goes on while you work elsewhere: the panel shows its progress, and you can cancel or retry there. When you return to the Plugins page after it is done, the panel says so instead of asking you to start again. This holds within one Project: if you leave the Plugins page and then switch to another Project, the download still stops after the plugin under way.

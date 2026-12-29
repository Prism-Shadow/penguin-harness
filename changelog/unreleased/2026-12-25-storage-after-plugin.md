# The Storage page keeps measuring after a plugin was turned on or off

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `storage`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2487](https://github.com/Prism-Shadow/penguin-harness/pull/2487)

[中文版](2026-12-25-storage-after-plugin.zh.md)

Turning a plugin with a server part on or off left the Storage page in Settings without any sizes until the server was restarted. After such a change the page now measures as before.

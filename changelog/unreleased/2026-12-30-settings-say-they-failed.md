# Server settings that couldn't be loaded say so once

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `web`, `setting`, `auth`, `sandbox`

[中文版](2026-12-30-settings-say-they-failed.zh.md)

When the server's settings couldn't be loaded, Settings › Server showed the same message up to four times, over switches and fields that didn't hold the real values. It now shows one message in their place, with a Retry button, and the settings appear as soon as the server answers. The list of users and the company mode switch on Settings › Account & users say the same way that they couldn't be loaded.

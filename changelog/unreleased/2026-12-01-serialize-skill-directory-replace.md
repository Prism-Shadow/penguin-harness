# Concurrent skill, plugin, and hook installs no longer race on a shared staging directory

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2006](https://github.com/Prism-Shadow/penguin-harness/pull/2006)

[中文版](2026-12-01-serialize-skill-directory-replace.zh.md)

Concurrent requests that install or replace the same skill, plugin skill, or hook directory (such as parallel plugin installs or skill/hook archive imports) previously shared a single static `.<name>.incoming` staging path and raced during `rm` and `rename`, failing with `ENOENT` (HTTP 500).

## Details

- `replaceSkillDirectory` now serializes operations per resolved target directory via an in-process queue and stages each write in a unique `.<name>.incoming.<uuid>` directory, cleaning it up on failure so concurrent installs complete cleanly with no leftover staging directories.

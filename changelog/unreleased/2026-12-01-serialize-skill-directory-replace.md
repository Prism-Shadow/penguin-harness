# Concurrent skill, plugin, and hook installs no longer race on a shared staging directory

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2006](https://github.com/Prism-Shadow/penguin-harness/pull/2006)

[中文版](2026-12-01-serialize-skill-directory-replace.zh.md)

Concurrent requests that install or replace the same skill, plugin skill, or hook directory (such as parallel plugin installs or skill/hook archive imports) previously shared a single static `.<name>.incoming` staging path and raced during `rm` and `rename`, failing with `ENOENT` (HTTP 500). Direct recursive deletion on uninstall and unguarded multi-file listings also risked partial removal or mixed manifest-and-icon reads during concurrent updates.

## Details

- `replaceSkillDirectory` stages each write in a unique `.incoming.<uuid>` directory, moves any existing directory aside with a single `rename` before swapping the staged tree in (retrying on rename contention without an in-process lock, without rolling back stale snapshots on final-swap failure), and removes superseded and failed staging directories on a best-effort basis.
- `removeSkill` and `removeHook` reuse the same move-aside helper so recursive deletion only walks a dot-prefixed `.old.<uuid>` sibling and never deletes files inside a newly swapped installation.
- `listInstalledSkills` and `listInstalledHooks` verify directory identity (`dev`, `ino`, `ctimeNs`) across reading `SKILL.md` / `hooks.json` and `icon.<ext>`, retrying up to 8 times so a concurrent swap never pairs one version's metadata or manifest with another version's icon.

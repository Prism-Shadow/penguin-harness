# Concurrent skill, plugin, and hook installs no longer race on a shared staging directory

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2006](https://github.com/Prism-Shadow/penguin-harness/pull/2006)

[中文版](2026-12-01-serialize-skill-directory-replace.zh.md)

Concurrent requests that install or replace the same skill, plugin skill, or hook directory (such as parallel plugin installs or skill/hook archive imports) previously shared a single static `.<name>.incoming` staging path and raced during `rm` and `rename`, failing with `ENOENT` (HTTP 500). Direct recursive deletion on uninstall and unguarded multi-file listings also risked partial removal or mixed manifest-and-icon reads during concurrent updates.

## Details

- `replaceSkillDirectory` normalizes relative paths and rejects duplicate normalized entries before checking whether the directory is unchanged or staging, stages each write in a unique `.incoming.<uuid>` directory, moves any existing directory aside with a single `rename` (never calling `rm` on the live path), retries destination contention (`EEXIST` / `ENOTEMPTY`) with a fresh move-aside while retrying staging-side sharing violations (`EBUSY` / `EPERM` / `EACCES`) directly without discarding a newer install, and removes superseded `.old.<uuid>` and failed staging directories with bounded built-in `fs.rm` retries.
- `removeSkill` and `removeHook` reuse the same move-aside helper so recursive deletion only walks a dot-prefixed `.old.<uuid>` sibling and never deletes files inside a newly swapped installation; if deleting the moved directory fails (for example a read-only directory), it restores the directory when the live path is still unoccupied and rethrows the error.
- `listInstalledSkills` and `listInstalledHooks` read directory names before checking entry type (avoiding `DT_UNKNOWN` races on disappearing hidden entries) and perform a best-effort directory-identity check (`dev`, `ino`, `ctimeNs`) across reading `SKILL.md` / `hooks.json` and `icon.<ext>` with up to 8 total attempts (omitting an entry if it keeps swapping, and subject to filesystem inode/`ctime` granularity). Real I/O errors from `lstat` propagate instead of being treated as absence.

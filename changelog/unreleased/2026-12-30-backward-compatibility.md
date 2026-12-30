# Backward compatibility

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `plugins/command-guard`, `library/plugin`
- **PR:** [#2363](https://github.com/Prism-Shadow/penguin-harness/pull/2363)

[中文版](2026-12-30-backward-compatibility.zh.md)

The Project Security Policy plugin used the existing one-time preinstall mechanism. On the first startup after upgrade, the server lists the plugin in its own plugin table for existing Projects. Users need no configuration changes. An administrator’s decision to disable the module persists across restarts.

The maintainer preparing 1.0 will retire the shared one-time preinstall mechanism. This plugin added no migration code of its own.

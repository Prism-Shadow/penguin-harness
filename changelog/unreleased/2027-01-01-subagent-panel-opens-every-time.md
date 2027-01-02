# The Agents panel opens on every first subagent

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `session`, `web`
- **PR:** [#2631](https://github.com/Prism-Shadow/penguin-harness/pull/2631)

[中文版](2027-01-01-subagent-panel-opens-every-time.zh.md)

The Agents panel opens by itself when a turn starts its first subagent. On a busy page it sometimes stayed closed for the whole turn. It now opens every time.

## Details

- It still opens once per turn, so a panel you close stays closed until the next one.

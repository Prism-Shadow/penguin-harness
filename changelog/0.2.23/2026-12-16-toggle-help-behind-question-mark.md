# Web: a toggle's explanation sits behind its "?"

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `ui`, `web`, `library/session`, `library/project`, `library/model`
- **PR:** [#2272](https://github.com/Prism-Shadow/penguin-harness/pull/2272)

[中文版](2026-12-16-toggle-help-behind-question-mark.zh.md)

A switch's explanation no longer stands on screen under its name. It sits behind the circled "?" beside the name, where hovering or tapping opens it:

- the composer "+" menu's "Upload original images" row. A tap on the name still flips the switch;
- the "Enable policy" switch in Project settings › Security policy;
- the "Fast mode" switch in a model's dialog. Its explanation was the label's hover note and a line under the switch while it was on;
- a plugin's switch field whose manifest gives it a `hint`. The hint joins the field's description.

The line a switch row keeps under its name is its current state, such as why it is held or what it is using now, or a caution. `ToggleRow`'s `hint` prop is now `status`. The new `MenuToggleRow` is the switch row of a menu panel, and `SettingRow` takes `info`. A guard test in the Web App fails on a switch or a checkbox set by hand beside its name and a line of explanation.

## Details

- Design: [penguin-harness-design #733](https://github.com/Prism-Shadow/penguin-harness-design/pull/733).

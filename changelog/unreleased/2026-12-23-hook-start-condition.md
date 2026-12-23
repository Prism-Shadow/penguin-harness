# A hook command can wait for a file, and the Goal plugin's stop hook starts only with a goal

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `core`, `library/plugin`, `plugins/goal`, `plugins/agent-development`
- **PR:** [#2409](https://github.com/Prism-Shadow/penguin-harness/pull/2409)

[中文版](2026-12-23-hook-start-condition.zh.md)

A command in a hook package's `hooks.json` may carry `when`: what must hold for its script to be started. The harness checks it itself, so a hook with nothing to do no longer costs a Node process.

## Details

- `"when": { "scratchpad_file": "GOAL.json" }` starts the script only while that path exists in the Session's scratchpad directory. It works at all three hook points and is looked up each time, right before the start. A command that is not started has no opinion, and nothing is recorded.
- A command without `when` runs as before. So does one whose `when` the harness cannot read, does not know, or cannot look up. A zip import refuses a `when` that is not an object or whose path leaves the scratchpad.
- Conditions this version does not know are kept in the installed `hooks.json`, from a plugin as from a zip. A later harness that knows them uses them without a reinstall.
- The Goal plugin's stop hook uses it. A Task of a Session that never had a goal ends without starting Node, which saves 30 to 50 ms.
- Agents that already have the Goal plugin keep the old manifest until the plugin is updated to `2026.12.23.1`; both versions work the same.
- An older harness ignores the field and starts the script at every Task's end, as it did.
- The `agent-initialization` Skill of the Agent Development plugin explains the field; its version is `2026.12.23.1`.

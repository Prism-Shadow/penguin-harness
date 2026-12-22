# Saving the security policy keeps a rule without a pattern

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `project`, `web`, `docs`

[中文版](2026-12-23-policy-rule-kept.zh.md)

A command policy rule written by hand with its `pattern` missing or misspelled guards nothing. The Security policy tab of Project settings named it, but any save on that tab, the policy's switch included, deleted it from the Project's config file. It now stays in the file as written, and the tab says so.

## Details

- The rule keeps its number in the list. It goes when it is deleted in the file, or when a rule of the same name is added on the tab. A valid rule that already has its name does not replace it.
- Such a rule alone no longer opens Save. Where `rules` is not a list, the tab now says that saving replaces it.
- With the policy off, the notes about the file are no longer dimmed with the rule list.
- The server log now says what is wrong with an approval mode it cannot read, and that `always-ask` is used instead. A `default_chat = "always-ask"` was reported as naming no approval mode.
- Core: `withRulesLackingPattern` is new, and `reportUnreadApprovalMode` takes the `[default_chat]` block.

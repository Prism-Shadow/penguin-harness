# An API key typed for one model serves its whole provider

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `web`, `cli`, `core`, `server`, `library/project`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-22-provider-api-keys.zh.md)

A new API key is stored once, on the model's group (`[providers.<id>]` in `.project_config.toml`), so switching to another model of the same provider no longer asks for it again.

## Models page

- Under the API key field of a model's settings, **Use for** says where a typed key goes: **All {group} models**, the default, or **This model only**. A model that already has a key of its own starts on **This model only**.
- When the group already has a key, the line shows which one the new key replaces, and how many other models keep their own.
- A model whose base URL is on another host than its group's, and a **Custom** model with its own endpoint, offers no choice: the key is **Used for this model only**.

## CLI

- `penguin config model add --model-id <id> --api-key <key>` stores the key on the group and prints where it went. It stays on the model when the model already has its own key, when the group holds a different one, or when the group's key would not reach the model.
- `--api-key-scope provider|model` chooses the place.

## Existing keys

- Keys that sit on single models move to their group once, when all of them are the same. See [backward compatibility](2026-12-22-backward-compatibility.md).
- **Restore defaults** follows the same rule: a model on another host keeps its key and no longer stops the others' key from moving.
- Copying models to a machine clears the copy of the group's key that an earlier version left on the machine's model.
- Restoring a backup over a Project keeps the group keys entered here, also when the backup holds no connection for that group.

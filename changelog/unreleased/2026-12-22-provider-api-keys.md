# An API key typed for one model serves its whole provider

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `web`, `cli`, `core`, `server`, `library/project`, `library/machine`
- **PR:** [#2413](https://github.com/Prism-Shadow/penguin-harness/pull/2413)

[中文版](2026-12-22-provider-api-keys.zh.md)

A new API key is stored once, on the model's group (`[providers.<id>]` in `.project_config.toml`), so switching to another model of the same provider no longer asks for it again.

## Models page

- Under the API key field of a model's settings, **Use for** says where a typed key goes: **All {group} models**, the default, or **This model only**. A model that already has a key of its own starts on **This model only**.
- When the group already has a key, the line shows which one the new key replaces, and how many other models keep their own.
- When other models of the group use a key from the server's environment today, or work without one, the same line says how many of them switch to the new key.
- A model whose base URL is on another host than its group's, and a **Custom** model with its own endpoint, offers no choice: the key is **Used for this model only**.

## CLI

- `penguin config model add --model-id <id> --api-key <key>` stores the key on the group and prints where it went. It stays on the model when the model already has its own key, when the group holds a different one, or when the group's key would not reach the model.
- `--api-key-scope provider|model` chooses the place.
- When a key is new on a group, the command prints how many of its models used an environment variable, or no key, until then. Without `--model-id` it prints this too.

## Machines

- A key replaced here for the whole group also replaces the copy that a config sync wrote on a machine's model. Copies of the key the group still holds are cleared as well.
- Any other key that a model has of its own on a machine stays. The machine's details list these models, and the sync's log names them: they go on using that key, not the one set here.
- A sync compares keys by their first and last four characters, which is all a machine reports. A key typed on the machine that matches the group's in both is cleared too, without being listed, and so is one typed there in the moment a sync is replacing an older copy.
- After this server restarts, it no longer knows which copies it wrote. A key replaced before the next sync then stays on the machine, and its model is listed.

## Existing keys

- Keys that sit on single models move to their group once, when all of them are the same. See [backward compatibility](2026-12-22-backward-compatibility.md).
- **Restore defaults** follows the same rule: a model on another host keeps its key and no longer stops the others' key from moving, and a model that uses a key from the environment, or none, is not switched to another. That holds for the key of a deleted model too: it moves to the group only under this rule, and is deleted with its model otherwise. The confirmation says so.
- Restoring a backup over a Project keeps the group keys entered here, also when the backup holds no connection for that group.

## SDK

- `createSession({ baseUrl })` with a base URL on another host sends no API key when the model's key is stored on its group, because a group's key never goes to another host. Pass `apiKey` as well, or store the key on the model.

# Keep concurrent edits when saving a model

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `core`, `library/model`, `library/project`, `server`, `web`
- **PR:** [#2543](https://github.com/Prism-Shadow/penguin-harness/pull/2543)

[中文版](2026-12-27-models-concurrent-save.zh.md)

Fixed a Models page save that could remove a model added in another tab or by the CLI. Editing a name now keeps a simultaneous change to the context window of the same model and leaves the new default in place.

## Details

- Changed the dialog to send only the edited fields. If another save changed the same name, removed the model or changed its ID, the server rejected the stale edit and the dialog kept the draft.
- Serialized CLI, SDK and server edits to the project configuration file so that model changes kept unrelated tool bindings and extension fields.

# Models: type model IDs when an endpoint's list can't be fetched

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2203](https://github.com/Prism-Shadow/penguin-harness/pull/2203)
- **Issue:** [#2193](https://github.com/Prism-Shadow/penguin-harness/issues/2193)

[中文版](2026-12-14-models-manual-add.zh.md)

In Models › Add group › Import models, a model list that can't be fetched no longer leaves the dialog at a dead end. When the protocol can't list models, the request fails, or the list holds no usable id, the dialog says why and points to a **Model IDs** box that opens below the fields. Type one ID per line, optionally run **Test connection** on the first one, then select **Add {n} models**. The models are saved the way an import saves them: the base URL, API key and protocol go into the group once, and the rows follow the group, so they can be edited, tested and deleted like imported models. **Fetch model list** stays next to the add button so you can fetch again.

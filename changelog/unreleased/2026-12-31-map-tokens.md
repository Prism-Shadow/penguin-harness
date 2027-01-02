# The Harness Map counts context in tokens

- **Date:** 2026-12-31
- **Type:** feature
- **Scope:** `docs`, `landing`, `cli`
- **PR:** [#2620](https://github.com/Prism-Shadow/penguin-harness/pull/2620)

[中文版](2026-12-31-map-tokens.zh.md)

On the [Harness Map](https://penguin.ooo/map/), the trees CLI and Skills, with the default system prompt and its list of Skills, count tokens instead of characters.

## Details

- The tokens are those of `o200k_base`, by the open source package `gpt-tokenizer`. Each model has a tokenizer of its own, so its count can differ; the page names the encoding on the unit, and the Markdown text above the trees. The package is a development dependency of the docs site and is in neither a page nor a published package.
- `packages/docs/map/cli-help.json` holds tokens. The CLI test that holds it true, and `help-size -u`, which writes it, stay the same.
- Project code stays in lines and data files in disk space. The length limits of the documents stay in characters.

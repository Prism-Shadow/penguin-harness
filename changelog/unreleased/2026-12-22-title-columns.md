# Conversation titles are cut by width, not by character count

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2377](https://github.com/Prism-Shadow/penguin-harness/pull/2377)

[中文版](2026-12-22-title-columns.zh.md)

An automatic conversation title holds up to 60 columns, a Chinese character or an emoji counting as two, instead of 30 characters. An English title of the six words the model is asked for is no longer cut in mid-phrase; a Chinese title keeps its 30 characters.

## Details

- The same bound applies to the title taken from the first message while the model has not answered yet. A long English title is still cut between words.
- Titles already stored stay as they are.

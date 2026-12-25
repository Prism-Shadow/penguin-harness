# Self-Evolution Mode is now called RSI Loop

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `plugins`, `ui`, `docs`
- **PR:** [#2514](https://github.com/Prism-Shadow/penguin-harness/pull/2514)

[中文版](2026-12-25-rsi-loop-words.zh.md)

The button under the composer's text box and its plugin are named **RSI Loop**, 「RSI Loop 自进化」 in Chinese. Their description says what happens to a task sent with it on: the result is scored, improved and tested again, and the agent upgrades only for a higher score. It also corrects the cost, which is many times that of a normal answer, not several times. The explanation now opens on hover beside the button's visible words as well, and starts with the name where the composer is too narrow to show it.

The documentation page moves to `/rsi-loop` and tells the run in the same five steps: first try, score, improve, retest, upgrade. The plugin `evolve`, the command `/evolve` and everything stored keep their names.

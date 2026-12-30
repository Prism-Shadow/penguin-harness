# Self-Evolution Mode is now called RSI Loop

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `plugins`, `ui`, `docs`
- **PR:** [#2514](https://github.com/Prism-Shadow/penguin-harness/pull/2514)

[中文版](2026-12-25-rsi-loop-words.zh.md)

The button under the composer's text box and its plugin are named **RSI Loop**, 「RSI Loop 自进化」 in Chinese. Their description says what happens to a task sent with it on: the result is scored, improved and tested again, and the agent upgrades only for a higher score. It also corrects the cost, which is many times that of a normal answer, not several times. The button, the plugin and the documentation page say that it is best for work with many rules that comes back: support bots, small tools, settlements. Anything else gets one quick check.

The button shows its name whenever the toolbar has room for it without cutting anything else, the model's name included, instead of only from a fixed width on. Where it has no room, on a phone or beside an open panel, the button is a mark, and while it is on a chip above the text names it. Hovering the button explains it at every width.

The documentation page moves to `/rsi-loop` and tells the run in the same five steps: first try, score, improve, retest, upgrade. The plugin `evolve`, the command `/evolve` and everything stored keep their names.

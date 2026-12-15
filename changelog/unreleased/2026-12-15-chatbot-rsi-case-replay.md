# Compare Chatbot-RSI replies before and after a code change

- **Date:** 2026-12-15
- **Type:** feature
- **Scope:** `packages/landing`
- **PR:** [#2252](https://github.com/Prism-Shadow/penguin-harness/pull/2252)

[中文版](2026-12-15-chatbot-rsi-case-replay.zh.md)

Updated the English and Chinese Chatbot-RSI article with an interactive comparison of the same dialogues in rounds 34 and 35.

## From failures to fixes

Traced the five newly completed pairs to the follow-up rule and distinguished the two assigned pairs from the three replayed after the run. Showed how the controller carried a regression from round 6 into the next knowledge task in round 9.

## Reproducing the experiment

Added a breakdown of the 432 dialogues, clarified how to read the score curves and placed the full workflow and four stage prompts at the start of the methods section.

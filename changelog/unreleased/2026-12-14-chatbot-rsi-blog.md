# Replay the Chatbot-RSI experiment on the PenguinHarness blog

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `packages/landing`
- **PR:** [#2232](https://github.com/Prism-Shadow/penguin-harness/pull/2232)

[中文版](2026-12-14-chatbot-rsi-blog.zh.md)

Added a Chinese and English account of the [Chatbot-RSI experiment](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi). Six coding agents built an offline Chinese chatbot over 34 rounds. The article compared the scores used during development with the validation and test scores measured afterwards.

## Round-by-round replay

Linked the iteration diagram and both score charts across 35 checkpoints, including the baseline. The replay distinguished the candidate from the version kept for the next round. In round 6 the candidate passed four more questions overall but lost a previously correct answer, so the agents kept the earlier version.

## Interactive figures

Added eight interactive figures with links to the original charts. Readers could switch scoring metrics, compare results by task type and follow how a change in the conversation affected the chatbot’s reply.

# Optimize keeps a version only when it is better on held-back cases

- **Date:** 2027-01-02
- **Type:** feature
- **Scope:** `docs`, `rsi-workbench`
- **PR:** [#2656](https://github.com/Prism-Shadow/penguin-harness/pull/2656)

[中文版](2027-01-02-held-back-cases.zh.md)

The default optimization method of the Self-Evolution Workbench no longer judges a new version by the cases it was tuned on.

## Details

- **Held-back cases:** about half of a Benchmark's cases are held back. The agent is improved on the others, first with those cases and their right answers, then with changes of the optimizer's own. A new version is kept only when it is better on the held-back cases too; otherwise the agent is put back.
- **The report:** it gives the score on the held-back cases before and after, and how often such a lead is luck, adds that new cases usually gain less, and names what changed in the agent; or it says that no better version was found. With fewer than ten held-back answers it says that nothing was checked.
- **No baseline first:** both versions are measured in the run. Its result is listed on the Benchmark's page under **Optimizations** and is not added to the score chart. Scores earlier optimizations recorded stay there.
- **Docs:** Self-Improvement and Self-Evolution Workbench describe the new loop, with how often it is wrong for 20, 50 and 100 cases.

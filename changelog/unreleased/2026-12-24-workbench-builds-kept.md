# Apps open without being compiled again after each start

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `library/workbench`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2453](https://github.com/Prism-Shadow/penguin-harness/pull/2453), [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519)

[中文版](2026-12-24-workbench-builds-kept.zh.md)

The first time you opened an Agent after starting PenguinHarness, the server compiled all of that Agent's apps again, and nothing else got an answer meanwhile. It now loads what it compiled last time, as long as neither the app nor PenguinHarness has changed.

## Details

- The compiled files stay in the app's folder, with a stamp beside them: a hash of these files and of what they were made with (the source, this version of PenguinHarness, the interfaces and the page components the app was checked against). If anything differs, or the server ended before the app had loaded, the app is compiled and checked as before.
- An app that failed to load, and one that uses packages installed in its own folder, linked files or files outside its folder, are compiled at every start as before. So is every app you reload by hand.

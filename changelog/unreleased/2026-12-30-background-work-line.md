# Fold background work in the conversation into one line

- **Date:** 2026-12-30
- **Type:** feat
- **Scope:** `packages/ui`, `library/session`, `packages/web`
- **PR:** [#2603](https://github.com/Prism-Shadow/penguin-harness/pull/2603)

[中文版](2026-12-30-background-work-line.zh.md)

- Reports of background tasks, messages the harness injects and the steps they set off now show as one line, such as "Background work: 6 steps finished", when they follow one another and the agent wrote nothing to the user. It applies to every background subagent, background command and hook.
- The line is closed at first and opens to every row as before. The count goes up in place, and the step being worked on shows beside it. What the reader opened stays open as rows are added or older history loads.
- The agent's words, a failed or stopped run, a failed background task or subagent, an approval, an error, a memory change and a server that did not connect stay outside the line.
- A single row is not folded. The rounds of a goal are not folded either.
- A message the harness injects is now titled "Automatic instructions" instead of "Injected by the harness".
- The conversation outline leaves out background reports the agent did not answer. Turn numbers do not change.
- The chat loads the next older page by itself when the loaded part does not fill the view.
- `@prismshadow/penguin-ui` has a new `ActivityStretch` component, shown on the gallery's streaming board.

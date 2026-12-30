# Self-Evolution Mode measures texts by situations of their use

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `plugins/evolve`, `packages/docs`
- **PR:** [#2537](https://github.com/Prism-Shadow/penguin-harness/pull/2537)

[中文版](2026-12-25-rsi-situations.zh.md)

## What changed

- A text, an analysis or a plan is no longer scored in points by judges. Three subagents who see only the user's words and the Workspace write about 60 situations of its use while the first result is made, each with the one thing that is right then. Three readers who hold nothing but the result say what they would do, and five others say whether that is right. A sentence somebody calls wrong counts as wrong only when a second look by three more upholds it.
- When the first result handles 90 of 100 situations or more, no second version is made. Two readers look for statements that are false or that the user ruled out, and those alone are corrected. The report lists every situation the result did not handle, with the wording before and after where something was put right, and otherwise with the reason why it was left.
- Otherwise one subagent works the result over thoroughly, with the situations that went wrong in hand. Whether that is a gain is decided on about 80 new situations by four other authors, which nobody who works on the result sees. The second version has to handle at least five more than it loses, and win at least twice as many. Anything less is a tie, and the first result stands.
- Two readers can refuse a gain, and not grant one: for a statement that is false, for something the user ruled out, for a wish about the form that both find kept less well than in the first result, or for another conclusion than the one two others worked out beforehand. A single place is corrected and looked at again before the gain counts.
- The card and the messages give the number of situations each version handles, such as 58 and 73 of 80, and no points. The table at the start says how the result will be tested.
- **Keep improving** makes one more second version of a text and holds it against the same situations, which its author still does not see.
- **Add a situation** takes the place of **Add to the standard** in the report on a text: the task is done again, and the result is tried in the situation the user names, too.
- Programs are measured as before, by tests that are run. A program for which no tests can be agreed on, and a run on a text that had already begun, are still scored by judges. Reports with points stay as they are.
- A lesson is still tried on another task by two judges, in points.
- The plugin's description and the docs page say what the mode is for: work with many rules that comes back, such as support bots, small tools and settlements. Anything else gets one quick check.

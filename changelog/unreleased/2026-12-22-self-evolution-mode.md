# Self-Evolution Mode

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `plugins`, `core`, `web`, `ui`, `docs`
- **PR:** [#2350](https://github.com/Prism-Shadow/penguin-harness/pull/2350)

[中文版](2026-12-22-self-evolution-mode.zh.md)

Added **Self-Evolution Mode**, a button under the composer's text box. A task sent with it on is done by background subagents, scored against a standard fixed beforehand, turned into one lesson and done again with that lesson. The Agent goes up one version only when two judges who do not know which version is which both score the new one higher; otherwise nothing about it changes. The conversation stays free while a run works.

- The report shows the points per criterion and version, says what was tested, and offers to undo the upgrade or to add what the standard missed. Undo names its upgrade, works with the mode off, and is refused once a newer version is in use.
- A reviewer and a judge write down the correct result and its source before they get an answer. A figure the user did not give is refused in the standard, two reviewers score the first answer and a third settles what they disagree on, and what nobody could check earns no points and is named.
- A result that can be run is measured: two authors who see only the task write trials, a second person confirms every expected value, and every version runs the same frozen set. The points are the share of trials passed, and the report gives the count.
- An accepted version keeps its task, standard, check task and report beside its snapshot. A later run that changes the same Skill has to pass that check task again.
- The built-in plugin `evolve` is installed on every new Agent. An existing Agent installs it from the composer's **+** menu or the plugin library.
- A plugin card with `composerMode` can set `composerButton` to show its switch as a button under the text box.
- The focus ring of the controls in the composer's toolbar is no longer cut off.

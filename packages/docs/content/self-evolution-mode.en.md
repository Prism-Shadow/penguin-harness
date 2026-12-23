---
title: Self-Evolution Mode
description: Give an agent a real task and let it learn from the result. Subagents do the work, score it, write down what went wrong and do it again; the agent goes up one version only when blind judges score the new one higher.
---

With Self-Evolution Mode on, a task is also a test. Background subagents do the task, score the result, turn the causes of lost points into one lesson and do the task again with that lesson. The agent keeps the lesson, and goes up one version, only when two judges who do not know which version is which both score the new one higher. Otherwise nothing about the agent changes.

A run takes several times as long as a normal answer and can cost ten to twenty times as much: up to 21 subagents work on it, and a task that needs much research can take half an hour or more. You can keep talking in the same conversation while it works.

- To start a run, see [Run a task](#run-a-task).
- To see what happens and in which order, see [What a run does](#what-a-run-does).
- To read the result, see [The report](#the-report).
- To take an upgrade back, see [Undo an upgrade](#undo-an-upgrade).

## Run a task

**Before you begin**

- The agent has the `evolve` plugin installed. A new agent gets it by default; an existing one installs it from the composer's `+` menu or the plugin library.
- The conversation can write to the agent's own directory. With the Agent Sandbox set to **Workspace**, a run cannot save a lesson, and the agent says so before it starts.

1. In the composer, turn on **Self-Evolution Mode**, the button under the text box, or type `/evolve`.
2. Send the task. If you have rules for judging the result, put them in the message: they come first.

The agent decides whether the message is a task. A greeting or a question about the conversation gets a normal answer and starts nothing.

## What a run does

1. **Standard.** The agent writes 3 to 6 criteria worth 100 points before anyone has seen an answer. The standard is then frozen and shown to you. A criterion says what has to be right, not which result is expected: a figure you did not give yourself is refused. Beside each one stands how it is meant to be scored: by tests, where the result can be run, or by judges.
2. **First version.** A subagent does the task. Two reviewers each work out the correct result from sources they open, and only then get the answer to score it and name the causes of lost points. A third settles what they disagree on. When the answer has full marks after that, the run ends here.
3. **Lesson.** Another subagent writes one general method from those causes, as a Skill or a paragraph for `AGENTS.md`. A lesson that repeats the figures of your case is refused.
4. **Second version.** New subagents do your task from the start with the lesson, twice. The current version does it twice as well. Both versions also do another task of the same kind.
5. **Verdict.** Two judges score all answers without knowing where they come from. The new version is accepted when both judges put its weaker try above the old version's better one, and neither puts it lower on the other task. If it is not, a second lesson is tried, unless the current version already has full marks, and then the run ends.

A script, not a model, decides which step is next, does the arithmetic and writes to the agent.

While it works, you see the standard, one line when a new step begins, and the result at the end. A script writes them into the conversation, so the agent neither rewords nor repeats them. Between steps nothing is said; the agent panel shows which subagents are at work.

### Results that can be run

A program, a function or a query is measured, not judged. While the first version is being written, two subagents who see only your task write trials: an input, and what must come out. Another one works out every expected value again, and only trials on which two people agree are used. Every version then runs the same set, and the points are the share of trials passed. The report shows how many, for example 14 of 16. The commands run through the agent's normal command tool, under your permission and sandbox settings.

## The report

| Result | Meaning |
| --- | --- |
| Improved | The agent went from version N to N+1. The lesson is saved, and the previous version is kept as a snapshot. |
| Kept | The reviewers took no points off the first answer. Nothing was changed. This is not proof that the answer is correct. |
| Rolled back | The new version was not better. Nothing about the agent was changed. |

Which answer you get depends on how it was scored:

- **Measured by trials**: the try that passed the most, whichever version made it. On a tie, the one of the version you have. When it comes from a version that was turned down, the report says so, and why the agent itself stays as it was.
- **Scored by judges**: the answer of the version the agent ends up at. After a rollback that is the old one.

The card shows the points per criterion and version, each cause of lost points once, and why an attempt was not adopted. Above it, below the outcome, the report says how far to trust them. When no test could be run, the points are the opinion of reviewers or judges, however high they are: check the key conclusion yourself. When only part was run, it names both parts. Something nobody found a source or ran a test for earns no points and is marked on the card. **Add to the standard** starts the next message for you: say what was missing, and the same task is judged again with your rule as a mandatory criterion.

A new version applies to new conversations at once, and to the current one after its context is next compacted.

## Undo an upgrade

Select **Undo this upgrade** in the report and send the message. This also works later, and with the mode off. The lesson is removed and the version goes back. If the agent has moved on to a newer version since, nothing is undone and the agent says why; take the newer upgrade back first. A file you have edited since stays as it is, and the agent tells you which.

## Limits

- One run at a time per agent. A second conversation is told that the agent is busy.
- Stopping the conversation while it works on the run ends the run. The agent stays as it was.
- Files the winning answer comes with are copied into the Workspace; a file you changed during the run is not overwritten.

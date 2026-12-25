---
title: RSI Loop
description: RSI Loop is how an agent improves itself on real work: its result is scored, improved and tested again. The agent upgrades only if the new result does better; if not, it stays as it was.
---

RSI Loop is how an agent improves itself on real work. RSI stands for recursive self-improvement. With RSI Loop on, the agent does not stop at its first result. Background subagents score that result, improve it round by round, and hand you the better one once two judges who had no part in the work confirm the gain. What made it better is then written down as a lesson and tried on another task of the same kind. If it does no harm there, the agent keeps it and goes up one version.

A run takes much longer than a normal answer and costs many times as much: 15 to 25 subagents work on it, and it may take more than half an hour. It aims to be done within an hour: no new round starts when the time left would not do for the round and everything that follows it. You can keep talking in the same conversation while it works.

- To start a run, see [Run a task](#run-a-task).
- To see what happens and in which order, see [What a run does](#what-a-run-does).
- To read the result, see [The report](#the-report).
- To take an upgrade back, see [Undo an upgrade](#undo-an-upgrade).

## Run a task

**Before you begin**

- The agent has the `evolve` plugin installed. A new agent gets it by default; an existing one installs it from the composer's `+` menu or the plugin library.
- The conversation can write to the agent's own directory. With the Agent Sandbox set to **Workspace**, a run cannot save a lesson, and the agent says so before it starts.

1. In the composer, turn on **RSI Loop**, the button under the text box, or type `/evolve`.
2. Send the task. If you have rules for judging the result, put them in the message: they come first.

The agent decides whether the message is a task. A greeting or a question about the conversation gets a normal answer and starts nothing.

## What a run does

1. **First try.** The agent writes 4 to 6 criteria worth 100 points before anyone has seen a result. Half of the points are for what has to be right, the other half for what an expert would hand over on top of that. The standard is then frozen and shown to you. It never names the result it expects: a figure you did not give yourself is refused. A subagent then does the task the way the agent does it today, with RSI Loop off. You see this result as soon as it is there, usually after a few minutes. Meanwhile, two others who see only your words work out the conclusion any correct result must reach, or write trials for it. A third settles what they disagree on.
2. **Score.** Two reviewers score the first result and name the causes of lost points. A result that is right but was done quickly usually ends up between 50 and 80 points. A result with the wrong conclusion loses that whole criterion.
3. **Improve.** A subagent improves the best result so far, starting with the most expensive cause, and a judge scores it. The first round goes straight to the two judges of the next step. A round that brings nothing is followed by another way of working. No subagent that improves a result is told the conclusion or the trials. Judges take points off for what you could do without, so a longer answer is not a better one. A fact that comes in, such as a rule, a date or a name, needs a source, or the answer says that it is open.
4. **Retest.** Two fresh judges compare the first result with all the rounds without knowing which is which. The gain counts only when both score the improved result higher and would rather hand it over. You get the better result at that moment. What made it better becomes one general method, and new subagents try it on another task of the same kind, twice with it and twice without. This work starts together with the judges' and is thrown away when they refuse the gain.
5. **Upgrade.** When the results on the other task are no worse with the method, the agent keeps it as a lesson, a Skill or a paragraph in `AGENTS.md`, and goes up one version. If a check fails, the agent stays as it was.

A few rules hold for the retest:

- A run has a gain confirmed three times at most, never twice for the same result, and the report lists every time when one was refused.
- After a first round that gained little, the run goes on from there, and that gain counts at the end if nothing better is found.
- In a text, a sentence both judges find false is corrected in that place alone and checked by another reader before the gain counts. When only one judge finds it false, a third reader decides.
- A lesson that only makes the answers much longer is written once more, and dropped if that happens again.

When your first result has next to nothing to improve, the run goes on with a harder task of the same kind, and the report says so.

A script, not a model, decides which step is next, does the arithmetic and writes to the agent. The agent tells you when the run starts, shows you the first result, tells you of every new score, hands over the better result, and says at the end whether it went up a version. The script compares the figures in the last two messages with its own and has the agent correct it once if they differ.

### Results that can be run

A program, a function or a query is measured, not judged. Subagents who see only your task write trials: an input, and what must come out. Another one works out every expected value again, and only trials on which two people agree are used.

The task is done four times at once. About 35 open trials choose the best of the four, and that one is improved with them in hand. All four also run on about 100 further inputs. Where the chosen one does not print the numbers the others print, somebody else works out what is right from your words, without knowing which version printed what, and those inputs are added to the open trials. A value that no version printed needs a third person who arrives at it too. How many versions agree decides nothing. The improved result goes back to its author as long as an open trial fails, unless somebody else agrees that the trial is wrong. It also goes back when it gets fewer of about 50 further trials right than its starting point; its author learns that number and never sees those inputs. A limit on the number of lines is not met by packing: a result goes back when its longest line grew beyond both 160 characters and the longest line of its starting point, or when it has more lines over 160 characters than that. About 60 further trials decide whether that is a gain: they come from other authors, and whoever improves the result never sees them. The better result has to get at least three more right that the first got wrong than the other way round, and at least twice as many. A script checks that the trials of a set are not all put in the same way. The points are the share of trials passed, and the report gives the numbers. They hold for these new test inputs, not for every input there may be.

The judges who confirm a gain see how many trials each answer passed. They can refuse a gain, but not grant one the trials do not show. The commands run through the agent's normal command tool, under your permission and sandbox settings.

## The report

The report comes in two messages. The first has the better result as soon as its gain is confirmed: the gain, what your question comes to in your own terms, and a card with the scores and what changed, at most three points, each before → after. The second says whether the agent went up a version, and why not if it did not. You can write to the agent in between or close the conversation; whatever you have not seen yet comes with the next message.

When no gain was confirmed, there is one message with everything. If you stop a run after the gain, you keep the better result and the agent stays at its version.

| Result | Meaning |
| --- | --- |
| Upgraded | You get the better result, and the agent went from version N to N+1. The lesson is saved, and the previous version is kept as a snapshot. |
| Better result | You get the better result, and the agent stays at its version: the lesson did not help on the other task, or you stopped the run before that was tried. |
| No upgrade | No gain was confirmed. You get the best result there is, and the agent stays at its version. |
| Nothing to improve | Neither your task nor harder ones of the same kind left anything to improve. Nothing was changed. |

The card shows the points per criterion for the first result and for every round, including those that brought nothing. For a result that can be run, what got better is counted from the test inputs nobody had seen, such as "In the 15 test inputs where something said before is changed or completed: 7 right → 14 right", and a cause of lost points comes with the number of test inputs that show it. What a judge found wrong is not repeated. **How this was checked** below the card says where the points come from: which were measured by running the result, and which are the judges' opinion. When the main point could not be settled from your words, or the result does not have it right, a sentence above the card says so.

- **Keep improving** appears when no gain was confirmed. The run goes on from the best result, with the same standard and up to three more confirmations. The report then says at which check in all the gain was confirmed.
- **Add to the standard** starts the next message for you: say what was missing, and the task is judged again with your rule as a mandatory criterion.

A new version applies to new conversations at once, and to the current one after its context is next compacted.

## Undo an upgrade

Select **Undo this upgrade** in the report and send the message. This also works later, and with RSI Loop off. The lesson is removed and the version goes back. If the agent has moved on to a newer version since, nothing is undone and the agent says why; take the newer upgrade back first. A file you have edited since stays as it is, and the agent tells you which.

## Limits

- A run takes up to an hour and 2 million new tokens (cache writes plus output), or 3.4 million for a result that can be run. The share for the lesson and its trial is kept from the start: a further round begins only when all of it still fits.
- One run at a time per agent. A second conversation is told that the agent is busy.
- Stopping the conversation while it works on the run ends the run. The agent stays as it was.
- Files the delivered result comes with are copied into the Workspace; a file you changed during the run is not overwritten.

## RSI Loop and the workbench

RSI Loop improves an agent on one task you send in a conversation. The [Self-Evolution Workbench](/self-evolution-workbench) does it on a Benchmark.

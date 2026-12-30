---
title: Self-Evolution Mode
description: Best for work with many rules that comes back. Subagents try the result out, improve it, and count on new situations whether that helped; the agent goes up one version only if what worked also helps on a similar task. Anything else gets one quick check.
---

Best for work with many rules that comes back: support bots, small tools, settlements. Anything else gets one quick check.

On work of that kind, the agent does not stop at its first result. Background subagents try that result out, improve it, and hand you the better one once a comparison nobody could prepare for shows that it is better. What made it better is then written down as a lesson and tried on another task of the same kind. If the results are clearly better with it there, the agent keeps it and goes up one version.

A run takes much longer than a normal answer and costs many times as much: about 15 to 50 subagents work on it, most of them on a small part, often for half an hour or more. It aims to be done within an hour: no new round starts when the time left would not do for the round and everything that follows it. You can keep talking in the same conversation while it works.

A quick check is not a run. The agent corrects what is definitely wrong, or tells you that the result is good. There is no score and no upgrade.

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

1. **Plan.** Before anyone has seen a result, the agent shows you how it will be tested. A text, an analysis or a plan is tried in situations of its use. A program is run, see [Results that can be run](#results-that-can-be-run); for it the agent writes 4 to 6 criteria worth 100 points, half of them for what has to be right. The criteria are frozen and never name the result they expect: a figure you did not give yourself is refused. What you asked of the form, such as the length, the language or the tone, is taken down with the plan in your own words and [comes before every gain](#what-you-ask-of-the-form).
2. **First result.** A subagent does the task the way the agent does it with the mode off. You see this result as soon as it is there, usually after a few minutes, and its files are in your Workspace at once, marked as unchecked. The final files replace them, except those you have changed. If a file of that name is there already, all of them come with the final result. Meanwhile, three others who see only your words and the Workspace write about 60 situations: what happens to somebody who holds the result, and the one thing that is right for him to do or know then. When the task has a conclusion that can be right or wrong, two more work it out, and a third settles what they disagree on.
3. **First count.** Three readers who hold nothing but the result say what they would do in each situation. Five others say whether that is right; what they call wrong is looked at again by three more, and counts as wrong only when that holds. You are told how many situations the result handles, and where it does not. When it handles 90 of 100 or more, the run makes no second version: it only looks for statements that are wrong, corrects them and ends.
4. **Second version.** Otherwise one subagent works the result over thoroughly, with the situations that went wrong in hand, and looks in the whole result for more of the same kind. A fact that comes in, such as a rule, a date or a name, needs a source, or the answer says that it is open. Meanwhile, four further authors write about 80 new situations. Nobody who works on the result sees any of them, and one that nearly repeats an earlier one is left out.
5. **Confirmation.** The first result and the second version are tried in the new situations in the same way, and those who say what is right do not know which of the two a sentence comes from. The second version is better when it handles at least 5 situations more than it loses, and wins at least twice as many as it loses. A smaller lead also comes about when a text is only put into other words, so it counts as a tie and your first result stands. Two others then read the results as a whole, for statements that are false and for what you ruled out. They cannot grant a gain; they can only refuse one: such a place is corrected alone and checked by another reader before the gain counts. You get the better result at that moment, while the lesson is still being tried.
6. **Lesson.** The difference between the two results becomes one general method, saved as a Skill or a paragraph in `AGENTS.md`. Somebody who gets only the lesson and another task of the same kind names the steps he could not carry out, and its author mends them once. New subagents then do that task, four times with the lesson and four times without, and judges score all of them in points without knowing which is which. The agent keeps the lesson only when the results with it are at least 5 points better on average; otherwise you still get the better result, and the agent tells you why it stays at its version. A lesson that only makes the answers much longer is written once more, and dropped if that happens again.

A program whose first result has next to nothing to improve is followed by a harder task of the same kind, and the report says so. A program for which no tests can be agreed on is scored by judges.

A script, not a model, decides which step is next, does the arithmetic and writes to the agent. The agent tells you when the run starts, shows you the first result, tells you what every count or score came to, hands over the better result, and says at the end whether it went up a version. The script compares the figures in the last two messages with its own and has the agent correct it once if they differ.

The subagents work in a copy of your Workspace as it was when the run started, so whoever works out the correct result cannot come across the first one. A Workspace of more than 5,000 files or 200 MB is not copied; the files of the results then come at the end of the run.

A run does not hang. A subagent that gives no sign of life for ten minutes is replaced, and a run in which nobody has been at work for five minutes ends by itself. When the model cannot be reached it waits fifteen minutes, and goes on where it stood as soon as the model answers. If a run ends early, you read why it ended, that the first result stands, where its files are, and how to go on. If a better result was confirmed by then, you keep it.

### What you ask of the form

The better result may not keep a wish of yours less well than the first one, however much it gains. What can be counted, such as lines or words, a script counts: the number you gave holds, and where you gave none ("keep it short"), a better result may be a tenth longer than the first at most. Everything else, such as the tone, the two judges or readers who can refuse a gain compare without knowing which result is which. When both find a wish kept less well, the gain does not count.

### Results that can be run

A program, a function or a query is measured, not judged. Subagents who see only your task write trials: an input, and what must come out. Another one works out every expected value again, and only trials on which two people agree are used.

The task is done four times at once. About 35 open trials choose the best of the four, and that one is improved with them in hand. All four also run on about 100 further inputs. Where the chosen one does not print the numbers the others print, somebody else works out what is right from your words, without knowing which version printed what, and those inputs are added to the open trials. The ones on which it differs from your first result come before all others: what that one gets right has to stay right. A value that no version printed needs a third person who arrives at it too. How many versions agree decides nothing. The improved result goes back to its author as long as an open trial fails, unless somebody else agrees that the trial is wrong. It also goes back when it gets fewer of about 50 further trials right than its starting point; its author learns that number and does not see those inputs, except the ones your first result gets right and the new one does not. A limit on the number of lines is not met by packing: a result goes back when its longest line grew beyond both 160 characters and the longest line of its starting point, or when it has more lines over 160 characters than that. About 60 further trials decide whether that is a gain: they come from other authors, and whoever improves the result never sees them. The better result has to get at least three more right that the first got wrong than the other way round, and at least twice as many. A script checks that the trials of a set are not all put in the same way. The points are the share of trials passed, and the report gives the numbers. They hold for these new test inputs, not for every input there may be.

The judges who confirm a gain see how many trials each answer passed. They can refuse a gain, but not grant one the trials do not show. The commands run through the agent's normal command tool, under your permission and sandbox settings.

## The report

The report comes in two messages. The first has the better result as soon as its gain is confirmed: the gain, what your question comes to in your own terms, and a card with the figures and what changed, at most three points, each before → after. The second says whether the agent went up a version, and why not if it did not. You can write to the agent in between or close the conversation; whatever you have not seen yet comes with the next message.

When no gain was confirmed, there is one message with everything. If you stop a run after the gain, you keep the better result and the agent stays at its version. The same holds when the run itself fails; the message then says so.

| Result      | Meaning                                                                                                                                                                                                                                |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Improved    | You get the better result, and the agent went from version N to N+1. The lesson is saved, and the previous version is kept as a snapshot.                                                                                              |
| Rolled back | The agent stays at its version. Either no gain was confirmed, and you get the best result there is; or the result is better but the lesson did not bring enough on the other task, and you still get the better result. The report says which. |
| Kept        | Your result was good already: it handled 90 of 100 situations or more, or, for a program, neither your task nor harder ones left anything to improve. The agent stays at its version. A statement that was found to be wrong has been corrected.                          |

For a text, the card shows how many of the new situations each version handles, for example 29 and 35 of 40. These figures hold for the situations that were tried, and are no promise for every other one. For a program it shows the points per criterion for the first result and for every round, including those that brought nothing; what got better is counted from the test inputs nobody had seen, such as "In the 15 test inputs where something said before is changed or completed: 7 right → 14 right", and a cause of lost points comes with the number of test inputs that show it and how many of them come out right now. Other wordings of the same thing can still fail. When a text was good already, the card lists each situation it did not handle: with the wording before and after where a false statement was put right, and otherwise with the reason why nothing was changed. **How this was checked** below the card says where the figures come from. When the main point could not be settled from your words, or the result does not have it right, a sentence above the card says so.

- **Keep improving** appears when no gain was confirmed. For a text, one more second version is made and held against the same new situations, which its author still does not see. For a program, the run goes on from the best result, with the same standard and up to three more confirmations.
- **Add to the standard** starts the next message for you: say what was missing, and the task is done again with your words added to it. For a text the button is **Add a situation**: say what happens to somebody who holds the result, and the task is done again with that situation among those it is tried in.

A new version applies to new conversations at once, and to the current one after its context is next compacted.

## Undo an upgrade

Select **Undo this upgrade** in the report and send the message. This also works later, and with the mode off. The lesson is removed and the version goes back. If the agent has moved on to a newer version since, nothing is undone and the agent says why; take the newer upgrade back first. A file you have edited since stays as it is, and the agent tells you which.

## Limits

- A run takes up to an hour and 2.4 million new tokens (cache writes plus output), or 4 million for a result that can be run. The share for the lesson and its trial is kept from the start: a further round begins only when all of it still fits.
- One run at a time per agent. A second conversation is told that the agent is busy.
- Stopping the conversation while it works on the run ends the run. The agent stays as it was.
- Files the delivered result comes with are copied into the Workspace; a file you changed during the run is not overwritten.
- The trial of a lesson is a small sample: one that is of no use still passes in about one of five cases, and one that is worth 10 points is turned down in about one of five.

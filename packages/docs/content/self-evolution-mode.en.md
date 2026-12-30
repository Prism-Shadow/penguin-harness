---
title: Self-Evolution Mode
description: Give an agent a real task and get a better result than its first one. Subagents score the result and improve it until fresh judges confirm the gain; what worked becomes a lesson, and the agent goes up one version.
---

With Self-Evolution Mode on, the agent does not stop at its first result. Background subagents score that result, improve it round by round, and hand you the better one once two judges who had no part in the work confirm the gain. What made it better is then written down as a lesson and tried on another task of the same kind. If the results are clearly better with it there, the agent keeps it and goes up one version.

A run takes much longer than a normal answer and costs many times as much: 20 to 50 subagents work on it, for half an hour or more. It aims to be done within an hour: no new round starts when the time left would not do for the round and everything that follows it. You can keep talking in the same conversation while it works.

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

1. **Standard.** The agent writes 4 to 6 criteria worth 100 points before anyone has seen a result. Half of the points are for what has to be right, the other half for what an expert would hand over on top of that. The standard is then frozen and shown to you. It never names the result it expects: a figure you did not give yourself is refused. What you asked of the form, such as the length, the language or the tone, is taken down with it in your own words and [comes before every gain](#what-you-ask-of-the-form).
2. **First result.** A subagent does the task the way the agent does it with the mode off. You see this result as soon as it is there, usually after a few minutes, and its files are in your Workspace at once, marked as unchecked. The final files replace them, except those you have changed. If a file of that name is there already, all of them come with the final result. Meanwhile, two others who see only your words work out the conclusion any correct result must reach, or write trials for it. A third settles what they disagree on.
3. **Score.** Two reviewers score the first result and name the causes of lost points. A result that is right but was done quickly usually ends up between 50 and 80 points. A result with the wrong conclusion loses that whole criterion.
4. **Rounds.** A subagent improves the best result so far, starting with the most expensive cause, and a judge scores it. The first round goes straight to the two judges of the next step. A round that brings nothing is followed by another way of working. No subagent that improves a result is told the conclusion or the trials. Judges take points off for what you could do without, so a longer answer is not a better one. A fact that comes in, such as a rule, a date or a name, needs a source, or the answer says that it is open. A run has a gain confirmed three times at most, never twice for the same result, and the report lists every time when one was refused.
5. **Confirmation.** Two fresh judges compare the first result with all the rounds without knowing which is which. The gain counts only when both score the improved result higher and would rather hand it over. After a first round that gained little, the run goes on from there, and that gain counts at the end if nothing better is found. In a text, a sentence both judges find false is corrected in that place alone and checked by another reader before the gain counts; when only one judge finds it false, a third reader decides. You get the better result at that moment, while the lesson is still being tried.
6. **Lesson.** The difference between the two results becomes one general method, saved as a Skill or a paragraph in `AGENTS.md`. Somebody who gets only the lesson and another task of the same kind names the steps he could not carry out, and its author mends them once. New subagents then do that task, four times with the lesson and four times without. The agent keeps the lesson only when the results with it are at least 5 points better on average; otherwise you still get the better result, and the agent tells you why it stays at its version. A lesson that only makes the answers much longer is written once more, and dropped if that happens again. This work starts together with the confirmation, and is thrown away when the gain is refused.

   For a program, the agent keeps more than a method: the Skill then holds your request, the confirmed program, about 20 of its tests, and a page that says when to start from them and which test inputs the program still gets wrong. The rules and figures of your task stay in it. Names, contact data, keys, account numbers, internal addresses and paths are replaced; if the program no longer passes its tests then, the Skill is not kept. The report says where it is. Look it through before you give the agent to somebody else; you can delete it in the agent's settings.

When your first result has next to nothing to improve, the run goes on with a harder task of the same kind, and the report says so.

A script, not a model, decides which step is next, does the arithmetic and writes to the agent. The agent tells you when the run starts, shows you the first result, tells you of every new score, hands over the better result, and says at the end whether it went up a version. The script compares the figures in the last two messages with its own and has the agent correct it once if they differ.

The subagents work in a copy of your Workspace as it was when the run started, so whoever works out the correct result cannot come across the first one. A Workspace of more than 5,000 files or 200 MB is not copied; the files of the results then come at the end of the run.

A run does not hang. A subagent that gives no sign of life for ten minutes is replaced, and a run in which nobody has been at work for five minutes ends by itself. When the model cannot be reached it waits fifteen minutes, and goes on where it stood as soon as the model answers. If a run ends early, you read why it ended, that the first result stands, where its files are, and how to go on. If a better result was confirmed by then, you keep it.

### What you ask of the form

The better result may not keep a wish of yours less well than the first one, however much it gains. What can be counted, such as lines or words, a script counts: the number you gave holds, and where you gave none ("keep it short"), a better result may be a quarter longer than the first at most. Everything else, such as the tone, the two judges who confirm a gain compare without knowing which result is which. When both find a wish kept less well, the gain does not count.

Length is counted in characters without white space, comments included, so taking out blank lines makes nothing shorter. A limit in lines means lines as they are usually written: with "at most 200 lines", the result may have 200 of them, and no more characters than 200 lines like those of the first result. Where you asked for something short and the better result is more than a tenth longer, the report says by how much. If a version was sent back for its length and no gain was confirmed in the end, it says that too. Where you asked for nothing of the kind, nothing is refused for its length.

The upgrade has to keep it, too. Where you asked for a short program and those written with the Skill for another task are on average more than a quarter longer than those written without it, the version stays as it is. A limit you gave, such as "at most 200 lines", holds for each of them when that task sets it as well. The report says when the length was the reason. The Skill's page names your limit; where you only asked for something short, it names a number of characters, with roughly how many lines that is, worked out from the programs written without the Skill.

### Results that can be run

A program, a function or a query is measured, not judged. Subagents who see only your task write trials: an input, and what must come out. Another one works out every expected value again, and only trials on which two people agree are used.

The task is done four times at once. About 35 open trials choose the best of the four, and that one is improved with them in hand. All four also run on about 100 further inputs. Where the chosen one does not print the numbers the others print, somebody else works out what is right from your words, without knowing which version printed what, and those inputs are added to the open trials. The ones on which it differs from your first result come before all others: what that one gets right has to stay right. A value that no version printed needs a third person who arrives at it too. How many versions agree decides nothing. The improved result goes back to its author as long as an open trial fails, unless somebody else agrees that the trial is wrong. It also goes back when it gets fewer of about 50 further trials right than its starting point; its author learns that number and does not see those inputs, except the ones your first result gets right and the new one does not. A limit on the number of lines is not met by packing: a result goes back when its longest line grew beyond both 160 characters and the longest line of its starting point, or when it has more lines over 160 characters than that. About 60 further trials decide whether that is a gain: they come from other authors, and whoever improves the result never sees them. The better result has to get at least three more right that the first got wrong than the other way round, and at least twice as many. A script checks that the trials of a set are not all put in the same way. The points are the share of trials passed, and the report gives the numbers. They hold for these new test inputs, not for every input there may be.

The judges who confirm a gain see how many trials each answer passed. They can refuse a gain, but not grant one the trials do not show. The commands run through the agent's normal command tool, under your permission and sandbox settings.

## The report

The report comes in two messages. The first has the better result as soon as its gain is confirmed: the gain, what your question comes to in your own terms, and a card with the scores and what changed, at most three points, each before → after. The second says whether the agent went up a version, and why not if it did not. You can write to the agent in between or close the conversation; whatever you have not seen yet comes with the next message.

When no gain was confirmed, there is one message with everything. If you stop a run after the gain, you keep the better result and the agent stays at its version. The same holds when the run itself fails; the message then says so.

| Result      | Meaning                                                                                                                                                                                                                                |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Improved    | You get the better result, and the agent went from version N to N+1. The lesson is saved, and the previous version is kept as a snapshot.                                                                                              |
| Rolled back | The agent stays at its version. Either no gain was confirmed, and you get the best result there is; or the result is better but the lesson did not bring enough on the other task, and you still get the better result. The report says which. |
| Kept        | Neither your task nor harder ones of the same kind left anything to improve. Nothing was changed.                                                                                                                                      |

The card shows the points per criterion for the first result and for every round, including those that brought nothing. For a result that can be run, what got better is counted from the test inputs nobody had seen, such as "In the 15 test inputs where something said before is changed or completed: 7 right → 14 right", and a cause of lost points comes with the number of test inputs that show it and how many of them come out right now. Other wordings of the same thing can still fail. What a judge found wrong is not repeated. **How this was checked** below the card says where the points come from: which were measured by running the result, and which are the judges' opinion. When the main point could not be settled from your words, or the result does not have it right, a sentence above the card says so.

- **Keep improving** appears when no gain was confirmed. The run goes on from the best result, with the same standard and up to three more confirmations. The report then says at which check in all the gain was confirmed.
- **Add to the standard** starts the next message for you: say what was missing, and the task is judged again with your rule as a mandatory criterion.

A new version applies to new conversations at once, and to the current one after its context is next compacted.

## Undo an upgrade

Select **Undo this upgrade** in the report and send the message. This also works later, and with the mode off. The lesson is removed and the version goes back. If the agent has moved on to a newer version since, nothing is undone and the agent says why; take the newer upgrade back first. A file you have edited since stays as it is, and the agent tells you which.

## Limits

- A run takes up to an hour and 2.4 million new tokens (cache writes plus output), or 4 million for a result that can be run. The share for the lesson and its trial is kept from the start: a further round begins only when all of it still fits.
- One run at a time per agent. A second conversation is told that the agent is busy.
- Stopping the conversation while it works on the run ends the run. The agent stays as it was.
- Files the delivered result comes with are copied into the Workspace; a file you changed during the run is not overwritten.
- The trial of a lesson is a small sample: one that is of no use still passes in about one of five cases, and one that is worth 10 points is turned down in about one of five.

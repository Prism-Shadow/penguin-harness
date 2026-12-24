# Self-Evolution Mode

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `plugins`, `core`, `web`, `ui`, `docs`
- **PR:** [#2350](https://github.com/Prism-Shadow/penguin-harness/pull/2350)

[中文版](2026-12-22-self-evolution-mode.zh.md)

Added **Self-Evolution Mode**, a button under the composer's text box. The result of a task sent with it on is scored against a standard fixed beforehand and improved by background subagents until two judges who had no part in the work confirm the gain. What made it better becomes a lesson, and the Agent goes up one version when that lesson does no harm on another task of the same kind. The conversation stays free while a run works.

- The first result is what the Agent delivers with the mode off: the subagent gets the user's own words as its message. It is shown as soon as it is there. Half of the points are for what has to be right, 70 of 100 where running the result shows it, and the rest for what an expert would hand over on top, so a result that is merely correct leaves room.
- Two subagents who see only the user's words work out the conclusion a correct result must reach, and a third settles where they differ. A result with another conclusion loses that whole criterion.
- A result that can be run is measured by trials that are written from the task alone and worked out again by somebody else. The task is done four times at once, about 35 open trials choose the best result, and it is improved with them in hand. About 60 sealed trials by four other authors then decide: the improved result has to win at least three more than it loses, and at least twice as many. Used ones become open, and another round is held against new ones.
- The script checks the trials before they count. Every author writes the input of another kind of person, and at least a quarter each has several things in one go, something corrected later, or a limit just reached. A set in which too many inputs are put alike goes back once and is then written by somebody else; a sealed trial that nearly repeats an open one is left out.
- What the user could do without costs points, and an improved answer much longer than the first has to account for every new passage. A fact it adds, a date or a name included, needs a source, and the steps to the main figure may not get lost. A wrong statement costs its criterion, or a single level where the main conclusion is wrong as well and has lost its criteria already.
- A run may have a gain confirmed three times at most, never twice for the same result. Every time stands in its record, and in the report once one was refused.
- Every round is a point in the chart, also one that brought nothing; the next one then goes about it in another way. A run starts no new round that would not fit into an hour together with the trial of its lesson. The best result is handed over in any case, and **Keep improving** goes on from there.
- The better result is handed over as soon as its gain is confirmed; a second message says whether the Agent went up a version. Neither gets lost when the user writes in between, closes the conversation or stops the run.
- Stopping one or all of a run's subagents by hand ends the run at any point: the Agent keeps its version, and one sentence hands over the best result so far. **Keep improving** goes on from there.
- The lesson is written and tried while the gain is being confirmed, and thrown away with a refused one. One that only makes the answers to another task much longer is written once more, and not kept when that happens again.
- The judges who confirm a gain see how many trials each answer passed. Between two programs they can refuse a gain for what no trial shows, but not grant one the trials do not. The report says how many new test inputs were won and lost, and that this is no promise for every other input.
- An improved result goes back to its author when its files are unchanged, when it fails an open trial the first result passes, or while any open trial fails. An author can object to a trial with a reason; somebody else then decides. What comes back unchanged is not put to the judges, and the sealed trials stay sealed.
- All four results also run on about 100 further inputs. Where the best one does not print the numbers the others print, somebody who does not know which result printed what works out what is right from the words of the task, and those inputs become open trials. A value no result printed joins them only when a third arrives at it too, from the input alone. They count in no score, and the authors of the sealed trials see none of them.
- Three more subagents write about 50 trials that whoever improves the result is never shown. The check tells how many come out right, and work that gets fewer than its starting point goes back. The improved result is mended in small steps and not written anew.
- A limit on the number of lines is not met by packing: a program whose longest line grew beyond both 160 characters and the longest line it started from goes back to its author.
- Where nothing can be run, the first round goes straight to the two judges who confirm a gain. When both find it better, but by little, the run goes on from it, and that gain counts at the end if nothing better comes.
- The first score no longer waits for the other three results. Whoever does the task works in a folder of its own, apart from the run.
- At the end of a run, subagents that only wait go home before the last message, so that no further turn opens behind it.
- Asking to stop in plain words ends a run, also with the mode off: the Agent says that it has stopped, and its next message hands over the best result so far.
- The report has at most two short sentences above its card: the gain, and the conclusion in the user's own terms. How it was checked is folded away below the card.
- When the first result has next to nothing to improve, the run goes on with a harder task of the same kind, and the report says so.
- The Agent speaks for itself during a run, and only when there is something to tell: at the start, with the first result, after every round, with the better result, and at the end. The script compares the figures of the last two messages with its own and has the Agent correct each once; a word that came out differently is no reason for a second card.
- Undo names its upgrade, works with the mode off, and is refused once a newer version is in use.
- An accepted version keeps its task, standard, check task and report beside its snapshot. A later run that changes the same Skill has to pass that check task again.
- The built-in plugin `evolve` is installed on every new Agent. An existing Agent installs it from the composer's **+** menu or the plugin library.
- A plugin card with `composerMode` can set `composerButton` to show its switch as a button under the text box.
- A stop hook can answer `hold_notices`, a list of `{ notices, until }`: the completion notices of such a group of background tasks wait for one another and arrive in one turn, instead of opening a turn each. That hook is asked about them before the model. A subagent of the group that the user stops by hand ends the waiting, with a notice of `status: stopped`.
- Starting several background subagents at once no longer drops one of them when the conversation already has eight: one that had only just been registered was taken for an idle one.
- The focus ring of the controls in the composer's toolbar is no longer cut off, and in a narrow chat the model's name gives way before a control is cut.

# Scenarios, and how to try an idea on them

## Scenarios

Five ways through the product, written as steps on screen: what to click and type, and what to see then. The steps are in `packages/docs/map/content/scenarios.ts` and on [penguin.ooo/map](https://penguin.ooo/map/); "Copy for your Agent" there gives a whole scenario to an Agent that can use a browser. All five want the same: better quality, lower cost, more speed.

- **Quality**: steps after which the screen shows what it should, out of all steps.
- **Cost**: US dollars a run at the list price, for everything the product's own Agents did.
- **Speed**: seconds from the first step to the last.

The numbers of each version, with model, day, commit and every run, are in `packages/docs/map/content/scenario-results.json`. Cost and speed are the middle of the runs. A version or scenario that is not there was not measured. Add a version with each release; the older ones stay.

The nightly specs walk the same steps with a scripted model: they show that the way is open, not how well a model walks it. When a button, a page or a sentence in a step changes, change the step, its walk in `packages/web/e2e/walks/` and this file together.

### An Agent that improves itself

A test in the Self-Evolution Workbench, a first score, one improvement, a higher score. Spec: `packages/web/e2e/journey-rsi.spec.mjs`.

### One sentence, one finance app

An app from one sentence, entries in it, a second sentence that changes it and keeps them. Spec: `packages/web/e2e/journey-one-sentence-app.spec.mjs`.

### Multimodal robot

A bot in Feishu that sees a picture, draws a new one and writes first. Spec: `packages/web/e2e/journey-chat-robot.spec.mjs`.

### Browser automation

A daily form filled in from a signed-in Chrome, then again by a scheduled task. Spec: `packages/web/e2e/journey-web-operations.spec.mjs`.

### A support Agent that builds itself

An Agent made from one guide, which writes its own test and raises its score by prompt, Skills and knowledge, without training a model. Spec: `packages/web/e2e/journey-support-agent.spec.mjs`.

## Try an idea

From a request, a claim ("this saves Tokens") or two options that both look right, to keep, change or drop.

1. **Say it in one sentence**: who has the problem, and what they see when it is solved. If the request names a solution, write down the problem too. Look for a part that does it already.
2. **Ask the principles** ([principles.md](principles.md)). If they leave one answer and the change can be undone, do it, name the principle in the pull request, and skip the rest.
3. **Write a hypothesis that can fail**: "with X, this scenario passes as often, for less money". Write now which result means keep, change or drop.
4. **Take the smallest test that can prove it wrong**: the code or one command, then a test with a scripted model, then real runs of the scenario it touches. Stop at the first that settles it.
5. **Set the stop rule first**: number of runs, the most it may cost, the time. At the limit, stop and report.
6. **Run old against new**: same prompt, model and settings, in turn and in the same period, one thing changed, at least three runs each, every run on a data root of its own. Fix the checks before the first run. If a check was wrong, mend it, say so and score both sides again.
7. **Keep tasks aside.** A task you tuned the change on is no proof: decide on one you have not looked at.
8. **Read the three numbers together**, each run and every failure, not only the middle. A difference smaller than the spread between runs is "no difference shown". That is a result.
9. **Decide**
   - Keep: one number is better and none is worse.
   - Change: it failed for a reason you can name. One more round, on fresh tasks.
   - Drop: no difference shown, or not worth what it adds. Remove its code too.
10. **Write back**: the pull request has the question, the numbers with their commands, and what was not measured. New numbers of a scenario go into `scenario-results.json`. A lesson that decides the next case goes into the principles; change one before adding one.

Ask the owner when two principles disagree or none applies, when it spends beyond the agreed limit, deletes data, publishes, merges or changes data people already have, or when the runs are over and the result is open. One question, two to four options, what each costs, and the one you would take.

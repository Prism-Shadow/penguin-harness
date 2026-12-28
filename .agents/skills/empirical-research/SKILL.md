---
name: empirical-research
description: Use when a new ask, idea or disagreement about PenguinHarness has to become a decision - a feature request, "would X be better", a claim that a prompt, tool or design saves tokens or time, two options that both look right. Goes from the ask to keep, change or drop with the smallest experiment that settles it, and says when to decide alone and when to ask the owner.
---

# From an ask to a decision

1. **Say the ask in one sentence**: who has the problem, and what they would see when it is solved. If a request names a solution, write down the problem too.
2. **Check it** against [`design-principles`](../design-principles/SKILL.md) and the component's row in [`project-goals`](../project-goals/SKILL.md). Look for a part that does it already. If they leave one answer, skip to step 7.
3. **Write a hypothesis that can fail**: "with X, tasks of kind Y finish as often, for fewer Tokens". Write now which result means keep, change or drop.
4. **Choose the smallest experiment that can prove it wrong.** Reading the code or one command, then a test with a scripted model, then a few real runs, then a Benchmark. Stop at the first that settles it.
5. **Compare with a baseline**: the current version, same tasks, model and settings, in the same period. Change one thing. A model's answers vary, so repeat each task at least three times and give every count, not only the average. Tasks you tuned on do not count as proof: keep some aside before you start.
6. **Set the stop rule first**: the number of runs, the most it may cost, the time. Near the limit, stop and report; do not cut the plan quietly. A difference smaller than the spread between repeats is "no difference shown".
7. **Decide**
   - Keep: the goal moved and quality, cost and speed are not worse.
   - Change: it failed for a reason you can name. One more round, on fresh tasks.
   - Drop: no difference shown, or not worth what it adds. Remove its code too. Dropping is a normal result.
8. **Write back.** The PR has the question, the numbers with their commands, and what was not measured. A lesson that will decide the next case goes into `design-principles`; a new way to measure goes into `project-goals`. Change a principle before adding one.

How to run tests, record a change and open the PR: [`penguin-harness-dev`](../penguin-harness-dev/SKILL.md).

## Decide alone or ask

Decide alone when the principles and goals leave one answer and the change can be undone. Do it, and name the principle in the PR.

Ask the owner when

- two principles disagree, or none applies;
- it spends money beyond the agreed limit, deletes data, publishes or merges something, or changes what happens to data or settings people already have;
- the experiment is over and the result is still open.

Ask one question that can be answered in a word: what the thing is and where a person meets it, two to four options with what each one costs, and the one you would take with its reason. Go on with everything that does not depend on the answer. If the answer is a rule and not only this case, propose it as a principle.

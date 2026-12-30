# Scenarios, and how to try an idea on them

## Scenarios

Five ways through the product that an Agent can walk. The prompt of each is in `packages/docs/map/content/scenarios.ts`; paste it into a new conversation. All five want the same: better quality, lower cost, more speed.

- **Quality**: runs in which every check passed, out of all runs. A script checks what is there afterwards; the Agent's own word does not count.
- **Cost**: US dollars a run at the list price of peak hours, everything the run started included.
- **Speed**: seconds from the prompt to the last answer.

The latest numbers, with model, day and commits, are in `packages/docs/map/content/scenario-results.json`. Cost and speed are the middle of the runs. Not there: not measured. The nightly specs walk the same ways through the app with a scripted model: they show that the way is open, not how well a model walks it.

### Many Agent apps, one place

- Way: two Agents with an app each, asked at the same time; both seen running in the Task Manager; both answers; the cost of each.
- Checks: both apps `ready` in the App Center, both conversations running in one look, an answer on each subject, a cost by Agent, both Agents gone afterwards.
- Spec: `packages/web/e2e/journey-many-apps.spec.mjs`. Missing: a spending limit for a conversation.

### An Agent that improves itself

- Way: a new Agent, six questions with known answers, a first score on four, the rules into its `AGENTS.md`, a second score, and the change kept only if the score rose.
- Checks: a conversation for each question, a higher score on the four, the two kept aside right at the first try, the result in `scores.csv`, the Agent gone.
- Spec: `packages/web/e2e/journey-rsi.spec.mjs`. Missing: a person has to judge whether the test is a good one.

### An app from one sentence

- Way: one sentence to a new Agent, the app in the App Center, an entry saved, a second sentence asking for a monthly total.
- Checks: the app `ready` before and after the change, the entry still there, the total right, Agent, plugin and folder gone.
- Spec: `packages/web/e2e/journey-one-sentence-app.spec.mjs`. Missing: publishing takes a reviewed pull request.

### Multimodal robots

- Way: a person sends a picture to the connected bot; the Agent draws a new one from it, answers with the drawing and a note, and a scheduled task makes it write first.
- Checks: the drawing and the note arrive in the chat, the note says what the picture shows, a report comes later by itself. Two minutes of the time are the wait for the task.
- Spec: `packages/web/e2e/journey-chat-robot.spec.mjs`; its Feishu and its image model are stand-ins. Missing: voice messages in Feishu and Telegram.

### Hands-off web operations

- Way: in the signed-in browser, today's orders read and added up, the report filed, and a scheduled task doing it again.
- Checks: two reports filed, each once and with the numbers of its moment, the tabs closed, the task removed.
- Spec: `packages/web/e2e/journey-web-operations.spec.mjs`; its shop is a stand-in. Missing: a person renews an expired sign-in.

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

# QA scenarios

Each directory `tests/scenarios/<group>/<task>/` holds one QA task. Its `TASK.md` tells the QA
observer what to do, what to record and when to stop. These are not automated tests. A QA
Agent checks a real install and keeps screenshots and log lines as evidence.

QA measures usability: whether a person can install the product, find their way, and get what the
release promises. It does not measure how capable the Agent running the task is. Where a step is
mechanical, a script does it (see [Scripts](#scripts)), and the Agent spends its effort on judging
what the product showed.

## Tasks

| Task                                                                   | Starts from             | Cost (min) | What it answers                                                |
| ---------------------------------------------------------------------- | ----------------------- | ---------- | -------------------------------------------------------------- |
| [`install/from-ref`](install/from-ref/TASK.md)                         | `scratch`               | 30         | Does the given release, tag or revision install from nothing?  |
| [`usability/use-ui`](usability/use-ui/TASK.md)                         | `install/from-ref`      | 45         | Does the fixed Web App tour still work?                        |
| [`usability/use-cli`](usability/use-cli/TASK.md)                       | `install/from-ref`      | 30         | Do CLI help and the installed commands agree?                  |
| [`usability/changed-feature`](usability/changed-feature/TASK.md)       | `install/from-ref`      | 60         | Is every change the changelog promises really there?           |
| [`usability/resume-work`](usability/resume-work/TASK.md)               | `install/from-ref`      | 45         | Can someone resume the right agenda after a restart?           |
| [`usability/choose-folder`](usability/choose-folder/TASK.md)           | `install/from-ref`      | 15         | Which folder will my next conversation use?                    |
| [`usability/multiline-draft`](usability/multiline-draft/TASK.md)       | `install/from-ref`      | 15         | Can I start a new line without sending the message?            |
| [`usability/park-message`](usability/park-message/TASK.md)             | `install/from-ref`      | 20         | Can I resume my first message without losing my second?        |
| [`usability/route-draft`](usability/route-draft/TASK.md)               | `install/from-ref`      | 25         | Do the Agent and folder come back with my draft?               |
| [`usability/reopen-case`](usability/reopen-case/TASK.md)               | `install/from-ref`      | 20         | Can I reopen the right booking from another computer?          |
| [`usability/alternate-plan`](usability/alternate-plan/TASK.md)         | `install/from-ref`      | 20         | Can I try another plan without copying later decisions?        |
| [`usability/review-writes`](usability/review-writes/TASK.md)           | `install/from-ref`      | 25         | Can I refuse one file change and allow the other?              |
| [`usability/queue-correction`](usability/queue-correction/TASK.md)     | `install/from-ref`      | 20         | Which correction is queued and which is still a draft?         |
| [`usability/edit-after-stop`](usability/edit-after-stop/TASK.md)       | `install/from-ref`      | 15         | Can I correct a stopped request without losing my note?        |
| [`usability/finish-elsewhere`](usability/finish-elsewhere/TASK.md)     | `install/from-ref`      | 20         | Can I finish a saved draft without the old tab undoing it?     |
| [`usability/review-currency`](usability/review-currency/TASK.md)       | `install/from-ref`      | 20         | Do my reporting units survive a language change?               |
| [`usability/find-workbench`](usability/find-workbench/TASK.md)         | `install/from-ref`      | 20         | Can I find an open app without making a new tab?               |
| [`usability/switch-customers`](usability/switch-customers/TASK.md)     | `install/from-ref`      | 25         | Does changing Projects disturb either customer's work?         |
| [`usability/share-device`](usability/share-device/TASK.md)             | `install/from-ref`      | 25         | Can two colleagues use one browser without sharing drafts?     |
| [`usability/organize-apps`](usability/organize-apps/TASK.md)           | `install/from-ref`      | 20         | Can I keep a personal app folder across browsers?              |
| [`usability/protect-file`](usability/protect-file/TASK.md)             | `install/from-ref`      | 20         | Can I cancel a stale save without losing either edit?          |
| [`usability/handoff-file`](usability/handoff-file/TASK.md)             | `install/from-ref`      | 25         | Will my colleague see the saved notice or my draft?            |
| [`usability/replace-upload`](usability/replace-upload/TASK.md)         | `install/from-ref`      | 20         | Can I cancel a mixed upload and then deliver both files?       |
| [`usability/update-talk`](usability/update-talk/TASK.md)               | `install/from-ref`      | 25         | Can I fix slide three and present it, leaving the rest alone?  |
| [`usability/parallel-edits`](usability/parallel-edits/TASK.md)         | `install/from-ref`      | 20         | What happens when I save from a stale tab?                     |
| [`usability/send-a-copy`](usability/send-a-copy/TASK.md)               | `install/from-ref`      | 20         | Can I give someone a dated copy, not my live draft?            |
| [`usability/open-a-copy`](usability/open-a-copy/TASK.md)               | `usability/send-a-copy` | 15         | Can a guest read the actual delivery without my account?       |
| [`usability/compare-revisions`](usability/compare-revisions/TASK.md)   | `scratch`               | 20         | Can I pass on a correction without sending my own notes?       |
| [`usability/retry-agent`](usability/retry-agent/TASK.md)               | `install/from-ref`      | 15         | Can a client safely retry a rejected creation?                 |
| [`integration/read-agent`](integration/read-agent/TASK.md)             | `install/from-ref`      | 20         | Can another client identify the Agent I see in the Web App?    |
| [`integration/pick-up-run`](integration/pick-up-run/TASK.md)           | `install/from-ref`      | 25         | Can I continue a terminal job in the Web App and back?         |
| [`integration/change-notice`](integration/change-notice/TASK.md)       | `install/from-ref`      | 20         | Will a Web App edit reach just the intended job folder?        |
| [`integration/desk-app`](integration/desk-app/TASK.md)                 | `install/from-ref`      | 35         | Can a colleague use my local app without a development server? |
| [`operations/upgrade-app`](operations/upgrade-app/TASK.md)             | `integration/desk-app`  | 20         | Does an app update keep the duty roster?                       |
| [`operations/update-skill`](operations/update-skill/TASK.md)           | `install/from-ref`      | 35         | Can I update one Agent and leave the other on its old guide?   |
| [`operations/carry-agent`](operations/carry-agent/TASK.md)             | `install/from-ref`      | 20         | Can I copy one Agent when its old name is taken?               |
| [`operations/open-running-home`](operations/open-running-home/TASK.md) | `install/from-ref`      | 15         | Can I get back to a running Home without starting a second?    |
| [`operations/reconcile-usage`](operations/reconcile-usage/TASK.md)     | `install/from-ref`      | 25         | Does a filtered usage total belong to the selected work?       |
| [`operations/read-errors`](operations/read-errors/TASK.md)             | `install/from-ref`      | 15         | Can a shift lead inspect a quiet Project without new errors?   |
| [`operations/recover-home`](operations/recover-home/TASK.md)           | `install/from-ref`      | 35         | Can I recover a backup without losing newer local work?        |

A group names a question, not a surface. Use `install` for getting started, `usability`
for everyday work, `operations` for keeping or moving existing work and `integration`
for using Penguin from an independently written app or client.

A run need not take every task. Pick the ones the budget allows; a task whose `starts_from` names
another task needs that task's end state (see [Handover](#handover)).

For discovery, give participants the job, not the observer's instructions. Run
`resume-work` before the fixed `use-ui` tour. In the plan, distinguish the person's job,
experience with Penguin and memory of this task from what the Home and browser retain.
A new colleague can inherit existing work. A regular can arrive with an empty browser.

## Choose a starting point

- **New colleague, existing work.** Give them the folder to use or the change to make,
  not the steps in `choose-folder` or `resume-work`. If comparing memory, start with the
  person who has no recollection of the task. Restore the same product state for the other.
- **Coordinator with two unsent requests.** Use `route-draft` to check which Agent and
  folder each draft shows. A new composer can have different defaults.
- **Regular user, different device.** Try `organize-apps` with the same account in two
  browsers. For a shift change use `share-device`: two accounts in one browser.
  For shared files, `handoff-file` checks the saved copy and each editor separately.
- **Creator and guest.** Run `send-a-copy` and `open-a-copy` with different participants.
  Pass the delivery to the reader, not the observer's answer key. For two links from
  the same author rather than a single file, use `compare-revisions`.
- **An app already in use.** Pair `desk-app` with `upgrade-app`. The maintainer inherits
  the first user's saved entry. Starting over would miss a lost roster.
- **Terminal user or machine client.** Ask a newcomer for the two IDs in `use-cli`
  before showing any commands. For `retry-agent`, check whether the caller can recover
  from rejection using exit status and output without someone cleaning up.
- **An existing conversation.** Use `reopen-case` when the browser is new but the
  account has a history. Use `alternate-plan` to keep a later decision out of a fork.
  For two changes awaiting a decision, `review-writes` checks the files themselves.
- **While work is in progress.** Compare a sent correction with a second note in
  `queue-correction`. Use `edit-after-stop` to try the interrupted message again
  without sending it. Use `finish-elsewhere` when one device still has an older draft.
- **At shift change.** Use `pick-up-run` to take a terminal job into the Web App
  and back. Use `change-notice` if the next person needs the file on disk.
  For a report, choose `reconcile-usage` with recorded activity or `read-errors`
  with an idle Project.

A person who has seen the steps can still check the outcome, not whether a newcomer
would find the way. A machine client needs the documented interface, not a human hint.

## `TASK.md` format

Frontmatter:

```yaml
---
title: One sentence naming the task
starts_from: scratch # or <group>/<task>: continue from where that task left the environment
inputs: # every value the task needs, all fixed in the run's plan before the run starts
  ref: what it is
cost: 30 # estimated minutes, used to choose tasks within a budget
platforms: [linux, macos, windows]
---
```

Body, in this order:

- `## Goal` — what the task establishes, in two or three sentences.
- `## Prepare` — only for a task with an input that takes work to produce (such as the list of
  changelog entries and how to check each). It says how to produce that input before the run, and
  what it must contain.
- `## Steps` — numbered steps. Each gives the command or the clicks, what to observe, the
  screenshot to take, and the counter-example: what this step looks like when it has found a
  problem.
- `## Record` — the files the task writes into its output directory.
- `## Done when` — the conditions that end the task.
- `## Never` — what the task must not do.

Platform differences go inside the step that differs, not into a second copy of the task.

## Plan

Every input is decided before the run starts, never while it runs. The person who starts a run
names an output directory `<RUN>` outside this repository and writes `<RUN>/plan.md`: the tasks
chosen, and for each the value of every input in its frontmatter. An input with a `## Prepare`
section is produced then, written to the path the task names under `<RUN>`, and reviewed with the
rest of the plan. A task does not start while one of its inputs is missing from the plan.

For a return visit, compare the running version with the handover before changing
anything. If the same version label can refer to different builds, check the Web App
entry file the browser actually received against the original visit. When they differ,
report a version change separately. Do not count it as a same-build regression.

## State coverage

For work across screens or visits, name the transitions to check in the plan.
For each, record **before → action → after**, what must stay unchanged and a screenshot or
quoted result. Revisit the changed state. A save notification alone cannot show which item
was saved. Use the existing operation log and report.

- **System state:** identify the account, Project, Agent and work item with test labels. Note what
  persisted after the return and whether you kept the Home, the browser state or both.
- **UI state:** note the active view, selection, draft and open panels that matter to the job.
  Switching tabs can change the view without changing the saved work.
- **Available actions:** if counting controls, name the view and the eligible actions. Two
  identically named presentations offer two targets for one kind of action. Report targets
  and kinds separately. Neither a click nor a successful request proves the result.

Count attempts and confirmed outcomes against the same planned transitions. Distinguish a
failed action from one you could not try. A retry adds evidence, not another transition.
If a new state offers a relevant alternative within scope, try it before resetting.
Record that path separately from the planned checks. Name any untried alternatives that could change
the verdict. A task's counts do not measure coverage of the whole product.

## Scripts

A task may carry scripts next to its `TASK.md`, in `scripts/`, for steps that are pure operation:
driving the browser along a fixed path with Playwright, taking the screenshots, collecting logs.
Use one whenever the step checks something other than the Agent itself (the installer, the
sandbox, a settings page), so that every run operates the product the same way. The step then
says which script to run and what to judge in its output; the verdict stays with the Agent.

## Output

Results are never committed. Each task writes to `<RUN>/<group>/<task>/`. When combining
tasks, write one `<RUN>/report.html` with a section per task instead of duplicating reports.
Link each observation to its task's evidence. Report a shared problem once.

- `report.html` — one self-contained file: styles inline, no external references in the body,
  screenshots and evidence embedded or linked by relative path. Caption each screenshot with
  its step and verdict.
- `shots/` — one PNG per observation, named `<step>-<nn>-<what>.png` (for example
  `s05-01-cli-help.png`).
- `evidence/` — verbatim sources: installer output, server log excerpts, the changelog text as
  published.
- `issues.md` — one entry per problem: what was seen, how to reproduce it, the evidence (a
  screenshot or a quoted log line), and the cause if it is known. Mark each entry `product` or
  `environment`; only product problems are reported further.
- `oplog.md` — for tasks that operate the UI, the operation log: one line per action, with the
  time, what was clicked or typed, and what the screen showed.

## Handover

A task that leaves an environment behind writes `<RUN>/<group>/<task>/handover.md`: the install
directory, the `HOME` it ran under, the data root, the server URL and how to sign in, and the
processes still running. For a return visit, say which state to keep and who may restart the
test server. Keep credentials and browser snapshots out of the report.

A task with `starts_from: <group>/<task>` reads that file first. When it is missing, run the
prerequisite or reuse an environment a previous run left for the same ref. Say in the report
where it came from.

## Verdicts

Write only what was seen. Each observation is "present" or "absent", or a quoted line; never "looks
fine". A check that could not be made says so and why (for example: the feature is Windows-only,
or it needs a plugin the default install does not have). Keep product problems apart from
problems of the test environment.

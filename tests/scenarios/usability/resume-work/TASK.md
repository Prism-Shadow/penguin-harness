---
title: Resume the right presentation after a restart
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  familiarity: new, returning or proficient, with the relevant prior experience
  browser: saved state or a fresh profile after sign-in, the same for each comparison
  memory: one true fact for A, or none for a first-time handoff
cost: 45
platforms: [linux, macos, windows]
---

## Goal

Can an event coordinator find and update the right agenda using only clues in Penguin (B)?
Does remembering one detail about the previous day help (A)?

## Prepare

Observer only. Read the handover. Keep the plan, setup and previous attempts out of sight.
For discovery, use a different person or fresh Agent context each time. Do not give them
this file, a prepared route or the [fixed tour](../use-ui/TASK.md).

Choose the experience relevant to the job. Record actual prior use, not the role you
assigned. Do not run every combination:

- **Returning:** has edited presentations in Penguin before. Compare B and A at this level.
- **New:** inherits a colleague's work on first use. Run B alone, with both drafts present.
- **Proficient:** regularly switches between events. Ask both B and A to show how they ruled
  out the other agenda before changing anything.

For a comparison, plan one true memory for A, such as “I worked on Bristol before Leeds.”
If the build lets you name workspaces, you could instead give A “I used the April 17
workspace for Bristol.” In that case create Bristol in `April 17` and Leeds in `April 18`. Check which
presentations actually appear in each workspace.

Use a disposable install, account and browser that you may stop and restore. In the Web App:

1. Open **App Center → AI Slides → Blank deck**. Title the presentation `Agenda`.
2. Double-click the slide heading, replace it with `Bristol, 14:00` and save. Return to the
   list. Repeat with a second `Agenda` whose slide says `Leeds, 14:00`.
3. Reopen both originals, ending in Leeds. Capture `setup-01-bristol.png` and
   `setup-02-leeds.png`. Keep a private record of each original and its contents. A title
   or position in a list that can reorder is not an identifier. If either cannot be
   reopened, record the failed prerequisite and stop.

Close the browser and stop the test server. Save the stopped Home and any external work files
separately from the browser state. Before **each** attempt restore that same data at the same
paths, restart on the same origin and use the same account. Restore the original browser
state each time or start fresh each time, as planned. Never carry B's edits or history into A.
Record browser storage and open tabs separately. Restoring storage need not restore the page
that was open.

## Steps

1. **Start B at the ordinary entry page after sign-in.** Capture it before navigation
   (`b01-01-entry.png`). Look for a shortcut to the work or its app. A generic app catalog
   is not a shortcut. Record prompts that obscure the entry. An empty sidebar need not
   mean the presentations are gone.
2. **Give B only the text of the [participant brief](BRIEF.md).** For proficient users add
   the request to rule out the other agenda. Let the participant decide when to stop.

   Capture the first choice or stall and the clue that identifies the city
   (`b02-01-choice.png`, `b02-02-identity.png`). Note the first item opened, which one
   was edited, any wrong turns and where help began. If two rows look alike, record what
   the list reveals before either is opened.
3. **Check the edit.** Capture the result (`b03-01-edit.png`). After the participant stops,
   the observer restarts the test server without restoring the baseline. Reopen both
   originals in the app (`b03-02-bristol.png`, `b03-03-leeds.png`).
   Expect Bristol at 15:00 and Leeds at 14:00. A new copy, a lost edit or a change to Leeds
   fails. Check an apparently blank editor visually, including embedded views, before
   reporting it as missing.
4. **For A, restore the starting state** and repeat steps 1–3 with a different participant
   of the same familiarity. Use `a` filenames and add only the planned memory to the brief.
   If the starts differ, report the mismatch. Do not attribute the result to memory.

## Record

Keep `oplog.md` from setup, `shots/` and `issues.md` in `<RUN>/usability/resume-work/`. The
[report](../../README.md#output) shows clues, the first obstacle, help and both final contents.
For [state coverage](../../README.md#state-coverage), distinguish six checks per attempt:
a shortcut at entry, reaching the existing work, identifying Bristol before editing,
saving, and reading back each city separately. A misleading first choice can coexist with
a correct edit. Mark help or supplied memory explicitly. A lone observer can test recovery,
not discovery. A fresh Agent with a supplied memory is not an experienced human user.

## Done when

Each planned attempt shows what persisted in both originals or names the first blocked step
and what remains unchecked. Return the test environment as agreed in the handover.

## Never

- Use real work, call a model, publish anything or touch another user's data.
- Give hints from source, logs, hidden controls or the other attempt. Never count a replay
  by someone who saw the answer as first use.

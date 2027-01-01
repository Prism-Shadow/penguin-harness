---
title: Update the duty board without replacing the roster
starts_from: integration/desk-app
inputs:
  handover: <RUN>/integration/desk-app/handover.md
  next_label: a different synthetic duty name
cost: 20
platforms: [linux, macos, windows]
---

## Goal

A maintainer ships a new board to a team that already uses it. What changes when the
team cancels the update, accepts it and then comes back from another browser?

## Steps

1. Reopen the old board and confirm its saved name. In a copy of the source, advance the
   date version and add the visible heading `Next shift`. Keep the ID and data format.
   Repack without any roster data.
2. Import the revised ZIP for the same Agent. If prompted, cancel once. Reopen and
   check for the old heading and name (`s02-01-cancel.png`). Record a missing prompt
   rather than claiming a cancellation. If the prompt offers recovery from history,
   open Version history on the existing board. Keep the original ZIP either way.
3. Import again if needed and confirm the update. Restart the same test Home. Sign in
   from a clean browser. If testing discovery, ask a different colleague only “Who is
   on Duty board?” Record their first choice before giving help. As observer, check
   the new heading beside the original name (`s03-01-preserved.png`). Count copies in
   All apps, not shortcuts in Recently used. Recheck any promised history.
4. Save the new name. Reopen the same board in the first browser and verify the
   updated entry and heading there too (`s04-01-return.png`). If the browser was
   closed, say what you restored. An old profile is not a still-open tab.
5. If history was promised but unavailable, reimport the known original ZIP on this
   test board. Check the old heading with the **new** roster. Put the upgrade back
   and read both again. This tests a private backup, not the history feature.
6. Where the board has its own Enable switch, leave it open in the other browser.
   Turn off just this board. Check that view and App Center. Turn it back on by ID;
   check whether the open tab recovers and whether a new visit shows the same roster.

## Record

Keep the ZIP hashes, IDs, prompts, headings and roster values in the
[run output](../../README.md#output). Note when the new heading became visible.
Do not rely on the package label if the date version changed but the label did not.

## Done when

The installed version, prior data and next write are accounted for, or the blocker is named.

## Never

Do not include saved data in the update, reinstall the Home or modify installed files.

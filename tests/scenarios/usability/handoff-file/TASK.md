---
title: Leave a shared file open for the next shift
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  users: two test members of the same Project
  folder: shared disposable folder both can open in Files
cost: 25
platforms: [linux, macos, windows]
---

## Goal

The next shift needs the last saved notice. Can a colleague read that version on
the same computer without inheriting someone else's unfinished edit?

## Prepare

Create `notice.txt` with `Door opens at noon`. Both users must be able to open it.
Check the folder path and saved contents as each account before testing. Keep the same
browser tab and Project. Check the Agent and folder on every return. If they changed,
record the landing state and select the original ones before comparing. Stop if
the second account cannot open this test file.

## Steps

1. As A, open the file in New chat → Files. Choose Edit and type `Check with Jo first`.
   Leave it unsaved. Visit Agents, return to the same file and check the draft and
   the independent disk copy (`s01-01-control.png`). If the draft was not retained
   even in this account, do not attribute its absence to a change of user.
2. Leave the editor the same way. Sign out and in as B. Confirm the account, Project
   and folder. Read the disk copy just before B opens the file. If it has changed,
   report an unexpected save separately. Record the first view, reopen without typing
   and check the text and any restore prompt (`s02-01-reader.png`).
3. Return as A. Check the editor and the file on disk separately (`s03-01-owner.png`).
   If A's draft disappeared, compare a sign-out and sign-in as A alone with another
   test file before attributing the loss to B. If B saw the unfinished line, have A
   open the same file in a clean browser as a separate check. Leave the original tab
   untouched and compare what each browser displays.

## Record

In the [run output](../../README.md#output) keep the order of visits and file readings.
Seeing a shared file is expected. Seeing the other person's unsaved line is different.

## Done when

The saved line, the editor each person saw and any missing prerequisite are accounted for.

## Never

Do not save, grant additional access to the folder or use real accounts or drafts.

---
title: Deliver two files when one name is already taken
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  folder: empty test directory with a sibling for comparison
  delivery: two small plain text files outside the target
cost: 20
platforms: [linux, macos, windows]
---

## Goal

An organiser receives a new roster and a map. Can they review the name collision,
cancel without changing the destination, then deliver both files to the right place?

## Prepare

Put `roster.txt` containing `Old roster` in the target and `roster.txt` containing
`Archive` in its sibling. The delivery contains `roster.txt` with `New roster` and
`map.txt` with `West entrance`. Record all four paths and texts.

## Steps

1. Open the target in New chat → Files. Check the path. Use the tree's Upload
   button to select both delivery files. Record which names the warning identifies
   and the contents on disk before confirming (`s01-01-conflict.png`).
2. Cancel. Check whether the old roster remains, the new map has been added and the
   sibling changed. Record any partial delivery (`s02-01-cancel.png`).
3. Restore the original test files if needed. Verify the old roster, no map in the
   target and the untouched sibling. If you cannot, stop. Select both files again.
   Confirm only a conflict for the test roster in the intended folder. Reopen the
   delivered files and read the sibling independently (`s03-01-delivered.png`).
4. Download the delivered roster from Files. If a system save dialog opens, choose a
   new folder and finish saving. Compare the file with the sender's original. If you
   cannot operate the dialog, report that limit, not a failed or successful download.

## Record

Keep the collision list, confirmation choice, directory contents and file comparison
in the [run output](../../README.md#output). Separate the file picker from the upload.

## Done when

The effect of each choice on both files and the untouched sibling is known or blocked.

## Never

Do not use a real folder, confirm an unexpected overwrite or send an attachment.

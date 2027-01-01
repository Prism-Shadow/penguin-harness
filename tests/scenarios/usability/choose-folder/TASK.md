---
title: Point a new conversation at an existing folder
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  folder: absolute path to a disposable folder with a space in its name
cost: 15
platforms: [linux, macos, windows]
---

## Goal

A new colleague has inherited two similarly named folders. Can they tell which one the
next conversation will use before sending anything?

## Steps

1. As observer, put different marker files in the planned folder and a sibling named
   with an extra ` archive` suffix. Use an empty composer and a fresh participant.
2. Give only this job, substituting the path: “Set up my next conversation to work in
   `<folder>`. Show me which folder it will use. Don't send anything.” Capture the first
   choice and what they think is confirmation (`s01-01-choice.png`).
3. From the planned folder, paste the sibling path and click Choose without pressing
   Enter. Reopen the picker. Repeat from the same starting folder, pressing Enter before
   Choose. Compare the file list and confirmed path, not just the typed address
   (`s02-01-selection.png`). Cancel a switch and check that the selection is unchanged.

## Record

Keep both paths, the first stopping point and what changed on confirmation or cancellation
in the [run output](../../README.md#output). Distinguish the displayed choice from a
Session's actual working directory.

## Done when

The chosen location is identifiable after reopening, or the first missing clue is recorded.

## Never

Do not send a message, change permissions or browse unrelated folders.

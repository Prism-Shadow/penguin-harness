---
title: Correct a stopped request on a narrow screen
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  request: a local test turn that waits for approval without writing
  screen: phone or narrow browser window with the width recorded
cost: 15
platforms: [linux, macos, windows]
---

## Goal

A coordinator notices that a request says Friday instead of Saturday. Can they
stop the request, keep a note already in the composer and start the edit again
after making a mistake?

## Steps

1. Send a test request containing `Friday`. Stop it while it awaits a decision.
   Confirm nothing ran. Type `Bring badges` without sending it (`s01-01-note.png`).
2. On the narrow screen use Edit on the stopped turn. Check whether the original
   request appears before the note and whether both can be read and edited.
   Record anything covering Edit or Retry (`s02-01-restore.png`).
3. Remove only the restored request as if the edit went wrong. Leave the note.
   Choose Edit on the same turn again. Check for one original and one note.
   Change Friday to Saturday in the composer, without sending (`s03-01-revise.png`).
4. Reload. Compare the saved history and the draft. The old request should still
   say Friday, the draft Saturday and the note should occur once in the draft.
   No new turn should have started (`s04-01-return.png`).

## Record

Keep the [run output](../../README.md#output) with the observed text after each
edit, action availability and the result of stopping the request.

## Done when

Both attempts and the return have results, or the first lost input or blocked
action is recorded.

## Never

Do not approve, retry or send the corrected draft. Use no external provider.

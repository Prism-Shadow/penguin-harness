---
title: Read a colleague's delivery with no Penguin account
starts_from: usability/send-a-copy
inputs:
  handover: <RUN>/usability/send-a-copy/handover.md
  viewer: clean offline device or browser with a local viewer for the stated format
cost: 15
platforms: [linux, macos, windows]
---

## Goal

A guest has only the delivered file. Can they find the meeting location without the
creator's account, the editing app or a network connection?

## Steps

1. The observer checks the artifact against its handover. Use an empty browser profile
   or a local viewer with no access to the original Home. Disconnect the viewer from
   the network. Keep `TASK.md` and the expected answer from the guest.
2. Give a fresh participant just the delivery and “Where and when should I meet you?”
   Capture the first screen and their answer (`s01-01-open.png`). Record any sign-in,
   external resources, missing text or manual steps needed to read it. A blocked
   network request need not prevent reading. Record both outcomes.
3. Compare the answer with the creator's exported version, not the latest edit. Check
   for unrelated notes and confirm the artifact was not modified (`s02-01-read.png`).

## Record

In the [run output](../../README.md#output), distinguish an unavailable viewer from an
unreadable delivery. Include the actual format, independence from the server and answer.

## Done when

The guest can read the intended version, or the first required dependency is identified.

## Never

Do not run active content from untrusted files, enable macros or upload to a converter.

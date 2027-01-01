---
title: Hand off a fixed copy of a presentation
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  format: a file the recipient can open offline, such as Bento HTML or PowerPoint
cost: 20
platforms: [linux, macos, windows]
---

## Goal

A creator wants a colleague to receive today's version, not a live link to tomorrow's
edits. Can they identify what to give the reader?

## Steps

1. In a test presentation set a visible heading to `Gate 3 at noon`. Save and reopen
   it. Keep a separate presentation named `Internal notes` out of the handoff.
2. Find a local export in the app and choose the planned format. Capture the available
   choices and resulting file, including its size (`s01-01-export.png`). A success
   notification without a file is not a handoff.
3. Change the original to `Gate 5 at noon`. Reopen it and confirm the downloaded copy
   is still byte-for-byte the same file (`s02-01-current.png`).

## Record

Keep the [run output](../../README.md#output). Put the single file's path, format,
size and hash in `handover.md`. Keep expected contents private from the recipient.

## Done when

There is one stable artifact for [open-a-copy](../open-a-copy/TASK.md) or a documented
export blocker. The recipient, not the creator, decides whether it is usable.

## Never

Do not publish, send mail, upload files or copy browser credentials.

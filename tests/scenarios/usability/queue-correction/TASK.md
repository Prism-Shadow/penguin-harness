---
title: Send one correction while keeping the next note private
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  job: local test turn with time to queue a message before the next step
  account: disposable account with a second signed-in browser
cost: 20
platforms: [linux, macos, windows]
---

## Goal

A dispatcher corrects the collection time while the route is being prepared.
A second note is not ready to send. After the page reloads, can they tell whether
the correction needs to be sent again?

## Prepare

Use a local test provider and a slow, harmless operation in a disposable directory.
Keep the normal option to queue a message during a running turn. Check the
operation before allowing it. A reply that finishes before the queue appears
does not exercise this task.

## Steps

1. During the operation send `Collect at 16:30` once. Confirm the queue holds it
   and the composer has cleared. Type `Check spare van` but do not send it
   (`s01-01-queue.png`).
2. Reload while the correction is waiting. Before typing anything, record the
   queue, the draft and the conversation separately (`s02-01-return.png`).
   If delivery won the race, record that timing rather than a lost queue.
3. Let the turn finish. Check for one delivered correction, no remaining queued
   item and the spare van note still in the composer (`s03-01-finish.png`).
4. Open the same conversation in the second browser. Count sent corrections
   and check that the private note never became a message. Return to the first
   browser and check the draft again (`s04-01-history.png`).

## Record

In the [run output](../../README.md#output) record when delivery happened relative
to reload. Distinguish a queue row from a message, even when the text matches.

## Done when

Each piece of text is accounted for in the composer, queue and saved history,
or the missed timing window is identified.

## Never

Do not resend to find out whether delivery worked. Do not call a paid provider
or dispatch a real vehicle.

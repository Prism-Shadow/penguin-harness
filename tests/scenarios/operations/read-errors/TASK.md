---
title: Check whether an idle Project has new errors
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  account: ordinary member of a quiet disposable Project
  period: one reporting period shared by both readings
cost: 15
platforms: [linux, macos, windows]
---

## Goal

At shift change a team lead opens the report twice to see if an incident is
still happening. Can they tell whether a new error came from work in the
Project or from looking at the report?

## Prepare

Use a Project with no jobs running, scheduled work or other visitors. Use
an ordinary account, not a machine administrator. Record any background
activity you observe. Do not manufacture an error.

## Steps

1. Open Cost Center and note the Project, period and filters. Read the request
   total and the expected and unexpected error counts. Expand or scroll to
   the latest row. Keep its time, source and repeat count (`s01-01-start.png`).
2. Leave the report open without starting work. Check what changed before
   reloading. Then reload that same page and compare the counts, most recent
   message and time with the first reading (`s02-01-reload.png`).
3. Go to another ordinary page and return through the app. Compare that route
   with a full reload. If a new entry appeared, check whether an action during
   navigation accounts for it. Repeat the in-app visit without another reload:
   a new error can arrive after the first reading, and repeated errors can
   share a row (`s03-01-return.png`).

## Record

In the [run output](../../README.md#output) distinguish recorded errors from
model requests. Record any action that explains a count change. Do not infer
the cause solely from two timestamps.

## Done when

Both visits have comparable results, or a change of scope or unrelated
activity prevents a comparison.

## Never

Do not clear the log, change permissions, install anything or call a model.

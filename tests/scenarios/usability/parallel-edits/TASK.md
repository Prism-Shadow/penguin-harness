---
title: Save a late change from a second browser tab
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  deck: disposable two-slide deck with headings East and Noon
cost: 20
platforms: [linux, macos, windows]
---

## Goal

An editor leaves a presentation open twice. Can they change the time from the older tab
without silently losing a room correction already saved in the other?

## Steps

1. Open the same original from its list in two tabs, A and B. Confirm both headings in
   each. Keep B open. Do not duplicate the file.
2. In A change `East` to `West`. Finish editing and reopen the original in a separate
   view to confirm the change (`s01-01-first.png`). Stop if it was never saved.
3. Return to B without a reload. Record the heading it shows. Change only `Noon` to
   `13:00` and capture any warning, update or refusal (`s02-01-late.png`).
4. Reopen independently and read both headings (`s03-01-final.png`). Distinguish
   automatic merging, a visible conflict and a silent overwrite. If B already showed
   West, this is a live update, not a stale save.

5. Now open the saved version in both tabs. This time edit the **same heading** in A
   and then in B, with different new values. Reopen independently after each edit.
   If a message promises another version, follow its directions and look for A's
   actual text (`s04-01-notice.png`, `s04-02-history.png`). Do not restore over B.
   Compare this with closing an untouched stale view before editing from a fresh one.

## Record

Use the [run output](../../README.md#output) for the order of edits, whether B was stale,
what each tab claimed and the final pair of headings.

## Done when

Both saved values are accounted for, including any earlier value no longer present.
A notice about history is not proof of a retrievable version.

## Never

Use only expendable copies. Do not force an overwrite through a warning.

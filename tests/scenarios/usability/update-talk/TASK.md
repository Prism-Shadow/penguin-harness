---
title: Correct a room number in a talk already in rehearsal
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  talk: three-slide test presentation with distinct headings, ending in Room 204
cost: 25
platforms: [linux, macos, windows]
---

## Goal

A presenter remembers the title but not the editing steps. Can they fix the third slide,
show the corrected room to an audience and keep the other two slides intact?

## Steps

1. Open the existing talk, record its title and three headings, then return to the list.
   Give the presenter only the title and “The last session moved to Room 205.
   Correct slide three and show it to the audience.”
2. Record what they selected, the first obstacle and what the audience actually sees
   (`s01-01-selection.png`, `s01-02-show.png`). A changed thumbnail is not a presentation.
3. After the attempt, exit presentation mode, reload, open the original and inspect all
   three slides in order (`s02-01-order.png`). Look for a changed sibling, an additional
   slide or an extra copy as well as the corrected number.
4. If there is another playback control, try it from slide three after the first
   attempt. Compare the starting slide and anything the audience can still see around
   the deck, including the account name or chat (`s03-01-audience.png`).

## Record

Keep the [run output](../../README.md#output) with the three original and final headings,
the result in presentation mode and any assistance needed.

## Done when

The audience view and saved talk have separate verdicts, or a missing prerequisite is named.

## Never

Do not generate slides, use real meeting information or replace the talk with a new one.

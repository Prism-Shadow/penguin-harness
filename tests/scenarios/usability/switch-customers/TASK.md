---
title: Leave work for one customer while checking another Project
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  projects: two disposable Projects for the same operator, both with tab navigation
  apps: distinct installed apps; B has an editable brief
cost: 25
platforms: [linux, macos, windows]
---

## Goal

A coordinator alternates between two customers. Can they tell which Project they are
entering, avoid changing its tabs and come back to their own unsent text?

## Steps

1. In Project A leave a chat draft and only the first app open. In B open only the
   second app. At the same window size capture both tab lists and the Project picker
   (`s01-01-projects.png`). Record names visible only on hover.
2. From B's start screen switch to A. Note its tabs and selection, reload and check
   again. Restore both Home and browser. Check both tab lists and A's draft. If they
   differ, mark the comparison blocked. Otherwise repeat with B's app in front
   (`s02-01-start.png`, `s02-02-app.png`). Check contents separately from shortcuts.
3. In B type `green name badges` into the app without submitting it. Visit the start
   screen and return within B. Then switch to A and back without reloading. Inspect
   A's chat draft and B's brief in their own views. Note any warning (`s03-01-return.png`).

## Record

In the [run output](../../README.md#output) show the two starting screens and compare
the destination, extra tabs, original text and any content shown in the wrong Project.

## Done when

Both routes have a verdict, or a specific prerequisite prevents comparison.

## Never

Do not send, generate, or change anyone's access. Use invented customer details.

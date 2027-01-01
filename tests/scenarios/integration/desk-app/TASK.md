---
title: Give a colleague a working duty board
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  agent: disposable Agent without a board of this name
  source: empty local folder outside the install for a small workbench
  label: invented duty name known to the observer, not in the package
cost: 35
platforms: [linux, macos, windows]
---

## Goal

An independent developer wants a colleague to open a shift board without a build tool
or a chat. Can they package it from the documented example and save a real entry?

## Prepare

Use the workbench example in the [plugin authoring Skill](../../../../plugins/agent-development/skills/penguin-plugin/SKILL.md).
Keep the manifest, handler and HTML tab under `duty/`. Set the workbench date version
and title the tab `Duty board`.
Replace any model call with a read and write of the duty name through the workbench's
state methods. Read from the handler on load. Zip the root without data or dependencies.
Record the example used, changes required and a hash of the local ZIP.

## Steps

1. In the Agent's Settings → Plugins → Workbenches, select Import workbench. Use
   Choose zip file, not the chat prompt. Keep the resulting ID and displayed version
   (`s01-01-import.png`) or the exact refusal.
2. Return to App Center and open Duty board. Check for an empty roster and a working
   form (`s02-01-board.png`). An item in an installed list is not a usable app.
3. Enter the label, save, close and reopen from App Center. Verify the label in the
   reopened board (`s03-01-readback.png`), not in the form just submitted.

## Record

Keep the [run output](../../README.md#output). Leave the source, archive path, version,
Agent, label and running environment in `handover.md` for [upgrade-app](../../operations/upgrade-app/TASK.md).

## Done when

A colleague can reopen a saved entry or the first missing authoring or delivery step is shown.

## Never

Use only local, reviewed code in an isolated Home. Do not publish, start a model or
write directly to the installed workbench.

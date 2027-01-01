---
title: Roll out revised shift instructions to just one Agent
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  agents: two disposable Agents in the same Project
  plugin: local test package with a single handoff Skill
cost: 35
platforms: [linux, macos, windows]
---

## Goal

An extension maintainer needs the morning team to use a new entrance. Can they tell
which Agent actually has the new instructions before the evening team switches?

## Prepare

Use the [plugin guide](../../../../plugins/agent-development/skills/penguin-plugin/SKILL.md)
to make a local package. Include `skills` and `ifaces.json` in its published files and
register `handoff` in `PluginLibraryModule.skills`. Do not add a server module.
Give `skills/handoff/SKILL.md` a date version and the line `Meet at East Gate`.
Build with `penguin plugin build <path>`.
Keep a copy. Change just that line to `Meet at South Gate` and advance the Skill date
in the second copy. Build that copy too. Keep the package name and npm version the same.

## Steps

1. Run `penguin plugin install <first-path>`, then `penguin agent plugin add <name>
   --agent-id <id>` for each Agent. In Agents → Plugins → Skills open both installed
   files and check East Gate (`s01-01-before.png`).
2. Run `penguin plugin install <second-path> --overwrite` for this test package only.
   Read the library's own handoff file from the plugin details or a local export
   (`s02-01-library.png`). Before adding it again, check each Agent's file and record
   any update offer. Close and reopen the library details if they were already open.
   Which of the three already says South Gate?
3. Repeat `agent plugin add` for the morning Agent alone. Reload and open both Skills.
   Check the actual line and version of each copy (`s03-01-morning.png`,
   `s03-02-evening.png`). A current library card does not prove an installed update.
4. If the Agents share a display name, let a different participant start at the library
   details. Ask where the evening team is told to meet in its installed handoff file,
   and whether an update is offered. Give only the shift description, not its ID or the
   answer. Stop before a write. Record the first identifying clue or ambiguity.

## Record

Keep the [run output](../../README.md#output) with package and Skill versions, exits,
any conflict message and the three readings. Compare the instruction and Skill version,
not whole-file bytes: installation can add metadata.

## Done when

The maintainer can say which entrance each Agent has on file or why it cannot be determined.

## Never

Do not publish, update every Agent, remove unrelated Skills or ask a model to follow the guide.

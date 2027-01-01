---
title: Bring one Agent back under a different ID
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  project: disposable Project with a test Agent and a spare ID
  archive: unused absolute path ending in .zip
cost: 20
platforms: [linux, macos, windows]
---

## Goal

A coordinator needs the morning instructions for the evening shift. Can they make a
second Agent from an export without replacing the morning Agent?

## Steps

1. In Agents → Settings record the original ID, name and a distinct line of its instructions
   (`s01-01-source.png`). Use `--project-id <project>` on each CLI command below.
2. Run `penguin agent export <id> --out <archive>`. Check for a nonempty file.
   Try `penguin agent import <archive>`. A taken ID should be refused. Recheck the
   original before proceeding. Stop if its data changed. Leave Agents open.
3. Run `penguin agent import <archive> --agent-id <spare>`, then `penguin agent ls
   --json`. Search by the new ID in the still-open list (`s03-01-search.png`).
   If missing, repeat the search after leaving and returning to Agents, in a second
   signed-in browser and after reloading the first. Do not import again. Open both
   entries and compare instructions, not just names (`s03-02-copy.png`).
4. Change the copy's description to `Evening shift` and one line in its system prompt.
   Save each change. After a reload verify the copy's new values and the original's old
   ones (`s04-01-original.png`, `s04-02-copy.png`).

## Record

Keep the [run output](../../README.md#output) with the archive size, exit codes, collision
message and before and after values keyed by ID. Keep the archive private.

## Done when

The collision and the independent edit each have a result, or a blocker is recorded.

## Never

Use only synthetic material. Do not pass `--overwrite`, include credentials or send a message.

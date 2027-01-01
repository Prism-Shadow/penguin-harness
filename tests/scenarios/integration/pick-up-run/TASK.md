---
title: Take one overnight job into the morning conversation
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  account: one test user signed in to the CLI and Web App in the same Project
  replies: a local text provider with no tool calls
cost: 25
platforms: [linux, macos, windows]
---

## Goal

Two inventory checks finished overnight. A planner wants to ask about the red
crates in the Web App. The next shift will use the terminal and needs the same
conversation, not a new run with a familiar name.

## Steps

1. Compare `penguin project ls --json` with the Web App. Stop if the planned
   Project is absent. A remembered sign-in alone does not establish which
   Project the command will use. In an empty test folder use `penguin run --help`
   to select that Project and the local model. Run two one-line requests
   with `--json` and distinct titles
   `Inventory / red` and `Inventory / blue`. Use `Count 12 red crates` and
   `Count 6 blue crates`. Save the two returned Session IDs for the observer.
2. Compare `penguin session ls` and `penguin session ls -a` in that Project.
   In the Web App check both the ordinary list and Settings → Archived chats.
   Identify the source and title before restoring just the red job
   (`s02-01-source.png`).
3. Read the original quantity in the Web App and send `Hold two red crates`
   once in that chat. Reopen it after the reply. If the conversation is
   empty or contains blue crates, stop (`s03-01-red.png`).
4. At the terminal, repeat both listings. Use `penguin session log` with
   each original ID. Check the red amendment appears once under the
   original ID, the blue record is unchanged and only red joined the active
   list. Check for a second red Session, not just the title.

## Record

In the [run output](../../README.md#output) record the commands, exit codes,
Session membership and matching excerpts. Keep sign-in material out of logs.

## Done when

Both original IDs are accounted for in both clients or a specific handoff failed.

## Never

Do not run against a personal folder or an external model. Do not start another
job to recover the first one, delete history or approve a command.

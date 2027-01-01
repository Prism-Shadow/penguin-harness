---
title: Retry an Agent creation after a rejected plugin
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  project: disposable Project with an existing Agent
  spare: unused Agent ID in that Project
  missing: valid plugin name absent from the local library
cost: 15
platforms: [linux, macos, windows]
---

## Goal

An automated client needs one Agent for the next shift. Can it recover from a bad plugin
choice without a person cleaning up a partial Agent?

## Steps

1. Set the CLI to the test Home. Run `penguin agent ls --project-id <project> --json`.
   Keep one existing entry for comparison. Check that `<spare>` is free.
2. Run `penguin agent create --project-id <project> --agent-id <spare> --name Relief
   --description "Late shift" --plugins <missing> --json`. Read each output stream
   independently. List again. Stop if the rejected ID is now taken.
3. Repeat without `--plugins <missing>`. After success, replay the same request once.
   List again and check Agents in the Web App (`s03-01-list.png`). Look for one Relief
   with the intended ID and description, and the unchanged original.

If the terminal disconnects without a reply, check the server identity and list by ID
before trying again. If the Agent now exists, compare its description first. Do not
report a command exit you never received.

## Record

Keep commands, exit codes, stdout and stderr in the [run output](../../README.md#output).
Note which replies can be parsed as JSON without stripping prose. Distinguish refusal
from success with the same ID. Neither should produce a second Agent.

## Done when

The state after rejection, correction and replay is known or a specific step blocked recovery.

## Never

Do not overwrite or delete an existing Agent, fetch plugins or run a conversation.

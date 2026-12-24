# Trace Lookup

## When to use

A `[context_summary]` or `[model_switch_from]` block names a Trace file and you need a detail the summary dropped. Or the user asks what an earlier conversation did.

## How

Read the `trace-lookup` Skill: search the file for line numbers, then read only those lines.

## Limits

- Never read a whole Trace: one line can hold a full tool result.
- Traces are records. Do not change them.

## Extend

The record types are in [AMSP records](../../../guides/amsp-records.md). For figures over many Sessions use `penguin session` and `penguin cost` instead of reading files.

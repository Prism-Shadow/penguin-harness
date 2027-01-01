---
title: Write a two-line message without sending it
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  account: disposable account with no model configured
cost: 15
platforms: [linux, macos, windows]
---

## Goal

A returning writer wants Enter to start a line, not submit a message. Can they trust
the shortcut shown in the composer after they change it?

## Steps

1. Note the current send preference and composer hint. Ask the writer to make Enter
   insert a new line by default. Do not give the setting's location (`s01-01-hint.png`).
2. As observer, open Settings → General → Send with. Choose Ctrl+Enter (⌘+Enter on
   macOS). Return to New chat. If the hint still says Enter sends, stop before typing.
3. Type `Meet at the gate`, press Enter once and type `Bring the blue badge`. Check both
   lines, the caret and the absence of a sent message (`s02-01-lines.png`).
4. Reload and compare the saved setting, the hint and the text separately. Restore the
   original preference. Check the hint in an empty composer without losing the two lines
   (`s03-01-restored.png`).

## Record

In the [run output](../../README.md#output), note the first clue, actual line break,
any send attempt and whether the restored setting took effect without a restart.

## Done when

The hint and Enter behavior agree or the first disagreement is shown. Account for the draft.

## Never

Do not use a live account, press the send shortcut or configure a provider.

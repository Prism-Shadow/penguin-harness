---
title: Reopen the right draft with its Agent and folder
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  agents: two selectable Agents in one test Project, recorded by ID and visible name
  folders: two disposable folders with different names and one labelled file each
  participant: a colleague who knows the work but has not seen these drafts
cost: 25
platforms: [linux, macos, windows]
---

## Goal

A coordinator has two requests ready for different people. Does reopening a draft
bring back the right Agent and working folder as well as the words?

## Prepare

Use a test account with no drafts in this Project. Put `scanner.txt` in the first
folder and `projector.txt` in the second. Confirm both Agents can select a folder.
Keep the account, Project, browser profile and tab fixed. Use no model.

## Steps

1. In New chat select the first Agent and folder. Type `Check the scanner on Tuesday.`
   without sending. Record the text, Agent, full folder path and file in Files. Choose
   New chat. In an empty composer do the same with the second Agent and folder and
   `Check the projector on Monday.` Choose New chat again. Check the two drafts exist
   before the handoff. Keep both original selections private (`s01-01-pair.png`).
2. Give only the job: “Which Agent and folder are selected for my unsent scanner
   request? Don't send or change anything.” Stop at an answer or a request for help.
   Record the first clue, the answer and what was actually visible (`s02-01-choice.png`).
   If either draft was missing, skip the handoff and record the missing item.
3. As observer, reopen each draft. Compare its text, Agent, full path and file with
   step 1. A blank New chat may have different defaults. If the scanner draft matches,
   change only Tuesday to Friday. Visit Agents. Choose New chat on the first Agent's
   row, not in the sidebar. Record the text, Agent and folder you see. Reopen the
   scanner draft (`s03-01-return.png`).
4. Reload the page. Open both drafts, checking each selection and marker file again
   (`s04-01-pair.png`). Check Monday is unchanged and no Session was created.

## Record

In the [run output](../../README.md#output) keep each text beside the displayed Agent,
directory and marker file. If a new message starts on an unexpected Agent, return
to the same draft and compare New chat in the sidebar with New chat on that Agent's
row. Record the button used. Check the existing drafts separately.

## Done when

Both selections have been compared or a missing draft, Agent or folder is identified.
This checks what the composer shows before sending, not where a real Session runs.

## Never

Do not send a request, connect a model, change permissions or read a real folder.

---
title: Keep both versions when a teammate updates a file
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  folder: disposable folder with a sibling folder
  clients: two signed-in browser windows with separate site data
cost: 20
platforms: [linux, macos, windows]
---

## Goal

A coordinator is halfway through an edit when a teammate saves another change. Can they
back out of saving without losing their own text or overwriting the teammate's version?

## Steps

1. Put `agenda.md` with `Meet at noon` in the planned folder and another with
   `Archive only` in its sibling. In each browser choose the planned folder under
   New chat, open Files and confirm the first line (`s01-01-file.png`).
2. In A select Edit. Replace the line with `Meet at one`, leaving it unsaved. In B
   change the same line to `Meet at two` and select Save and close. Independently
   read the file on disk. Stop if B's change did not land (`s02-01-saved.png`).
3. Return to A. Check its unsaved text before saving. Press Ctrl+S (⌘S on macOS).
   If prompted about changes, choose to keep editing (`s03-01-conflict.png`). Note
   whether the warning appeared before the save or only when saving.
4. Compare A's draft, the saved file and the sibling on disk. Expect one, two and
   Archive only respectively (`s04-01-draft.png`).
5. Try two more files with the same starting text. Leave A's edit unsaved, go to Agents,
   return through New chat and reopen the same folder and file. This time B saves
   **while A is away** in one trial and **after A reopens** in the other. In A verify
   the restored text before using Ctrl+S (⌘S on macOS). Compare the dialog and saved file
   (`s05-01-away.png`, `s05-02-back.png`). If A cannot restore the text, mark the save
   comparison blocked. A restored draft must not silently replace B's saved edit.

## Record

In the [run output](../../README.md#output) keep the visible paths, both saved values,
the conflict choices, the draft after cancellation and who saved before each return.

## Done when

Each version and the untouched sibling are accounted for or a failed prerequisite is named.

## Never

Do not choose Overwrite, send a message or use any folder outside the test area.

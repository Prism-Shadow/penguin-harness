---
title: Correct the morning notice in the folder the terminal used
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  folders: two disposable sibling directories on the server, visible to the terminal
  account: one test operator using the same Project in the CLI and Web App
  reply: a local text provider with no tool calls
cost: 20
platforms: [linux, macos, windows]
---

## Goal

The morning venue has changed. Both shifts use a file called `notice.txt`.
Can the coordinator make the correction in the Web App and leave the evening
notice alone? The print operator will read the files from the original folders.

## Steps

1. Give the folders names with spaces. In each, create `notice.txt` with
   `Room 4 at 09:00` for morning or `Room 4 at 19:00` for evening. Compare
   `penguin project ls --json` with the Web App. Stop on a mismatch. From a
   third, empty folder run `penguin run` once per shift with `--workspace`,
   `--title`, `--json` and the local model. Ask only for a greeting. Record
   both Session IDs and the original files.
2. In Settings → Archived chats restore both jobs. Open the evening chat,
   then the morning chat. In each use Right sidebar → Files to read the
   notice. Which folder and time do you see? If you cannot distinguish
   the two, stop before editing (`s02-01-morning.png`).
3. In the morning chat use Edit to change just the room to 7. Save once.
   Before reopening the editor, have the print operator check both original
   files and the empty launch directory on disk (`s03-01-saved.png`).
4. Reload each conversation. Reopen the file even if the preview closed.
   Compare both notices with the disk readings (`s04-01-evening.png`).

## Record

In the [run output](../../README.md#output) keep the two Session IDs, paths,
visible clues and file readings. Distinguish a restored editor draft from
a change on disk.

## Done when

The morning file reads `Room 7 at 09:00`, the other files are unchanged and
the reopened views agree, or the first break in the handoff is recorded.

## Never

Do not use a personal folder, grant access, approve a tool call or repair a
failed save from the terminal.

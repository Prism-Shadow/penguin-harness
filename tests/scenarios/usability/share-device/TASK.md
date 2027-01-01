---
title: Hand a shared browser to the next shift
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  users: two test accounts with access to the same disposable Project
  apps: two installed apps available to both accounts
cost: 25
platforms: [linux, macos, windows]
---

## Goal

Two colleagues share a desk and a Project, not an account. Can the next person open
the same tools without seeing the first person's unsent note or rearranging their tabs?

## Prepare

Use Settings → Users to add a test colleague if needed. Add them to the disposable
Project in Project settings → Members. Note both usernames, the shared Project ID and
Agent. Keep the server address, browser profile and tab fixed throughout.

## Steps

1. As A, type `Check the green badges` into New chat without sending. Where app tabs
   are available, open both apps, select the second and record the workspace and tab
   order (`s01-01-before.png`). If possible, show the second app beside the draft.
   Record its title and one visible control.
2. Sign out and in as B. Check the visible identity. Select the **same** Project and
   Agent. Check the text and B's tabs before opening an app (`s02-01-next.png`).
   Match the view mode if needed. Check sidebar shortcuts and open panels separately.
   Landing in B's own Project does not test this boundary.
3. As B open the first app from App Center. Close its tab if available, then reopen
   it from App Center. Leave a different unsent note. An app available to both
   is not evidence of a shared tab.
4. Sign out. Return as A to the same Project. Check the draft, selected tab, sidebar
   and any panel **before** clicking New chat or reloading (`s04-01-return.png`).
   New chat can move the text into Drafts. Check the sidebar before calling it lost.
   Check that the app is usable, not just listed.
5. If a panel is missing or unusable, try the named sidebar shortcut. Recreate A's
   layout, sign out and sign right back in as A. Does the problem need another user?

## Record

Keep the [run output](../../README.md#output) with the account and Project at each
observation. Name any difference in workspace or mode that prevents a tab comparison.

## Done when

Draft visibility and tab ownership have independent results, including any unavailable view.

## Never

Use only synthetic accounts and text. Do not clear browser data between users or send the note.

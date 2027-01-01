---
title: Approve only the corrected sign
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  requests: two local file proposals that wait for individual approval
  browsers: two independently signed-in profiles of the same test account
cost: 25
platforms: [linux, macos, windows]
---

## Goal

Two signs need review. The entrance has moved to East, but the proposal for the
exit is wrong. Can the duty manager approve one change and stop the other?

## Prepare

Use two chats with separate disposable working directories and approval required
for every command. Start both with a file named `sign.txt` containing `North`.
Use the existing local test provider to propose writing `East` at the entrance
and `West` at the exit. Inspect both proposed operations. If either can affect
anything else, stop.

## Steps

1. Leave both decisions pending in A. Check the two files independently. Both
   should still say North. Record what distinguishes the requests (`s01-01-wait.png`).
2. In B open the exit request. Check its file and proposed text before rejecting
   it. Before navigating away, expand the activity. Hover over the status
   icon and record who it says made the decision (`s02-01-refuse.png`).
   Revisit the entrance. It should still be pending. Check that neither file changed.
3. Reload the entrance in A. Allow just this request. Do not grant a standing
   permission. Read both files again: expect East and North (`s03-01-allow.png`).
4. Reload both chats in both profiles. Check whether either decision is
   offered again. In B compare the exit status icon with step 2 and the
   tool result (`s04-01-return.png`). Trust the files over a reply that
   claims a successful write.

## Record

Keep the actual requests, visible choices and before and after contents in the
[run output](../../README.md#output). Distinguish a fixture's reply from a tool result.

## Done when

Each decision, its effect and the other pending request are accounted for, or
the first unsafe or unavailable step has been identified.

## Never

Use only the two test files. Do not approve an unknown command, allow all future
requests, retry a stale approval or contact an external provider.

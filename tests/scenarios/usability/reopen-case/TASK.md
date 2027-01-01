---
title: Reopen one booking after the customer calls back
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  account: one test account in two independent browser profiles
  replies: local text fixture that finishes each request without tools
cost: 20
platforms: [linux, macos, windows]
---

## Goal

A customer calls back about the morning ferry. Can the returning clerk find the closed
booking on another computer and add a passenger without reopening the evening booking?

## Prepare

In A complete two chats in the same Project. Put `Pier 6, two adults` in the morning
chat and `Pier 8, one adult` in the evening one. Name them `Ferry / morning` and
`Ferry / evening`. Keep their addresses for the observer. Archive both from their
rows and leave a third chat active. Sign in to the same Project in B without copying
browser storage.

## Steps

1. In B give the clerk only the job: “The morning ferry now needs a child ticket.
   Which pier was it? Add the ticket to that conversation.” Record the first place
   they look and what identifies the booking (`s01-01-choice.png`).
2. If they need help, record it before pointing to Settings and Archived chats.
   Restore only the morning conversation. Read the previous message before sending
   `Add one child` once. A new chat with a matching title is not a continuation
   (`s02-01-ticket.png`).
3. Return to A. Reopen the original addresses and check the active list. The morning
   chat should contain the original booking and one amendment. The evening chat
   should still be archived and the third chat still active (`s03-01-return.png`).

## Record

In the [run output](../../README.md#output) compare conversation identities, the pier
read aloud and the final messages. Note any help separately from the outcome.

## Done when

Both original bookings are accounted for, or the first missing prerequisite is recorded.

## Never

Do not contact a customer, pay for a model, delete an archive or restore the whole list.

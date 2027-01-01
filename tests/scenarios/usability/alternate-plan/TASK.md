---
title: Start a rain plan from the last shared decision
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  account: one disposable account with a second clean browser
  replies: local text fixture that finishes each request without tools
cost: 20
platforms: [linux, macos, windows]
---

## Goal

An organiser wants to explore moving a reception indoors without changing the
outdoor plan. Both plans start with the same guest count. Only the outdoor plan
should mention the tent.

## Steps

1. In one chat send `Reception for 24`, wait for a reply, then send `Reserve a tent`
   and wait again. Type `Call the gardener` without sending it. Keep the original
   address and a screenshot of all three pieces of work (`s01-01-outdoor.png`).
2. Use the first reply's fork action. Cancel once. Check the current chat, the
   unsent text and the conversation count before trying again. A cancelled choice
   must not create a plan (`s02-01-cancel.png`).
3. Confirm a fork from that same reply. Before sending anything, check for the guest
   count, the tent and the unsent note. If the new chat has the wrong history,
   stop here. Otherwise send `Book the hall` once (`s03-01-indoor.png`).
4. Return to the original in the first browser. Check the tent and the unsent note.
   In the second browser open both addresses. Both should contain the guest count,
   only the original the tent and only the new chat the hall. Neither transcript
   should contain the gardener note (`s04-01-original.png`, `s04-02-fork.png`).

## Record

In the [run output](../../README.md#output) distinguish drafts from sent messages.
Record the chosen reply, which decisions each chat retained and each chat's identity.

## Done when

Cancellation and both final conversations have independent results, or the first
blocked decision is recorded.

## Never

Do not make a booking, send the unsent note, delete a chat or use a paid service.

---
title: Finish a half-written order on another device
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  account: same test account on a desk and phone, plus a clean profile for readback
  replies: local text fixture that never places an order
cost: 20
platforms: [linux, macos, windows]
---

## Goal

A buyer starts a request at a desk and finishes it on a phone. The desk tab
stays open. Can the buyer return to the desk without finding the old request
ready to send again?

## Steps

1. In the desk browser, open a completed test chat about lunch. Type `12 lunches`
   without sending. Reload and check the composer. Leave this tab open. Keep
   an unrelated chat with a different draft as a control (`s01-01-desk.png`).
2. In a fresh phone browser, sign in to the same Project and open that chat.
   Record the composer before touching it. If the draft is absent, do not
   retype it and call that a handoff (`s02-01-phone.png`).
3. Correct the phone draft to `14 lunches`. Send it once. Wait for delivery
   and verify the phone composer is empty (`s03-01-sent.png`).
4. Return to the untouched desk tab. Compare the latest sent message and
   composer before typing, after switching to the control chat and back, and
   after reloading. Record any stale text and whether it persists. Verify one
   corrected message, no sent original and the control draft intact
   (`s04-01-desk.png`, `s04-02-reload.png`).
5. In a different chat let the phone pick up `Four small boxes`. Leave it
   untouched. Replace the desk draft with `Ask about vegan choices`. Confirm
   this newer note from a clean profile before continuing. If the phone
   still shows the old request, send it once without editing. Check for
   a conflict prompt and read the draft again after reloading the desk
   and the independent profile (`s05-01-newer.png`, `s05-02-return.png`).
   Sending the old text must not silently discard the other note.

## Record

Keep the [run output](../../README.md#output). Report the still-open tab,
a fresh read and the delivered messages separately. Note which tab had focus.

## Done when

There is evidence for the sent count, both composers and the control, or
the first missing part of the handoff is identified.

## Never

Use only the test conversation. Do not place an order, send from the desk
to check the old draft or use an external model.

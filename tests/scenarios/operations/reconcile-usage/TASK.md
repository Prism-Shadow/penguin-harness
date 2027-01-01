---
title: Check a shift's usage before handing over the report
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  project: disposable Project with no prior usage in the chosen period
  activity: two locally priced test models with distinguishable request totals
cost: 25
platforms: [linux, macos, windows]
---

## Goal

A shift lead needs the activity for just one model, not the whole Project.
Can they identify the right subtotal, switch the display currency and return
to the same set of requests?

## Prepare

Use two models served by the local test provider. Give each a nonzero test
price. Finish one short conversation on one model and two on the other.
Wait for background activity to settle. Record each model's request and token
counts from the usage breakdown. A conversation need not equal one request.
Do not seed the report by writing to the database.

## Steps

1. Open Cost Center. Pick a period that covers all three conversations. Note
   the original preferences, Agent, model filter, units and totals. Check the
   two model rows before filtering (`s01-01-total.png`).
2. Select the first model, then the second. Compare each result with the
   matching row, not the previous screen. Record any mismatch between the
   selected label and the visible figures (`s02-01-first.png`, `s02-02-second.png`).
3. Choose a different display currency. Reopen the report. Record the actual
   scope before reselecting the second model and period if necessary. Check
   that units change but requests and tokens do not (`s03-01-units.png`).
4. Restore the original currency and all models for that period. Reconcile the
   counts with the two subtotals and the starting figures (`s04-01-return.png`).
   If more activity appeared, identify it before attributing a difference to
   the filter.

## Record

Keep the [run output](../../README.md#output) with the selected scope and
figures together. If no amount is displayed, report the unit check as blocked.

## Done when

Both subtotals, the combined total and the unit check have separate outcomes.

## Never

Do not incur a charge, infer an exchange rate from rounded amounts or treat
fixture activity as a real invoice.

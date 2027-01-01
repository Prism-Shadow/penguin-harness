---
title: Read costs in a fixed currency after changing language
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  account: disposable account, with or without recorded usage
cost: 20
platforms: [linux, macos, windows]
---

## Goal

A team lead wants Chinese labels but reports costs in dollars. Does a deliberate choice
survive a language change, and can the lead tell an empty period from free usage?

## Steps

1. Note the original language, currency and selected reporting period. Open Cost
   Center and capture its units, scope and any empty state (`s01-01-period.png`).
2. In Settings select Follow language for currency. Switch from English to Chinese.
   Revisit the same period. Record the selected option, what its help says about
   CNY and any amounts actually displayed as separate observations (`s02-01-follow.png`).
3. Choose USD explicitly. Switch to English and back to Chinese, then reload. Check
   the selection and the report independently. A USD picker beside CNY figures is a
   mismatch (`s03-01-fixed.png`).
4. Restore both preferences and check the original reporting period.

## Record

Keep the displayed labels and a quote or screenshot for each state in the
[run output](../../README.md#output). Mark amount checks untested when there is no usage.

## Done when

The follow and explicit choices have separate verdicts, including any missing report.

## Never

Do not incur costs or treat an empty report as evidence about conversion rates.

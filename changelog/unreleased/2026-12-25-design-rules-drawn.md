# Rules about a page's design, checked in the drawn page

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/ui-rules`, `agent-development`, `ui-gallery`

[中文版](2026-12-25-design-rules-drawn.zh.md)

Six rules about how a page looks are written down once, in Chinese and English, and a program finds their faults in the drawn page.

## Details

- `library/ui-rules/rules` got one file for each rule, with its reason, its exceptions and two small pages, a bad and a good one: one main action, no line with a small shadow, no box in a box, nothing that is the same on every card, no main button that is off without a reason, no words or controls against the side of the page.
- `look.mjs --design` measures them. Agents are not told of them yet.
- Every message of `look.mjs` ends with a fixed id.
- A browser spec of the gallery runs them over the app's own surfaces, against a list of what is there today.

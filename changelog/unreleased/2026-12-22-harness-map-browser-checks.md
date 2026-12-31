# CI runs the Harness Map's browser checks

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `ci`, `landing`
- **PR:** [#2405](https://github.com/Prism-Shadow/penguin-harness/pull/2405)

[中文版](2026-12-22-harness-map-browser-checks.zh.md)

A pull request that changes the landing's code, the UI package or the map's content now runs the Harness Map in Chromium, on Linux, in the job that already tests the landing.

## Details

- The checks measure the page at 1920, 1440, 1024 and phone width, in both languages: every line has to end at its feature and its entry, and no text may be cut, covered or crossed by a line. They also go through the page by mouse, keyboard and address.
- A test holds the page against the repository: what it names exists, every feature has an entry made for it, and every step of an example marks something in sight.
- Blog posts, the docs and the other packages do not start them.
- `pnpm --filter @prismshadow/penguin-landing test:e2e:map` runs the same checks by hand.

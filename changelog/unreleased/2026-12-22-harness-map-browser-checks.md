# CI runs the Harness Map's browser checks

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `ci`, `landing`
- **PR:** [#2405](https://github.com/Prism-Shadow/penguin-harness/pull/2405)

[中文版](2026-12-22-harness-map-browser-checks.zh.md)

A pull request that changes the landing's code, the UI package or the map's content now runs the Harness Map in Chromium, on Linux, in the job that already tests the landing.

## Details

- The checks open all seven views at 1440, 1024 and phone width, go through them by mouse, keyboard and address, and fail when text is cut, covered or crossed by a line.
- A test holds the views against the repository: what they name exists, what matters is drawn, and every address opens on a box.
- Blog posts, the docs and the other packages do not start them.
- `pnpm --filter @prismshadow/penguin-landing test:e2e:map` runs the same checks by hand.

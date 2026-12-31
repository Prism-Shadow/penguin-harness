# The app's stylesheet holds no classes from its tests

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `packages/web`

[中文版](2026-12-24-no-test-classes-in-the-app.zh.md)

Tailwind also read the Web App's tests and browser specs, so class names that only a test mentions ended up in the stylesheet every person loads. They are left out now, and changing a test no longer changes the app. Nothing looks different.

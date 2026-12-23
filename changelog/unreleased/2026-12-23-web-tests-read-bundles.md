# The web tests take a quarter of the time

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `web`, `ci`

[中文版](2026-12-23-web-tests-read-bundles.zh.md)

All web tests took about 2,490 seconds on GitHub and now take 540. Each test file is a process of its own, and nearly every one opened some 13,000 small files of the icon sets, Base UI and the calendar. They are now read from a few bundles, which the first test run in a checkout makes under `node_modules/.cache/web-test-packages`. Another version of a package makes another bundle, and a mocked package stays mocked.

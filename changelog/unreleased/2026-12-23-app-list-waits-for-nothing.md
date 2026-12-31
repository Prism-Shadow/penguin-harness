# The App Center opens while an app is being hidden or shown

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/workbench`, `server`

[中文版](2026-12-23-app-list-waits-for-nothing.zh.md)

The list of apps waited for every app that was being hidden or shown at that moment. On a slow disk the page gave up after 20 seconds and said the network had failed. The list now answers at once, and shows the apps as they were last asked to be.

## Details

- Apps whose names differ in a number are listed as you count them: "Report 2" before "Report 10".

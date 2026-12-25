# The project package exports the chat defaults section its test imports

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `library/project`, `ci`

[中文版](2026-12-23-project-settings-test-export.zh.md)

CI's npm packaging job failed on `main`: a test added with #2334 imports `chat-defaults-section` through the project package, which did not export that path. It does now, beside the other sections of the project settings dialog. Nothing changes in the app.

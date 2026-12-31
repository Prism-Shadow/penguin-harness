# A broken Project config file is named across the top of the page

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `web`

[中文版](2026-12-30-project-config-notice.zh.md)

When a Project's `.project_config.toml` can't be read because of a syntax error, the Web App now says so across the top of every page. The “?” names the file and the line, and Retry reads the file again.

## Details

- Once the file is mended, the open page reads its data again. An open conversation and a running app stay as they are, and so does a page with changes you haven't saved.
- The desktop app's suggestion to install the `penguin` command stands in the same strip.

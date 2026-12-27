# Keep the first draft while Image Studio loads history

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `plugins/multimodal-tools`

[中文版](2026-12-27-image-studio-draft.zh.md)

Fixed a race that cleared a prompt typed just after opening Image Studio.

## Details

- If you have entered a prompt, changed the aspect ratio or added a reference image, the history list fills in without replacing your draft.
- An untouched form still opens the most recent job.

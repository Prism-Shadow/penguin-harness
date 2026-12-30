# An image you sent is still there after Stop or an error

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `core`
- **PR:** [#0](https://github.com/Prism-Shadow/penguin-harness/pull/0)

[中文版](2026-12-30-images-survive-stop.zh.md)

When you stopped a reply before it was whole, or the request failed, the next message brought your earlier text again but not the image you had sent with it. The image now comes along. An image that could not be read is the exception, because it would make every later message fail the same way.

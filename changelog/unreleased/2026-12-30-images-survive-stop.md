# An image you sent is still there after Stop or an error

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2598](https://github.com/Prism-Shadow/penguin-harness/pull/2598), [#2031](https://github.com/Prism-Shadow/penguin-harness/pull/2031)

[中文版](2026-12-30-images-survive-stop.zh.md)

When you stopped a reply before it was whole, or the request failed, the next message brought your earlier text again but not the image you had sent with it. The image now comes along. The exception is an image that could not be read, or a request the provider denied (HTTP 403 or 404, for example a model that takes no images): sending it again would make every later message fail the same way.

# 停止或出错后，已发送的图片仍然保留

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2598](https://github.com/Prism-Shadow/penguin-harness/pull/2598), [#2031](https://github.com/Prism-Shadow/penguin-harness/pull/2031)

[English](2026-12-30-images-survive-stop.md)

此前，在回复完成之前按下停止，或请求出错时，下一条消息只会再次带上先前的文字，不带随它发送的图片。现在图片会一并带上。无法读取的图片，以及被服务商拒绝的请求（HTTP 403 或 404，例如模型不支持图片）除外，否则之后的每条消息都会因它再次失败。

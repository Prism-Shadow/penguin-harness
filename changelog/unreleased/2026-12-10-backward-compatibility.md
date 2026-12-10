# Backward compatibility: Traces whose user images are inline `data:` URLs

- **Date:** 2026-12-10
- **Type:** process
- **Scope:** `core`, `trace`, `web`
- **PR:** [#0000](https://github.com/Prism-Shadow/penguin-harness/pull/0000)

[中文版](2026-12-10-backward-compatibility.zh.md)

## What old shape is tolerated

A Trace written before [#0000](https://github.com/Prism-Shadow/penguin-harness/pull/0000), where a user `image_url` record carries the image as a base64 `data:` URL, on a vision model, with no `[attached image: …]` line in the text. Such a Trace keeps working exactly as before. `GenerativeModel` sends the data URL as it is, so a resumed Session gets the same request bytes. `trace-image` decodes the record, and windowed pages reference it. The chat draws the record's image, because the text has no path line. Nothing is migrated or rewritten: the old records stay inline on disk.

## Scope

`GenerativeModel`'s image assembly (`packages/core/src/llm/generative-model.ts`), the `trace-image` decoder (`library/trace/src/trace-images.ts`, also used by the machine hub's copy), and the chat's image row (`library/session/src/web/chat/message-item.tsx`, which draws the record images only when the text names none).

## Do users need to do anything

No. A one-time rewrite that moves the inline images of existing Traces into their scratchpads was not done. It would need the owner's decision.

## When it can be removed

At 1.0 at the earliest (compatibility code lives until the next major version), and only once no supported Trace carries an inline user image, for instance after such a migration. Removing it means dropping the inline branches of the three readers. Tool-output images are still inline, so the decoder's tool-output branch stays.

# Backward compatibility: 2026-12-10

- **Date:** 2026-12-10
- **Type:** refactor, process
- **Scope:** `server`, `desktop`, `core`, `trace`, `web`
- **PR:** [#2137](https://github.com/Prism-Shadow/penguin-harness/pull/2137), [#2134](https://github.com/Prism-Shadow/penguin-harness/pull/2134)
- **Issue:** [#2126](https://github.com/Prism-Shadow/penguin-harness/issues/2126)

[中文版](2026-12-10-backward-compatibility.zh.md)

## Desktop mode removal

Removing desktop mode ([the change](2026-12-10-desktop-plain-client.md)) keeps three shims so that hot-pushed platforms and installed layers of different ages keep booting together. Nothing on disk changes: `server.lock`, the session rows and the configuration files keep their formats, and nobody needs to act.

### Shims

| Old form | What is kept | Scope | Remove at |
| --- | --- | --- | --- |
| A platform pushed before this change, on a new layer | `config.desktopToken` stays in the HMR handshake (always `null`) and `platform.desktop` stays registered (as `null`), so such a platform passes the handshake and runs as a plain server: no desktop link, so its desktop routes answer as if no app were linked | Layers from this release on | 1.0 |
| A new platform on an older layer | The platform falls back to `platform.desktop` when `platform.desktopLink` is missing, and the relay's port lookup (`shellPortOf`) falls back to `process.parentPort`, so an older desktop app's server keeps its relay | Platforms from this release on | 1.0 |
| The desktop token as the own-origin switch | A layer that predates `PENGUIN_ACCEPT_OWN_ORIGIN` publishes no `acceptOwnOrigin`; the platform then derives it from `desktopToken` as before | Platforms from this release on | With the Penguin Remote transition (0.3.0) |

## Traces whose user images are inline `data:` URLs

### What old shape is tolerated

A Trace written before [#2134](https://github.com/Prism-Shadow/penguin-harness/pull/2134), where a user `image_url` record carries the image as a base64 `data:` URL, on a vision model, with no `[attached image: …]` line in the text. Such a Trace keeps working exactly as before. `GenerativeModel` sends the data URL as it is, so a resumed Session gets the same request bytes. `trace-image` decodes the record, and windowed pages reference it. The chat draws the record's image, because the text has no path line. Nothing is migrated or rewritten: the old records stay inline on disk.

### Scope

`GenerativeModel`'s image assembly (`packages/core/src/llm/generative-model.ts`), the `trace-image` decoder (`library/trace/src/trace-images.ts`, also used by the machine hub's copy), and the chat's image row (`library/session/src/web/chat/message-item.tsx`, which draws the record images only when the text names none).

### Do users need to do anything

No. A one-time rewrite that moves the inline images of existing Traces into their scratchpads was not done. It would need the owner's decision.

### When it can be removed

At 1.0 at the earliest (compatibility code lives until the next major version), and only once no supported Trace carries an inline user image, for instance after such a migration. Removing it means dropping the inline branches of the three readers. Tool-output images are still inline, so the decoder's tool-output branch stays.

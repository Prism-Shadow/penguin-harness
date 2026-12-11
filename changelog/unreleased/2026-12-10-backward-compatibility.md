# Backward compatibility: 2026-12-10

- **Date:** 2026-12-10
- **Type:** refactor
- **Scope:** `server`, `desktop`
- **PR:** [#2137](https://github.com/Prism-Shadow/penguin-harness/pull/2137)
- **Issue:** [#2126](https://github.com/Prism-Shadow/penguin-harness/issues/2126)

[中文版](2026-12-10-backward-compatibility.zh.md)

Removing desktop mode ([the change](2026-12-10-desktop-plain-client.md)) keeps three shims so that hot-pushed platforms and installed layers of different ages keep booting together. Nothing on disk changes: `server.lock`, the session rows and the configuration files keep their formats, and nobody needs to act.

## Shims

| Old form | What is kept | Scope | Remove at |
| --- | --- | --- | --- |
| A platform pushed before this change, on a new layer | `config.desktopToken` stays in the HMR handshake (always `null`) and `platform.desktop` stays registered (as `null`), so such a platform passes the handshake and runs as a plain server: no desktop link, so its desktop routes answer as if no app were linked | Layers from this release on | 1.0 |
| A new platform on an older layer | The platform falls back to `platform.desktop` when `platform.desktopLink` is missing, and the relay's port lookup (`shellPortOf`) falls back to `process.parentPort`, so an older desktop app's server keeps its relay | Platforms from this release on | 1.0 |
| The desktop token as the own-origin switch | A layer that predates `PENGUIN_ACCEPT_OWN_ORIGIN` publishes no `acceptOwnOrigin`; the platform then derives it from `desktopToken` as before | Platforms from this release on | With the Penguin Remote transition (0.3.0) |

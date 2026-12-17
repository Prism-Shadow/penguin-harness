# Stage a pinned release with a Linux x64 runtime plugin

- **Date:** 2026-12-18
- **Type:** process
- **Scope:** `scripts`, `runtime`

[Chinese](2026-12-18-runtime-plugin.zh.md)

The release tooling can now package Node.js 24 or newer with a bootstrap entry for Linux x64. The bundled Node can prepare a release in an empty directory without a system Node installation.

The bootstrap verifies the SHA-512 pins in the manifest and reuses verified downloads. It does not choose an active Home, switch the running server, or change the default installer.

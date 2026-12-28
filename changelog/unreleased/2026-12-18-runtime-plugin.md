# Package Node.js for Linux x64

- **Date:** 2026-12-18
- **Type:** process
- **Scope:** `scripts`, `runtime`

[Chinese](2026-12-18-runtime-plugin.zh.md)

`library/runtime/node/scripts/pack.mjs` packages the supplied Node.js executable (24 or newer), licenses and package metadata. It writes the archive and its SHA-512 pin in `runtime.json` for the release composer.

The runtime does not install Harness. Changing the installer no longer requires repackaging Node.js.

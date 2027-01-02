# Unify HTTP static file serving, add WebSocket response chunking, and harden plugin admission

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/http`, `library/workspace`, `library/workbench`, `library/plugin`, `library/session`, `packages/server`, `packages/web`, `packages/docs`
- **PR:** [#2093](https://github.com/Prism-Shadow/penguin-harness/pull/2093)

[中文版](2027-01-02-http-static-ws-chunking.zh.md)

Replaced hand-rolled static file serving, ETag generation, `If-None-Match` parsing, and byte-range parsing (`library/workspace/src/byte-range.ts`) with `@remix-run/response/file`, `@remix-run/headers`, and `etag` behind `@prismshadow/penguin-library-http/static-files` (single-handle disk streaming without TOCTOU, weak ETags aligned with `hono/compress`, `If-Range`, and `HEAD` length consistency). Replaced custom JSON and static compression with `hono/compress` while marking byte-ranged Workspace streams `no-transform`, and switched Harness Map's external dependency count from a hard failure limit to report-and-track only.

Added bounded single-layer WebSocket response chunking (`x-chunk: 1`, 16 KiB `ResponseChunkFrame`, 16M-char cap) with send-queue backpressure, stall timeout (`504`), mid-stream error framing (`502`), oversized rejection (`413`), and pre-read binary rejection (`415`).

Bounded `user:*` event channels to 64 events / 64 KiB with workbench invalidation on `resync_required`, and rejected symlinks and special files during plugin directory vetting and zip archive upload.

# Backward compatibility: market documents that still carry `cover`

- **Date:** 2026-12-08
- **Type:** process
- **Scope:** `server`, `landing`
- **PR:** [#2073](https://github.com/Prism-Shadow/penguin-harness/pull/2073)

[中文版](2026-12-08-backward-compatibility.zh.md)

## What old shape is tolerated

A plugin market document (schema 1) whose plugin entries still carry `cover { src, thumb?, tone? }`. The community repository's published `assets/plugins/market.json` carries it today. Since [#2073](https://github.com/Prism-Shadow/penguin-harness/pull/2073) a cover is drawn by the page, or is one of the plugin's own screenshots named by the new `coverShot`, so the server and the public site's build ignore the field without a word: it is not checked, not kept and not answered (`/api/plugins/market` no longer names any cover, and the picture route no longer serves a cover's path). A document is never refused because of its `cover`, whatever shape it has. The embedded copy, `library/plugin/src/builtin-market.json`, no longer carries `cover`, and `scripts/sync-market-assets.mjs` drops it when it refreshes that copy.

## Scope

The server's market document reader (`library/plugin/src/market.ts`) and the public site's build-time reader (`packages/landing/scripts/hub/market.mjs`), for the published document, a local `PENGUIN_MARKET_DOC` and the embedded copy.

## Do users need to do anything

No.

## When it can be removed

Once the community market document no longer carries `cover`, and at the latest by 1.0 (compatibility code lives until the next major version). Removing it means making `cover` an unknown key like any other, which the readers already ignore; only the notes at the two code sites go.

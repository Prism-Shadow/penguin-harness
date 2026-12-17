# Plugin downloads show live byte progress, stall-cut, and require consent

- **Date:** 2026-11-26
- **Type:** fix
- **Scope:** `server`, `web`
- **PR:** [#1952](https://github.com/Prism-Shadow/penguin-harness/pull/1952)

[中文版](2026-11-26-plugin-install-progress-and-consent.zh.md)

Npm-backed release-asset installs used to be capped by a fixed clock with no byte progress, and Agent creation or organization passes could download or update plugins without an explicit user action.

## Details

- **Server — npm-backed release assets:** Release-channel assets on npm-backed deployments are now fetched by the server itself (through the server's `fetch`, honoring server-side outbound proxy and CA trust settings rather than `.npmrc` proxy/CA settings) into exclusive per-attempt staging files under `<prefix>/.staging/`, reporting live byte progress over the install stream (matching the byte progress the no-npm direct path already reported). Downloads enforce https/loopback redirect checks without imposing a hardcoded size ceiling or local unpack clock limit (so multi-gigabyte plugins can stream and unpack cleanly), verify the pinned sha512 digest and stream only `package.json` from the tarball to check package identity in constant memory before promoting to an immutable content-addressed archive in `<prefix>/archives/`, and verify npm's lockfile record and installed manifest afterward.
- **Server — stall detection and cleanup:** Release-asset downloads (both npm-backed and no-npm direct installs) have no absolute duration limit and cut only after 30 s without incoming network bytes, failing over to the next mirror. Partial or rejected staging downloads are always removed before promotion; if npm fails or post-checks refuse an install, unreferenced archives promoted by that attempt are removed while preserving any intact pre-existing install. Registry metadata lookups keep absolute timeouts, and npm's registry install window is widened to 10 minutes to catch wedged processes rather than slow links.
- **Server & CLI — explicit consent:** Creating an Agent no longer downloads library `defaultInstall` plugins unless `defaultPlugins: true` is requested. The CLI now takes `--default-plugins` to opt in, always sends an explicit `defaultPlugins` boolean (so older servers also receive `false` when omitted), and retains `--no-default-plugins` as a deprecated compatibility alias. Organization reconciliation reports available updates without running automatic updates.
- **Web — unified bottom-right download dock:** Plugin batch installs on the Plugins page and Sandbox backend prompts now share a non-blocking bottom-right download dock showing structured install reasons, per-machine grouping, live byte progress, a compact folded progress bar, distinct local installed vs. remote queued outcomes, and failure recovery actions (retry, configure Plugin Sources, or hand off to an Agent).

# The agent browser leaves no avoidable automation traces in the page

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `browser-automation`
- **PR:** [#2107](https://github.com/Prism-Shadow/penguin-harness/pull/2107)

[中文版](2026-12-09-browser-footprint.zh.md)

The page scripts behind `penguin browser` (the scan, the change monitor, the click and typing helpers) now run in an isolated world of the tab's main frame, made with `Page.createIsolatedWorld` and made again after a navigation. They share the page's DOM but none of its JavaScript globals, so `window.__penguinTm`, `window.__penguinSnap` and the scan's `window._lci` no longer appear in the page, and what the monitor keeps between two calls stays out of the page's sight. Only the agent's own `exec` script still runs in the page's world, where it sees the page's state; its helpers and its own `var` and function declarations stay inside it.

- The scan no longer writes an `id="_ljq<n>"` into a list container that has none: the `[FAKE ELEMENT] … selector: "…"` hint names such a container by its path from the nearest ancestor with an id (for example `#main > section:nth-child(3) > ul:nth-child(1) > li.row`), which still finds every item in an exec.
- Our own page reads (the scan, the monitor, the load wait, the viewport measurement) no longer run as a user gesture, so they no longer give the page user activation. `exec` still runs as one, so its popups and clipboard writes keep working.
- No backend turns on the `Runtime`, `Console` or `Log` domain of a page. Raw `penguin browser cdp` now refuses `Runtime.enable`, `Runtime.addBinding`, `Console.enable`, `Log.enable` and `Debugger.enable` with 403 `cdp_refused` on every backend, and the hub refuses them for its machines.
- The real-Chromium page-script tests launch Chromium with `--password-store=basic`. Without it, on a machine whose session bus has no keyring that answers, the first HTTP request waited forever on the cookie key and every CDP command behind it timed out.
- A new real-Chromium test checks from the page's own JavaScript that a scan, typing, a click and an exec add no global, write no attribute, trigger no console serialization and, for the scan, give no user activation.
- Skill: the cross-origin iframe recipe says where `contextId` comes from and that the three domains are refused.

# Your own Chrome relays no network events, and refuses dropped files

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `browser-automation`, `browser-extension`
- **PR:** [#2225](https://github.com/Prism-Shadow/penguin-harness/pull/2225)

[中文版](2026-12-11-chrome-relay-no-network-events.zh.md)

The PenguinHarness Browser extension and the server now apply one event rule to the user's own Chrome: no `Network` or `Audits` event of a driven tab is relayed, whatever events a command asks for. The extension leaves such names off a tab's relayed list and drops any that arrive; the server drops them on receipt, so an extension released before this change is held to the rule too. A machine relay already dropped `Network` events and now drops `Audits` events as well.

The raw CDP refusals also line up between the two sides, on the user's Chrome and through a machine relay:

- `Network.loadNetworkResource` is refused.
- `Input.dispatchDragEvent` whose drag data names files is refused, as `DOM.setFileInputFiles` already was. A drag without files still goes through.
- The extension now refuses `Network.clearBrowserCache`, which the server already refused.

The built-in browser is unchanged.

# Balances and a model's protocol detection send a group's key only to the group's address

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `model`, `project`, `platform`, `web`, `docs`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2396](https://github.com/Prism-Shadow/penguin-harness/pull/2396)

[中文版](2026-12-23-group-key-own-address.zh.md)

The Models page no longer sends a group's key to the provider's balance endpoint when the group's requests go to another address. A DeepSeek, TokenDance or Penguin Go group pointed at a gateway shows "—" with the reason, and nobody is asked.

## Details

- What counts is the origin (scheme, host and port) of the address a request of the group uses: its base URL, else the server's `DEEPSEEK_BASE_URL`, else the provider's own. `GET …/models/balance` answers with the new error code `custom_base_url` elsewhere.
- Penguin Go is asked at the origin its group is on: `https://go.penguin.ooo`, `https://token.penguin.ooo` or `PENGUIN_GO_ORIGIN`. It used to be asked at `PENGUIN_GO_ORIGIN` wherever the group was.
- Detecting the protocol of a model at a new base URL sends the group's key only to the group's own origin. **Detect** in a group's own settings is unchanged: it sends the stored key to the address typed there.
- A ModelScope model with a base URL of its own on another origin no longer receives the group's access token.

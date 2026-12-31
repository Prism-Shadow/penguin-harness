# Balances and a model's protocol detection send a group's key only to the group's address

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `model`, `project`, `platform`, `web`, `docs`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2396](https://github.com/Prism-Shadow/penguin-harness/pull/2396)

[中文版](2026-12-23-group-key-own-address.zh.md)

The Models page no longer sends a group's key to the provider's balance endpoint when the group's requests go to another address. A DeepSeek, TokenDance or Penguin Go group pointed at a gateway shows "—" with the reason, and nobody is asked.

## Details

- The balance uses the key and the address a request of the group uses: the group's base URL, else the server's `DEEPSEEK_BASE_URL`, else the provider's own. Only the origin counts (scheme, host and port), so another path or spelling of the provider's address is asked as before.
- `GET …/models/balance` answers such a group with the new error code `custom_base_url`. A cached reading is not served to it either.
- Penguin Go is asked at the origin its group is on: `https://go.penguin.ooo`, `https://token.penguin.ooo` or `PENGUIN_GO_ORIGIN`. It used to be asked at `PENGUIN_GO_ORIGIN` wherever the group was.
- Detecting the protocol of a model at a new base URL no longer sends the group's key there, unless the URL is on the group's own origin. The model's own key still goes along. **Detect** in a group's own settings is unchanged: it sends the stored key to the address typed there.
- A ModelScope model with a base URL of its own on another origin no longer receives the group's access token. It did on vLLM's protocol and on the image, speech and transcription ones.

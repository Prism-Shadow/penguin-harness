# RSI Experiment Workbench

[中文](README.zh.md)

Optional App Center workbench (`@penguinharness/rsi-experiment-workbench`, workbench ID `rsi-experiment`) adapted from [penguin-harness-apps#48](https://github.com/Prism-Shadow/penguin-harness-apps/pull/48) to talk to L3 `@prismshadow/rsi-server`'s `/console/v1/*` API.

## Security & Configuration

- Connects to an independent L3 `rsi-server` (`127.0.0.1:7373` by default) using a scoped `console` token (`l3_url` + `console_token`).
- Resolution order: saved `l3-config.json` (`0600`, in the Agent's workbench `stateDir`), then `PENGUIN_RSI_L3_URL` + `PENGUIN_RSI_CONSOLE_TOKEN`, then the local loopback-only handoff file written by `penguin rsi up --driver codex` (`~/.penguin/rsi-server/workbench-handoff.json` or `PENGUIN_RSI_HANDOFF_FILE`). Clicking **Disconnect** persists a local opt-out so the workbench stays disconnected until you reconnect.
- Credentials are never exposed to the iframe UI. Fails closed (`503`) when unconfigured; requires `https://` for non-loopback `l3_url` endpoints.
- Supports `pull` and `push`-only sources, installed Skill selection, synced session browsing with one-click `pr48_legacy` benchmark extraction, copyable Codex task prompts, `target_harness` (black-box) and `platform_mirror` (gray-box) evaluation environments, four-stage experiment execution with SSE streaming, Ed25519 `VerificationProof` verification, Skill deployment/override/rollback, and `proof-bundle` export.

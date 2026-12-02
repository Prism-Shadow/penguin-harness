# Bundled ripgrep (`rg`) PATH fallback and `read-only` approval guidance

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `cli`, `server`, `web`, `desktop`, `sandbox-wsl`
- **PR:** [#2038](https://github.com/Prism-Shadow/penguin-harness/pull/2038)
- **Issue:** [#2036](https://github.com/Prism-Shadow/penguin-harness/issues/2036)

[中文版](2026-12-02-bundled-ripgrep-fallback.zh.md)

PenguinHarness now bundles prebuilt `rg` (`@vscode/ripgrep`) as a tail `PATH` fallback for `exec_command` and hook scripts, and clarifies in the composer's permission picker and CLI `--approve` help that `read-only` approval mode still prompts before shell commands.

## Details

- **Bundled `rg` fallback**: `@prismshadow/penguin-core`, `@prismshadow/penguin-cli`, the desktop application, standalone and universal release archives, and pushed HMR / machine-install archives now carry `@vscode/ripgrep` (along with both Microsoft's wrapper `LICENSE` and upstream ripgrep's `LICENSE-RIPGREP-MIT`). Command sessions and hook scripts append the resolved `rg` directory at the end of `PATH` after login-profile setup (`sh`/`bash`/`zsh`/…, `fish`, `nu`, and environment-assembled `pwsh`/`cmd`), so any `rg` already installed on the host `PATH` wins while clean Linux, macOS, and Windows machines resolve the bundled binary. When an installation sits under `/tmp` on Linux (such as an AppImage mount hidden by bubblewrap's private `/tmp`) or inside a path containing the platform `PATH` delimiter, the binary is staged into the user's cache directory so confined `read-only` and `workspace-write` sandboxes can execute it. Tool schemas and the system prompt are unchanged.
- **WSL2 sandbox distro**: `@penguinharness/sandbox-wsl` now installs native Linux `ripgrep` in both its Ubuntu and Alpine base provisioning lists and verifies `rg` in its diagnostic check.
- **Permission picker and CLI help**: When a Session uses `approvalMode: "read-only"`, `PermissionSelect` now explains (via tooltip, menu note, and per-item `aria-describedby`) that `Approve read-only` auto-approves read-only tools alone while `exec_command` requires approval, and points to the selectable `Read Only` sandbox preset (disclosing its tool auto-approval and any network-access widening) or admin sandbox enablement only when available for the current user and machine. CLI `--approve` help carries the matching clarification in English and Chinese.

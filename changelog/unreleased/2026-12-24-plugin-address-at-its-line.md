# A refused plugin address says so at its line

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/setting`, `plugins/sandbox-wsl`

[中文版](2026-12-24-plugin-address-at-its-line.zh.md)

On the plugin sources, the words about a refused address stood above the whole list. They now stand under the address they are about.

## Details

- The package mirror of the WSL sandbox is explained in the page's language too when its address is refused.
- After **Save** or **Reset** in a plugin's options, the cursor returns to the field you edited last. It used to be lost with the buttons.
- The explanation of the plugin index shows its first sentence. The rest is behind the "?", so on a phone with large text the addresses are no longer a screen further down.

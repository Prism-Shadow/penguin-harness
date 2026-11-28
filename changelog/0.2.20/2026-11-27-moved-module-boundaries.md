# The module boundaries hold where the server's modules moved

- **Date:** 2026-11-27
- **Type:** fix
- **Scope:** `core`, `server`, `web`

[中文版](2026-11-27-moved-module-boundaries.zh.md)

The server's machine, terminal and sandbox domains moved into their library packages, and the
checks that watch them moved with them, so the rules keep reading the code they used to:

- An interface class can pin its key in the interface table (`@Interface("<module>#<Name>")`),
  and a data type can pin its key the same way (`@pinnedKey "<module>#<Name>"` on its
  declaration). The moved interfaces — `MachineSession`, `Machines`, `MachineSessionForward`,
  `RemoteTerminals`, `Sandbox`, `Terminals` — and the transport's contract types carry the
  keys the server-published tables already wrote, so a hot update from an earlier build still
  adopts the held SSH sessions, and a plugin whose manifest names the old keys still loads.
- The public `/api` types export `MachineUninstallRequest` again.
- Tailwind scans the moved web halves (`library/*/src/web`), and the gallery's typecheck maps
  the internal hub they compile against, so the wide-screen and height utilities the machine
  and workspace markup spell reach the stylesheets.
- The transport boundary guard scans the moved implementation and the server's re-export shim,
  the web module manifest registers the terminal's web half again (its entry, allowed imports,
  bilingual copy and unit tests all checked), the form, shortcut, menu, native-title and
  clipboard guards read the moved files, and coverage counts them.
- The upgrade, checkout-image, shipped-image and pty-module entry points keep their old
  signatures and default to this server's own pushed-build reader, writer and unpacker.

==> changelog/0.2.20/2026-11-27-moved-module-boundaries.zh.md <== placeholder

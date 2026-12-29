# Keep chat usable when a file preview stops responding

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `library/workbench`, `library/workspace`, `packages/server`, `packages/web`

[中文版](2026-12-29-isolated-workbenches.zh.md)

Files opened each preview on a separate site. In browsers with site isolation, users could keep typing in chat and switch files while a preview was busy. If the page stopped answering, Files closed it and showed a read-only excerpt when it could read the file as text.

## Details

- A static workbench page could opt in with `isolated: true` on its tab. File previews required this option and the matching page SDK. Without a separate site, Files kept the original available instead of loading the page on the app site.
- The page could read the chosen file, stage a reference and propose a text edit. Files asked for confirmation and checked the file version before writing.
- A local server used dedicated subdomains of `localhost`. Remote deployments needed wildcard routing and TLS on a separate preview site.

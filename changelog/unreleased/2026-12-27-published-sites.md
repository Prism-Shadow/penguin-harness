# Separate links for each published Workbench version

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `server`

[中文版](2026-12-27-published-sites.zh.md)

The `published-sites` command gave each deployment of a static directory a new URL on an existing host. Visitors could open the app with the author's Harness offline.

## Details

- `deploy` accepted a browser build directory or an extracted Slides site. It copied new files without loading the whole site into memory.
- Rebuilding the input directory left earlier versions intact. Identical files shared storage across deployments.
- `withdraw` removed one version from the host and freed files no other version used. It left visitors' saved copies intact.

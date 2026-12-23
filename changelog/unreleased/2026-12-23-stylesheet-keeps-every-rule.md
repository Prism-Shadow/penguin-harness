# A build no longer loses one of its styles by chance

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `scripts`, `web`, `ui`, `docs`, `landing`

[中文版](2026-12-23-stylesheet-keeps-every-rule.zh.md)

About one build in 150 came out with a single style missing, such as the background of a field in dark mode, and nothing said so. [Lightning CSS](https://github.com/parcel-bundler/lightningcss/issues/1235), which makes the stylesheets small, drops a rule now and then. Each stylesheet is now made small twice, in two separate processes, and used only when both results are the same. When they differ, the build names the missing part and tries again; when no two results agree, it fails.

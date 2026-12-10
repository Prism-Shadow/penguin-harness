# Bold in Chinese posts closes after full-width punctuation

- **Date:** 2026-12-08
- **Type:** fix
- **Scope:** `landing`, `docs`, `ui`
- **PR:** [#2078](https://github.com/Prism-Shadow/penguin-harness/pull/2078)

[中文版](2026-12-08-landing-cjk-emphasis.zh.md)

Bold written as `**…。**每个` on the blog, the RFC pages, the Hub and the docs site now renders as bold instead of showing literal asterisks. The sites' Markdown pipeline (`SITE_REMARK_PLUGINS` in `@prismshadow/penguin-ui`) now applies the CJK-friendly emphasis rule, so a closing `**` after full-width punctuation can end a span when a CJK letter follows. The rest of the sites' dialect is unchanged.

A landing test renders a bold that closes after `。` and one around `「引号」` and checks both become `<strong>`.

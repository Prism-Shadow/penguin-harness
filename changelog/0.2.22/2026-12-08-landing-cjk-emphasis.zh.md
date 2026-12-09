# 中文文章里的加粗可在全角标点后收束

- **Date:** 2026-12-08
- **Type:** fix
- **Scope:** `landing`, `docs`, `ui`
- **PR:** [#2078](https://github.com/Prism-Shadow/penguin-harness/pull/2078)

[English](2026-12-08-landing-cjk-emphasis.md)

博客、RFC 页面、Hub 与文档站里写成 `**……。**每个` 的加粗，现在渲染为粗体，不再露出星号。站点的 Markdown 管线（`@prismshadow/penguin-ui` 的 `SITE_REMARK_PLUGINS`）改用 CJK 友好的强调规则：全角标点之后的收束 `**`，只要后面紧跟中日韩文字，就能结束加粗。站点其余的 Markdown 方言不变。

landing 新增测试：渲染以 `。` 收束的加粗与 `「引号」` 两侧的加粗，检查二者都成为 `<strong>`。

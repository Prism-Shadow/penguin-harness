# Chrome 扩展：安装时不再申请网站访问权限，导入 Cookie 时在你允许后再申请

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `browser-extension`, `docs`
- **PR:** [#2175](https://github.com/Prism-Shadow/penguin-harness/pull/2175)

[English](2026-12-11-extension-optional-host-permissions.md)

PenguinHarness Browser 扩展安装时不再申请访问所有网站的权限。此前申请这项权限的更新会被 Chrome Web Store 转入深度审核。

- manifest 中的 `cookies` 权限与主机权限 `*://*/*` 移入 `optional_permissions` 与 `optional_host_permissions`。只有经扩展导入 Cookie 需要它们；配对、驱动标签页与截图从来不需要。
- 在导入的确认页上点**允许**时，扩展在这次点击中向 Chrome 申请这两项。Chrome 询问而用户拒绝时，导入以 `import_declined` 被拒，页面说明 Chrome 没有授予权限。授予后 Chrome 会保留，之后的导入只由确认页询问。
- 缺少其中任何一项时，扩展拒绝读取，而不是交出 Chrome 仍允许它看到的少量 Cookie。
- 文档的内置浏览器页说明了扩展何时申请这两项权限。

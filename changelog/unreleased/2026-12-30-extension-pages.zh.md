# Chrome 扩展的弹窗和设置页与应用外观一致

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `browser-extension`

[English](2026-12-30-extension-pages.md)

Chrome 扩展 PenguinHarness Browser 的页面现在与应用外观一致，浅色和深色都是。弹窗先显示当前标签页：你可以把它交给 Agent、收回它，或在 Agent 使用时接管。

## 细节

- 弹窗里用一个开关暂停所有 Agent。
- 服务器请求 Chrome 的 Cookie 时，两个回答都不会突出显示，只按回车键也不会作出回答。
- 地址或配对码不对时，原因显示在对应的输入框下方。
- 语言和主题在扩展的设置页里选择，弹窗里不再有这两个开关。
- 扩展向 Chrome 申请的权限没有变化。

# 页面设计规则，在画出来的页面上检查

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/ui-rules`, `agent-development`, `ui-gallery`

[English](2026-12-25-design-rules-drawn.md)

六条关于页面外观的规则用中英文各写一次，由程序在画出来的页面上找出违反之处。

## 细节

- `library/ui-rules/rules` 里每条规则一个文件，写明理由、例外，并附一好一坏两个小页面：只有一个主操作；不用边线加小阴影；框里不套框；每张卡片都一样的信息不写在卡片上；主按钮不能按时要说明原因；文字和控件不紧贴页面侧边。
- `look.mjs --design` 检查这些规则。目前还不会告诉 Agent。
- `look.mjs` 的每条提示末尾都有固定的 id。
- 图库的一个浏览器测试用这些规则检查应用自己的界面，并与现有问题清单对照。

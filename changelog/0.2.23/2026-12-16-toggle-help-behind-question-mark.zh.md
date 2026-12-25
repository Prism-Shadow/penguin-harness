# Web：开关的说明收进名称旁的「?」

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `ui`, `web`, `library/session`, `library/project`, `library/model`
- **PR:** [#2272](https://github.com/Prism-Shadow/penguin-harness/pull/2272)

[English](2026-12-16-toggle-help-behind-question-mark.md)

开关的说明不再常显在名称下方，而是收进名称旁的圆圈「?」，悬停或点按即展开：

- 输入区「+」菜单的「上传原图」，点按名称仍可切换开关；
- 项目设置 › 安全策略里的「启用策略」；
- 模型配置弹窗里的「快速模式」，此前说明写在标签的悬停提示里，开启时还常显在开关下方；
- 插件清单里带 `hint` 的开关字段，`hint` 并入该字段「?」里的说明。

开关行名称下方只留当前状态（如为何暂不可切换、此刻在用什么）或提醒。`ToggleRow` 的 `hint` 属性改名为 `status`；新增菜单面板里的开关行 `MenuToggleRow`；`SettingRow` 新增 `info`。Web App 新增一项守卫测试：手工拼出「开关 + 名称 + 说明」或带常显说明的复选框时报错。

## 细节

- 设计：[penguin-harness-design #733](https://github.com/Prism-Shadow/penguin-harness-design/pull/733)。

# 逐步查看插件安装进度

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `plugin`, `web`
- **PR:** [#2304](https://github.com/Prism-Shadow/penguin-harness/pull/2304)

[English](2026-12-18-plugin-install-progress.md)

插件安装导引用分段进度条替代了图标外的旋转圆环，每一段对应一个安装步骤。服务器提供下载总量时，下载行显示实际百分比。其他步骤和总量未知的下载只显示进行中的动效。

页脚左侧的「取消」按钮增加了停止图标，右侧的「在后台继续」会关闭导引并继续安装。安装中途重新打开导引，也能在服务端完成后看到安装结果。

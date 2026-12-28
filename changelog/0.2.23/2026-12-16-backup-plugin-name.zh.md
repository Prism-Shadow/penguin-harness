# 插件：备份插件名为「备份」，随构建自带的服务端模块自报名称

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `library/plugin`, `library/setting`, `plugins/backup`
- **PR:** [#2270](https://github.com/Prism-Shadow/penguin-harness/pull/2270)

[English](2026-12-16-backup-plugin-name.md)

备份插件的服务端在插件页和「设置 › 插件 › 模块请求」中显示为包名 `backup`，被归在「其他」下，用的是默认图标。插件库只列出带 Skill、钩子包、MCP 服务器或 Workbench 的插件；随构建自带、只带服务端模块的包要有内嵌索引条目才有名称，而 `backup` 没有。现在这类包由包自身描述，插件名定为「备份」（英文 Backup）。

## 细节

- 注册表列表（`GET /api/plugins/registry`）也列出本构建自带、插件库和各索引都没有列出的服务端模块。每一行都取自包本身：npm 字段、卡片上的中英名称与描述、卡片的分类和图标。管理员从链接或 zip 安装的服务端模块原本就这样列出，现在也会带上卡片的分类。
- 插件页按卡片显示这类包：备份显示为「备份」，归在「办公效率」下，带有自己的图标、描述和版本；详情中显示卡片描述。
- 模块请求的每一行先从插件库取名称和图标，没有时取注册表列表，最后才用包名。列表等两处都读完后再显示，因此名称不会先显示为包名再改变。
- 备份插件的卡片标题改为「备份」/ Backup；设置页名称仍为「备份与迁移」/ Backup & move。
- 设计：[penguin-harness-design #731](https://github.com/Prism-Shadow/penguin-harness-design/pull/731)。

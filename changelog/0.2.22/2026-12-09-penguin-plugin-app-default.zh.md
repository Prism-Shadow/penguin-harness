# 应用即带工作台的插件包，从 CLI 构建并安装

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `cli`, `server`, `desktop`, `skills`, `web`
- **PR:** [#1973](https://github.com/Prism-Shadow/penguin-harness/pull/1973)

[English](2026-12-09-penguin-plugin-app-default.md)

在 PenguinHarness 里让 Agent 做一个应用、工具或页面时，`penguin-plugin` Skill 现在会把它做成带工作台的
插件包，添加到这个 Agent 上，并在应用中心留下它的图标。以前它只是在某个 Agent 的 State 里写一个单独的
工作台。现在每一步都有 CLI 命令，Agent 可以自己完成，桌面端也不例外。

## 细节

- `penguin plugin build [directory]` 用 PenguinHarness 自带的生成器（`penguin-kit build`）写出包的
  `ifaces.json`，包不需要 `node_modules`，也不需要 npm 或网络。随后它按插件库的方式读取这个包，并列出包里
  有什么。桌面端在 CLI 旁边附带了这个生成器；以单个文件推送到机器上的 CLI 没有生成器，会直接说明。
- `penguin plugin link` 接受任何类型的插件，包括只含工作台、Skill、钩子或 MCP Server 的包。以前它拒绝一切
  不带服务端模块的包，报错却说这个包这几样都没有。这样的链接在插件库中只列一次、标为链接，不会因为缺少它本不
  需要的入口文件而报故障。链接或安装这样的包之后，CLI 会提示下一步用 `penguin agent plugin add`。
- `penguin plugin install <directory> --overwrite` 在同一版本下也会替换不含服务端模块的包，所以在没有 npm 的
  服务端上，改过的包也能重新上传。
- `penguin-plugin` 的检查脚本新增 `--sync <package_dir> <agent_id>`，每次改动后只需运行这一步：它构建包、
  链接或上传、再次添加到 Agent（这会重写 Agent 上的副本，所以链接的插件包改动后不必换版本就能同步过去），
  再逐个检查工作台：`error: null`、有标签页、没有提示，并且应用中心里有它的图标。
- 这个默认可以改：只要一个 Agent 上的工作台，或者不要应用中心图标，照说即可。撤销以插件包为准：
  **历史版本 → 恢复**只恢复已安装的副本，所以 Skill 会在下次同步前把恢复出的文件写回包里。移除应用用
  `penguin agent plugin rm`，它保留工作台的数据目录，除非用户要求加 `--delete-data`。
- 新对话页的**构建新应用**与应用中心的**用 AI 创建应用**改为请求新的默认做法。

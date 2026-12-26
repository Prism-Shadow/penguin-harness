# 插件导入装到所看的机器上，并支持 .tgz

- **Date:** 2026-12-08
- **Type:** fix
- **Scope:** `web`, `server`, `cli`, `ui`
- **PR:** [#2079](https://github.com/Prism-Shadow/penguin-harness/pull/2079)

[English](2026-12-08-plugin-remote-install.md)

**导入插件**装进插件页所显示机器的插件库。页头选中某台机器时，链接、npm 包名和上传的文件都经那台机器的连接发送，由那台机器获取、解包并保存插件包。**Agent 安装**用那台机器的默认 Agent 打开对话，弹窗标题与提示写明机器名，机器上插件的**用 AI 修复**也在那台机器上打开。此前不论页头选的是哪台机器，导入都装进本服务端的插件库。

导入弹窗的文件标签页（原 **zip**）与 `penguin plugin install <file.tgz>` 接受 `npm pack` 生成的 tarball，例如发布页的 `.tgz`。服务端用 npm 自己的解析器读取上传的 tarball，在上传上限内分段解压；CLI 先把它解包到临时目录。两者都拒绝会落到包外的路径。

服务端拿不到链接时，报告链接的主机无法访问（`github.com could not be reached for the link …`），不再说 npm registry 没有答复。

`penguin agent plugin add <plugin...> --agent-id <id>` 与 `penguin agent plugin rm <plugin> --agent-id <id>` 在 Agent 上安装、卸载插件库中的插件。Agent 插件接口接受插件名，也接受 `penguin plugin list` 打印的 npm 包名。`penguin plugin install` 完成后提示的下一步改为 `penguin agent plugin add`。

Agent 上的副本比插件库新的插件（例如插件库换成了旧版本），在该 Agent 的插件页显示**比插件库新**，悬停说明写明插件库的版本，提供**改用插件库版本**，其确认写明将装上的版本，以及 Agent 上较新的副本将被替换。插件库的安装仍从不改动 Agent 上的副本。**可更新**同样写明插件库的版本。

菜单行被截断的文字，完整内容显示在菜单旁，不再盖住下一行；行贴着窗口右缘时，提示改到左侧。新建 Agent 与员工弹窗里的插件选择器，搜索无结果时显示「没有匹配的插件」。

中文界面中，插件页、插件市场与 Agent 插件页里的插件、Agent 或机器名，只在与中文相接且自身为拉丁字母或数字时才前后留空格：中文名与前后文字直接相连（「卸载默认自进化工具包」，而「卸载 LlamaFactory」）。

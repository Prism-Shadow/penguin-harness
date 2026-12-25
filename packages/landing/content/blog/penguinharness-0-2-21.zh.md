---
title: "PenguinHarness 0.2.21：远程机器用上你自己的浏览器、自进化工作台改为插件、统一的下载面板"
date: 2026-12-04
category: news
excerpt: "远程机器上的对话用上你自己的浏览器；Agent 浏览器可以设定页面尺寸，页面真的按这个尺寸排版；自进化工作台改由内置插件提供，Benchmark 归各个 Agent 所有；插件下载在统一的下载面板里显示字节进度；应用中心新增「任务管理器」。此外还有一批修复：较旧 Linux 系统上的终端、更稳定的服务端，以及连不上的机器上照常可读的对话。"
---

PenguinHarness 0.2.21 发布了。**远程机器上的对话现在用你自己的浏览器**：桌面应用的内置浏览器，或你配对的 Chrome，经本服务端的连接转给机器使用。Agent 浏览器可以设定固定的页面尺寸，页面按这个尺寸排版。自进化工作台改由内置插件 `@penguinharness/rsi-workbench` 提供，Benchmark 归各个 Agent 所有。插件下载统一显示在下载面板里，带字节进度，只在你要求时才开始；应用中心新增「任务管理器」。这个版本还带上了最初作为修复版本准备的几项修复：glibc 低于 2.42 的 Linux 系统上终端恢复可用，服务端启动时收到的 socket 不再让进程退出，连不上的机器上的对话照常可读。0.2.17 以来的全部新功能，见 [0.2.20 的文章](/blog/penguinharness-0-2-20)。

## 远程机器上的对话用上你自己的浏览器

**运行在远程机器上的对话现在有浏览器了，就是你在本服务端用的那个。**在桌面应用里，它是内置浏览器；你选了 Chrome 时，则是你配对的 Chrome。浏览器面板与本机对话相同：列出此对话的页面，可以新建、直接操作和关闭。机器上的 Agent 驱动的也是这些页面，面板同样显示它们正在操作。

本服务端经它已持有的 ssh 连接，把你的浏览器转给机器使用。页面属于机器上的那个对话，位于其 Project 的分区里；机器上的 Agent 只能访问自己的页面，读取你的 Cookie 或存储、或跳转到网页以外地址的命令，都会在本服务端被拒绝。在新对话草稿里打开的页面，会在你发出第一条消息、在机器上建好对话后随之转过去。本服务端关闭时，机器上的 `penguin browser status` 会提示：在添加这台机器的电脑上保持 PenguinHarness 打开。

## Agent 浏览器可以设定页面尺寸，页面按这个尺寸排版

**现在可以给 Agent 浏览器的标签页设定固定的页面尺寸，页面按这个尺寸排版。**浏览器面板工具行里的页面尺寸按钮提供「适应面板」、1280 × 800、1440 × 900、1920 × 1080 和「自定义尺寸…」；Agent 则用 `penguin browser resize`。

![对话停靠栏里的浏览器面板：react.dev 按 1440 × 900 以桌面版布局排版，缩放到 44% 显示在灰色底上，上方是页面尺寸按钮的提示「页面尺寸：1440 × 900 (44%)」](/blog-assets/penguinharness-0-2-21-page-size-zh.png)

面板把页面缩放后居中显示，只缩小不放大，所以拖动或关闭停靠栏只改变缩放比例。按钮的提示写明尺寸和缩放比例。命令在页面报告新尺寸之后才返回，紧接着截图就是这个尺寸。使用你的 Chrome 时，扩展会把标签页移到一个单独的窗口并调整其大小，你自己的窗口不受影响。以前只能用 CDP 模拟尺寸，面板里看到的页面会被截在面板宽度。

## 自进化工作台改为内置插件

**自进化工作台（原评估中心）改由内置插件 `@penguinharness/rsi-workbench` 0.2.1 提供，仓内的评估中心已删除。**它是默认 Agent 的工作台：iframe 中的页面，与其他 Agent 工作台一样在应用中心的窗口里打开。两个 Skill `benchmark-design` 和 `agent-evaluation` 随包提供。

![全新 Project 的应用中心窗口里的自进化工作台：「导入评估集」「用 AI 创建」「手动创建」，出题、评估、优化三步说明，以及写入的 Benchmark：85 分的示例 Benchmark，下面是四个尚未评测的 GDPEVO Essential 训练与测试集](/blog-assets/penguinharness-0-2-21-self-evolution-workbench-zh.png)

Benchmark 现在归装有工作台的 Agent 所有，放在工作台的数据目录里：移除工作台会一并删除，带工作台数据导出 Agent 时会一并带上。工作台首次加载时，从包内的一个归档写入示例、PenguinHarness Benchmark Sec A–E 和 GDPEVO Essential 的六组 Train/Test。插件的后续版本只补写你从未有过的种子；你已有的种子出新版本时，卡片上显示更新图标。0.2.21 首次启动时，会把每个 Project 的 Benchmark 移进其默认 Agent 的工作台，并在原位置留一个链接；旧的 `/benchmark` 链接会在同一位置打开工作台窗口。

## 插件下载统一显示在下载面板里

**安装插件时，进度显示在右下角统一的下载面板里，不再挡住页面。**面板列出每个安装的原因和实时字节数，按机器分组，可以折叠成一条进度条；某个安装失败时，提供「重试」、配置插件源或交给 Agent 处理。

![插件市场页右下角打开的下载面板：「正在下载 2/3 个插件…」50%，@penguinharness/aurora-drift 已完成，@penguinharness/latex-desk 已下载 258KB/563.8KB，@penguinharness/pelican-post 等待中，三者都是「手动选择」](/blog-assets/penguinharness-0-2-21-download-dock-zh.png)

发布资产改由服务端自己下载，遵循服务端自身的代理与 CA 配置，所以带 npm 的服务端安装插件时也显示字节数。下载只有连续 30 秒收不到数据才会切断，并换下一个镜像，慢速网络上的大插件也能装完。不经你要求不会下载：创建 Agent 时不再自动安装插件库的默认插件，除非你明确要求（`penguin agent create --default-plugins`）；组织的定期巡检只报告可用更新，不再自动应用。

## 任务管理器

**应用中心新增「任务管理器」，把正在运行的东西列成一棵树。**每个 Agent 工作台页面下面，是它开出的对话，以及这些对话启动的后台进程。每个页面显示它那些对话的 Token 总开销，每个进程显示当前的 CPU 与内存占用。

![机器 gpu01 上任务管理器的树形视图：Tokens 44.7k（8 次请求），3 个会话、1 个进程。docs-preview 页面的会话「后台启动文档预览服务」下面是运行中的后台命令 python3 -m http.server 8765，接着是 weekly-report 页面的会话和一个直接会话，各自列出 Token、CPU 与内存](/blog-assets/penguinharness-0-2-21-task-manager-zh.png)

附带的 Skill 让 Agent 能在 shell 里读到同一棵树，你可以直接问它现在在跑什么、哪个进程占内存最多。

## Linux 上的终端恢复可用

**在 0.2.19 和 0.2.20 中，glibc 低于 2.42 的 Linux 系统上，所有终端都以 `terminal_spawn_failed` 失败**。受影响的包括 Debian 12 和 13、Ubuntu 25.04 及更早版本、RHEL 8 和 9，问题报告见 [#1900](https://github.com/Prism-Shadow/penguin-harness/issues/1900)。node-pty 的 Linux 绑定在安装时编译，而发布带的是 `ubuntu-latest` 运行器编译出的那一份。这个运行器已换成 Ubuntu 26.04，其 glibc 给 `cfsetispeed` 和 `cfsetospeed` 加了新的符号版本，于是绑定需要 GLIBC_2.42。Linux 桌面应用带的也是这个绑定，而桌面应用推送给机器的安装镜像则完全没有 Linux 绑定。

现在 x64 和 arm64 两个 Linux 绑定都在 `manylinux_2_28` 容器中构建，只需 glibc 2.28，与随附的 Node 要求相同。Linux 安装包、npm 包的随带存储、桌面应用自身的 node-pty，以及它推送给机器的安装镜像，都带上了这两个绑定。glibc 为 2.28 到 2.33 的系统（例如 RHEL 8 和 Debian 11）也能用终端了：0.2.18 及以前，绑定需要 2.34，机器检查也不再提示终端需要这个版本。

发布流程现在直接检查发出去的东西。`scripts/check-native-glibc.mjs` 读取安装包、npm 包的随带存储和桌面应用中每个 Linux `*.node` 的符号版本；只要有一个需要高于 2.28 的 glibc，或缺少应有的绑定，发布、桌面端构建和 CI 的 npm packaging 都会失败。

## 连不上的机器上的对话照常可读

**对话所在的机器连不上时，机器的状态现在盖在这个对话的输入框上，不再出现在对话顶部**。对话记录停在你离开的位置，照常可读。已输入的内容保留在遮罩下面。遮罩写明机器和它的状态：重连期间提供「立即重试」和「放弃重试」，停止重试后提供「重试」和「去机器管理」。最后一行说明机器恢复前无法发送消息，已输入的内容会保留。

![机器 Office 上一段真实 glm-5.3-flash 对话的结尾仍然可读，输入框被「Office 上的服务没有响应」盖住，下面是「重试」「去机器管理」和说明：对话记录来自上次同步，连上之前不能发送消息，已输入的内容会保留](/blog-assets/penguinharness-0-2-21-offline-machine-zh.png)

对话打开期间机器断开时，对话记录保持滚动位置并变为只读，输入框保留其中的文字、附件和选中的 Skill。打开这样的对话也不再无限重试：连续 5 次重试（1、2、4、8、16 秒后）都没有进展后，页面显示本服务端缓存的副本。反复打开对话不会重新开始一轮。机器恢复后，页面会自动重新读取实时历史，不需要轮询。输入框随之恢复。

## 本版其他更新

- **服务端**：服务端启动或替换运行中模块期间到达的 socket，可能让进程退出。启动完成之前，服务端对所有请求返回 503 并带上 `retry-after`，对 WebSocket 握手立即以 1013（Try Again Later）关闭。格式错误的 WebSocket 请求可能让运行中的服务端停止，现在会以 400 拒绝。
- **远程控制**：QQ 机器人双向收发图片、文件与语音消息，语音以 QQ 自带的转写文字送达。发到微信的图片和文件不再报「未返回上传地址」，送达后可以正常查看。
- **对话**：对话正文、工具输出和 Markdown 里的会话 id 显示为链接，点击打开那个对话。
- **界面**：从对话的「快捷方式」打开的「记忆」恢复正常加载。浏览器面板自动打开第一个标签页。关掉停靠栏的最后一个标签页后，停靠栏停在启动页，以应用中心图块列出「+」菜单里的全部内容。
- **工作台**：Agent 工作台窗口或全屏页面在页面内的位置记在地址里（`at`），后退、前进、粘贴地址和进出全屏都回到那里。
- **模型**：Gemini Nano Banana 2.1 加入 Penguin Go 分组，已有 Project 可通过「添加新模型」导入。
- **插件**：所有贡献的界面都是 iframe 页面，`builtin` 渲染器已删除。插件卡片可以指定一个引导工作台，插件装到 Agent 上之后自动打开。
- **文档**：文档站新增由源码生成的 API 参考，位于 `penguin.ooo/docs/reference/`。
- **界面**：停靠栏的「+」菜单不再列出「隐藏悬浮球」；打开应用时，侧栏的「应用中心」一行不再同时高亮；折行的通知，其色调圆点保持在第一行。

## 升级须知

- **远程机器**：先更新添加这些机器的桌面应用或服务端，再在「机器管理」页对每台机器点「更新」，或点「全部更新」。机器运行 0.2.21 之后才能用上你的浏览器，Linux 机器上的终端也才能打开。
- **Linux 桌面应用**：在「应用信息」对话框中更新应用。用 `.deb` 安装的，经包管理器更新。
- **Linux 服务端或 CLI 安装**：运行 `penguin update`，或重新运行安装脚本。npm 安装和 Docker 镜像会在安装处编译 node-pty，不受影响。
- **自进化工作台**：迁移在首次启动时自动完成。如果管理员在升级前从插件市场装过 `@penguinharness/rsi-workbench`，那份副本会遮住内置的那份：停止服务端，删除 `<root>/plugins/node_modules/@penguinharness/rsi-workbench` 及其在 `<root>/plugins/package.json` 中的那一行，再启动服务端。目标位置已有同名 id 的 Benchmark 会留在原处，日志里写明。
- **HTTP API**：`/api/projects/:projectId/benchmarks…` 已删除，改用 `/api/projects/:projectId/agents/default_agent/workbenches/benchmark/api/benchmarks…`。
- **插件作者**：写了 `builtin` 渲染器的工作台标签页、服务端页面或 Agent 设置标签页不再加载，改为贡献 iframe 页面。
- **创建 Agent 的脚本**：`penguin agent create` 只有带上 `--default-plugins` 才安装插件库的默认插件。

安装包可从 [penguin.ooo/download](https://penguin.ooo/download) 下载。完整细节见 [0.2.21 的更新日志](https://github.com/Prism-Shadow/penguin-harness/tree/main/changelog/0.2.21)。

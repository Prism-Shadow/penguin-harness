---
title: 网络验证报告
description: PenguinHarness 在什么时候、向谁发送什么内容：依据代码逐项列出，并在已发布版本上实测，附可重复测量的脚本。
---

PenguinHarness 运行在你自己的电脑或服务器上。本页列出它建立的全部网络连接，依据有两个：代码，以及 0.2.23 版在一次带标记的使用过程中发出的全部数据的记录。

结论：

- **对话与文件内容发给你选的模型服务。** 实测中，埋在提示词、文件名和文件内容里的标记只出现在发往该服务的请求里。使用本机运行的模型时，发给它的内容不出本机；搜索、图像等工具可能使用另外的模型。
- **你开启的服务会收到它工作所需的内容。** 例如，接入的聊天软件会收到 Agent 的回复。这些服务[列在下文](#由你发起的连接)。
- **你填写的 API key 只发给它所属的服务**，以及你添加的远程机器，供那台机器使用模型。登录 ModelScope 有所不同：key 由 PenguinHarness 的授权服务换取和续期，因此会经过该服务。
- **PenguinHarness 没有遥测**：不统计使用情况，不做行为分析，不上报崩溃。更新检查和插件市场下载的是公开文件。
- **桌面应用有两个你可能没想到的请求。** 更新检查带有一个随机的安装 ID；在 Windows 和 Linux 上，拼写检查会从 Google 下载词典。两者都不含你的内容，见[桌面应用](#桌面应用)。

## 自动建立的连接

启动 PenguinHarness 或打开某个页面就会发生，不需要其他操作。

- **更新检查。** Web App 加载时，服务器向 `api.github.com` 查询最新版本，结果保留一小时。请求的 `User-Agent` 中有 PenguinHarness 的版本号。关闭方法：`PENGUIN_UPDATE_CHECK=off`。
- **插件市场与应用中心。** 打开其中任意一个时，服务器从 GitHub（`github.com`、`raw.githubusercontent.com`、`release-assets.githubusercontent.com`）下载公开的[插件索引](/plugins#插件从哪里来)、市场列表及其图标；GitHub 较慢时使用镜像 `prism-shadow.github.io`、`fastly.jsdelivr.net` 和 `gh-proxy.com`。关闭方法：清空**设置 › 插件**中的**插件索引**，并设置 `PENGUIN_PLUGIN_MARKET=off`。
- **账户余额。** TokenDance、Penguin Go 或 DeepSeek 分组有 key 之后，**模型**页会显示其[余额](/models#账户余额)，置顶的余额每五分钟读取一次。分组的 key 会发给该供应商。关闭方法：取消置顶，或移除 key。
- **桌面应用：更新。** 启动后以及此后每 6 小时，应用向 GitHub 和本项目在阿里云 OSS 上的下载镜像查询最新版本，并做一次简短的测速。请求带有随机的安装 ID。0.2.23 没有开关。
- **桌面应用：词典。** 在 Windows 和 Linux 上首次启动时，应用从 Google 的 `redirector.gvt1.com` 及其指向的 `gvt1` 主机下载系统语言的拼写词典。0.2.23 没有开关。

0.2.23 之后的版本在 GitHub 较慢或失败时，还会向 OSS 镜像查询最新版本。

与任何下载一样，被访问的服务器都能看到你的 IP 地址。

### 桌面应用

**安装 ID。** 更新组件 `electron-updater` 为每个安装生成一个随机 UUID，保存在应用用户数据目录的 `.updaterId` 文件里，并在每次更新检查时以请求头 `x-user-staging-id` 发出。该组件用它做灰度发布，PenguinHarness 不使用它。这个 ID 与你的账户、姓名和硬件无关，但固定不变，因此能看出哪些检查来自同一个安装。更新包只在你要求之后才下载。

**词典。** Electron 的拼写检查只下载一次词典。请求中有语言、应用版本和 Chrome 版本。你输入的文字在本机检查，不会发出。

Pull request [#2633](https://github.com/Prism-Shadow/penguin-harness/pull/2633) 从下一个版本起改变这两点：所有安装发送同一个固定值，不再使用各自的 ID；词典改由本项目自己的下载服务器提供；**设置 › 通用 › 自动检查更新**可以关闭更新检查。

## 由你发起的连接

| 功能 | 发送的内容与去向 |
| --- | --- |
| 对话 | 你选的[模型服务](/models)收到系统提示词、你的消息、Agent 工具的结果（其中有它读取的文件内容），以及你的 key。会话 ID 用来标记共用缓存的请求。标题由同一个模型根据你的第一条消息生成 |
| 网页搜索、网页读取、图像、视频和语音工具 | 分配给该工具的模型服务收到工具要处理的查询、地址、文字或文件 |
| 通过 Telegram、飞书或 Lark、QQ、微信[远程控制](/remote-control) | 对应的平台收到 Agent 的回复，以及它发给你的文件 |
| MCP 服务器 | 你添加的服务器收到 Agent 传给其工具的内容 |
| [远程机器](/security#通过-ssh-管理远程机器) | 你的机器经 ssh 收到对话，以及 Project 的模型设置和其中的 key |
| 用 `penguin update` 或更新按钮更新 | GitHub 或本项目的 OSS 镜像收到下载发布文件的请求 |
| 安装插件 | `registry.npmjs.org` 或 GitHub 收到下载安装包的请求；较慢时改用镜像 `registry.npmmirror.com` 和 `gh-proxy.com` |
| 连接供应商，或测试连接 | 该供应商收到登录授权码或 key，以及一条简短的测试消息。[ModelScope](/models#modelscope-分组) 的登录经由 PenguinHarness 位于 `go.penguin.ooo` 的授权服务，它也负责为 key 续期 |
| [代理](/settings#代理选项)测试 | 测试中列出的模型供应商收到不带 key 的空请求 |
| [内置浏览器](/builtin-browser) | 你或 Agent 打开的网站收到的内容与普通浏览器相同。起始页会读取所列网站的图标 |

还有三种情况可能把数据带到别处，因为目标由模型或程序决定：

- **Agent 执行的命令**可以像你自己执行的命令一样访问网络。哪些命令需要先征得你同意，由[审批模式](/concepts#审批模式)决定。
- **回复中的图片**由你的浏览器直接从回复给出的地址加载。该网站能看到你的 IP 地址，地址里也可能带有模型写入的文字。
- **插件**以服务器的权限运行。只安装你信任的插件。

另有两个请求头值得了解：发往 OpenRouter 和 TokenDance 的请求会注明来自 PenguinHarness，发往 OpenCode 的请求带有会话 ID。[Penguin Go](/models#penguin-go-分组) 是 PenguinHarness 团队提供的模型服务：选用它时，对话会发给它，这与选用其他模型服务相同。

## 实测过程

安装包来自 [0.2.23](https://github.com/Prism-Shadow/penguin-harness/releases/tag/v0.2.23) 版，提交为 `548102bc9f69bc0e6e525324a0e2e3f0f932c905`，SHA-256 与该版本的 `SHA256SUMS` 一致：

```
465d5eb2a4321fde4109e53f6a1d9ee36327df994e45f35cb405316daab8bb8e  penguin-linux-x64.tar.gz
b4b68a311d4098e1025957ba028ce6a865fe093c55da3158295d1a7724449db9  penguin-desktop-linux-x86_64.AppImage
```

测量于 2027 年 1 月 2 日在 Linux 上进行，每次运行都在独立的网络里。互联网上的任何地址都指向记录程序：它记下每次 DNS 查询、每个连接和每个数据包，解密 TLS，再把流量转发给真正的主机。模型是同一台机器上的替身服务，同样经过记录程序。

1. **预埋泄漏。** 应用启动之前，脚本先用 HTTPS、压缩后的 HTTPS、DNS 域名和 UDP 各发出一个标记。每次运行中，记录程序都在这四处读到了标记；缺少任何一处，脚本都会报错结束。
2. **启动**，然后闲置 20 分钟。
3. **一次对话**：Agent 读取并修改一个文件，再执行 `ls`、`git status` 和 `git log`。
4. **插件市场**、安装一个插件、强制检查更新。打开浏览器时，还包括 Web App 的其他页面，以及一条显示 `picture.example` 上图片的回复。
5. **再闲置** 20 分钟，然后停止。

### 应用连接了哪些主机

**服务器，在 Chromium 中打开 Web App。** 无人使用时，服务器只在页面加载时连接了 `api.github.com`。使用时，它连接了模型服务，以及以下主机：

- 插件市场：`github.com`、`prism-shadow.github.io`、`fastly.jsdelivr.net` 和 `gh-proxy.com`
- 安装插件：`registry.npmjs.org`
- 页面加载时和强制执行的更新检查：`api.github.com` 和 OSS 镜像

回复中的图片，由浏览器在打开对话时直接向 `picture.example` 请求。服务器没有连接该地址。

**桌面应用。** 无人使用时的连接都发生在前 40 秒：从 Google 下载词典，以及向 `api.github.com`、OSS 镜像和 `github.com` 检查更新。其余 19 分钟没有任何连接。使用时，它连接的主机与服务器相同，另外还有 `release-assets.githubusercontent.com`，GitHub 从这里提供发布文件。

**服务器，关闭更新检查、市场列表和插件索引。** 它只连接了模型服务。这次运行的闲置时间为每次 2 分钟，没有打开浏览器。

使用结束后直到停止，PenguinHarness 在三次运行中都没有再建立任何连接。

第一次运行所用的 Chromium 自己也连接了 Google，用于下载拼写词典、获取表单建议和其他浏览器服务。这些请求来自浏览器，不来自 Web App，任何 Chromium 都会发出。其中一次经 HTTP/3 发往 `www.google.com` 的尝试是加密的，内容无法读取。

### 标记出现在哪里

标记是独一无二的词。搜索时会查原文、UTF-16、十六进制、Base64、百分号编码、倒序、MD5、SHA-1 和 SHA-256 哈希，以及 gzip 和 deflate 压缩数据的内部。搜索范围包括请求、DNS 域名和其他协议的数据包。

| 标记 | 出现在发往何处的请求里 |
| --- | --- |
| 提示词、文件名、文件夹名、文件内容、Git 作者的姓名和邮箱 | 模型服务 |
| API key | 模型服务，位于 `Authorization` 请求头 |
| Agent 没有打开的文件的文件名、Git 远程地址、你设置的会话标题 | 无 |

Git 作者出现，是因为 Agent 执行了 `git log`：命令的输出属于对话内容。

## 局限

- 实测只覆盖一个版本，且只在 Linux 上进行。Windows、macOS、供应商登录、工具模型、聊天软件、MCP 服务器和远程机器只核对了代码。
- 搜索标记找不到发送前已加密的内容。上面的连接清单可以弥补这一点：没有请求发往未列出用途的主机，而自动发出的请求都很小，内容可以直接读懂。
- 实测只安装了一个插件，其他插件可能建立自己的连接。
- 模型服务如何处理收到的对话，由它自己的条款决定。

## 重复测量

脚本在 [`scripts/network-report`](https://github.com/Prism-Shadow/penguin-harness/tree/main/scripts/network-report)，需要支持用户命名空间的 Linux、Python 3 和 OpenSSL，不需要 root 权限。

```bash
git clone --depth 1 https://github.com/Prism-Shadow/penguin-harness
cd penguin-harness
curl -LO https://github.com/Prism-Shadow/penguin-harness/releases/download/v0.2.23/penguin-linux-x64.tar.gz
sh scripts/network-report/run.sh /tmp/network-report penguin-linux-x64.tar.gz --idle 20
```

脚本结束时打印摘要。解密后的请求在 `/tmp/network-report/record/sent`，每个连接一个文件。同时打开 Web App、测量桌面应用、关闭各项检查后再测，用法见 `run.sh` 开头的说明。

如果你发现本页没有列出的连接，请[提交 issue](https://github.com/Prism-Shadow/penguin-harness/issues)。

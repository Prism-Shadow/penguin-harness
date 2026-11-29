---
title: 插件
description: 浏览、安装、更新、导入、导出、构建与分享 PenguinHarness 插件——涵盖作用于 Agent State 的插件库内容（Skill、钩子、MCP Server、Workbench）与作用于宿主模块树的服务端模块。
---

**插件**是一组打包为 npm 包的 penguin modules——harness 自身就是用它组装的单位（机制面见[服务端启动](/server-boot#插件是什么)与设计文档 PRFC-0001「Module」、PRFC-0003「Plugin」，仓库收录在 `rfcs/` 下）。

所有插件共享同一份包格式。不同的是**插件的贡献安装后生效的位置**：

- **作用于 Agent State 的贡献**（投给 `PluginLibraryModule`）——卡片、Skill、钩子包、MCP Server 和 Workbench——装上后进入 Agent 的 **Agent State**。只携带这些内容的包不需要运行时代码入口（下文 `goal` 插件即完整示例）。
- **作用于宿主模块树的贡献**（默认导出 `{ modules, replaces }` 中列出的服务端模块）——例如沙盒后端或系统应用——装上后进入**服务端的模块树**。内置插件还可以携带在构建时编入 Web App 与 CLI 的 `./web` 与 `./cli` 两半。
- **同一个包可以两者兼有。** 例如 `browser-automation` 同时带上了 Agent 浏览器的服务端模块、它的面板与设置页、`penguin browser` 命令以及它的 Skill。

全部内置插件组成插件库，列在 Web App 的**插件市场**页面上，与[服务端插件](#服务端插件)及插件索引中的条目一并展示。

- **想给 Agent 添加新能力？** 见[浏览插件](#浏览插件)和[在 Agent 上安装插件](#在-agent-上安装插件)。
- **有更新可装？** 见[更新已安装的插件](#更新已安装的插件)。
- **要添加沙箱后端或其他服务端插件？** 见[服务端插件](#服务端插件)。
- **要导入或导出插件包？** 见[导入与导出插件](#导入与导出插件)。
- **想看随版本自带的插件列表？** 见[内置插件库](#内置插件库)。
- **想编写、校验或分享插件？** 见[插件文件格式](#插件文件格式)、[Workbench 插件](#workbench-插件)、[服务端模块能拿到什么](#服务端模块能拿到什么)、[插件从哪里来](#插件从哪里来)和[分享插件](#分享插件)。
- **想直接使用、导入或编写 Skill 和钩子包？** 见[技能与钩子](/skills)。

## 浏览插件

1. 在侧边栏选择**插件市场**。
2. 浏览卡片。每个插件都有一张卡片，含 Skill 与钩子的插件和[服务端插件](#服务端插件)同样如此，并按分类分组：办公效率、软件开发、AI 应用开发、存放沙箱后端的 **Agent 运行沙箱**，以及其他。点击分类标题可以折叠或展开该分组，页面会记住哪些分组折叠了。
3. 要换一种分组方式，使用搜索框旁的下拉框：**按类别分组**（默认）、**按状态分组**、**按内容分组**或**不分组**。页面会记住你的选择。
4. 要缩小范围，在搜索框中输入。有搜索词时，所有分组都会展开。
5. 点击卡片打开详情。

每张卡片显示插件的图标、名称和简短描述，一行形如 `v<版本> · <状态> · N 个 Agent 在用` 的信息，以及**内置**等标签（管理员安装的插件标为**服务端安装**，从本机目录链接进来的插件标为**链接**，指向即见目录路径）；按其他方式分组时，还会标出分类。版本就是插件的 npm 版本。Agent 数量只对含 Skill、钩子或 MCP Server 的插件显示，统计的是当前 Project 里完整装有这个插件、或已装副本被更新检查列为落后的 Agent。状态是一个图标加一个词，指向它可以看到它对这个插件意味着什么：

| 状态 | 含 Skill、钩子或 MCP Server 的插件 | 服务端插件 |
| --- | --- | --- |
| **已安装** | Project 里至少有一个 Agent 装有它 | 服务端已安装并载入它 |
| **可更新** | 有 Agent 的已装副本落后于插件库 | — |
| **待重启** | — | 已添加，服务器重启后载入 |
| **加载失败** | — | 服务端无法载入它；指向状态可看到原因 |
| **不在本机** | — | 只在其他机器上运行 |
| **可安装** | Project 里还没有 Agent 装它 | Project 还没有添加它 |

详情在弹窗中打开：先是版本、状态和标签，然后是**说明**——完整描述，以及插件包自带 README 时的 README。每个服务端插件都有 README；包还不在本服务器上时，弹窗会说明安装后可查看 README。含 Skill 或钩子的插件还有**文件**一节，是一个文件浏览器：左侧目录树中，每个 Skill 对应一个文件夹，`SKILL.md` 排在最前，参考文件跟在后面；另有一个**钩子**文件夹存放钩子脚本。右侧预览区显示选中的文件。声明了 MCP Server 的插件在**说明**之后另有 **MCP 服务器**一节：每个 Server 一行，列出名称、传输方式和目标（URL 或命令），行尾的图标指向即可查看说明——钥匙表示 Server 需要 Vault 中的键，登录图标表示它用 OAuth 登录（本版本尚不支持），终端图标表示 stdio Server，并给出它在服务器上运行的命令。弹窗里的按钮即卡片上的操作，带文字：**安装到 Agent** 与**快速开始**；管理员另有改动服务端的操作：**从服务端卸载**（先从这台服务端的所有 Agent 卸载该插件），以及随构建自带的服务端模块的**停用服务端模块**。弹窗底部是**导出**，把插件的包下载为 zip。见[导入与导出插件](#导入与导出插件)。

卡片底部的两个按钮：

| 按钮 | 出现时机 | 作用 |
| --- | --- | --- |
| **安装** | Project 里还没有 Agent 装有这个插件 | 打开安装流程：插件还不在服务端时先安装到服务端，再装到 Agent。只带服务端模块的插件只有服务端这一步，仅管理员可用。 |
| **N 个 Agent 已装** | Project 里有 Agent 装有这个插件 | 打开安装流程的 Agent 这一步。 |
| **更新** | 当前 Agent 上的安装落后于插件库 | 更新这份安装，见[更新已安装的插件](#更新已安装的插件)。 |
| **快速调用** | 插件至少包含一个 Skill | 当前 Agent 装有这个插件后，打开一个带插件演示的新对话草稿。 |

## 在 Agent 上安装插件

1. 在**插件市场**页面，点击插件卡片上的**安装**，或在它的详情里点击**安装到 Agent**，打开安装流程。顶部的进度条写明所在的一步：1/2，然后 2/2。
2. 插件还不在服务端时，第一步是**安装到服务端**。管理员点击后，这一步写明安装进行到哪里，装好后流程自动进入下一步；其他成员点击**请管理员安装**，流程到此结束。
3. **安装到 Agent** 这一步在同一列表里、按**智能体**页面的顺序列出当前 Project 里的所有 Agent：本服务端与每台已连接机器自己的 Agent 并列，机器上的 Agent 名称之后写出机器，例如 `[SSH: gpu-box]`。安装到机器上的 Agent 时，用的是那台机器的插件库，行上的状态也读自那台机器。在 Agent 旁边点击**安装**。

安装的是整个插件：包括全部 Skill、钩子包和 MCP Server。新对话立即生效。已经打开的对话里，钩子包和 MCP Server 从下一轮起生效，Skill 在下一次压缩后生效。插件的每个 Skill、钩子包和每个 MCP Server 都在某个 Agent 上时，插件才算装在这个 Agent 上（还在等待 Vault 键或登录的 Server 不影响这一点）。

带 stdio MCP Server 的插件，装到还没有它的 Agent 上之前会先询问：对话框给出该 Server 在这个 Agent 每次开启会话时于本服务器上运行的命令。更新的确认同样给出该命令，选了这类插件创建 Agent 或招聘员工时也是如此。

MCP Server 可能要先有一些值才能连接，例如 API token。插件会列出这些键，值存放在 Agent 的 [Vault](/agents#密钥保险柜标签页) 里，从不写进插件或 Agent 的配置。缺键时，Agent 那一行显示钥匙图标，指向它可以看到缺少哪些键。Project owner 点击该行的**设置**，为每个键填一个值；Vault 中已有的键显示为已设置，不再要值。其他成员能看到缺少哪些键，以及由 owner 填写。也可以在 Agent 的**密钥保险柜**标签页添加这些键。用 OAuth 登录的 Server 改为显示登录图标：本版本还不能登录，这个 Server 保持未连接。两种情况下插件都算已安装，对话连接时跳过这个 Server。

Agent 上已有同名、但不是这个插件装的 MCP Server 时，安装会被拒绝并给出该 Server 的名称，什么都不写入。请先在 Agent 的**工具**标签页把那个 Server 改名或移除。

卸载插件：把鼠标移到 Agent 旁的**已安装**上，点击**卸载**并确认。卸载会删除已安装的 Skill 和钩子文件，包括本地做过的修改，从 Agent 上移除这个插件的 MCP Server，并删除它的工作台及其数据。服务端一次删除全部部件；有部件没能删除时，提示会写明是哪一个，其余部件照常删除。Agent [插件标签页](/agents#插件标签页)的**插件**子页面上也有同样的**卸载**，确认前会逐项列出部件；那里也能在这一个 Agent 上安装和更新插件。

任何 Project 成员都可以安装和更新插件，卸载插件只有 Project owner 可以操作。

其他安装方式：

- 创建 Agent 时，在**创建 Agent** 对话框的**插件**字段里选择插件，见[智能体](/agents)。
- 内置 Agent `default_agent` 初始化时会装上整个插件库，标记了 `preinstall: false` 的插件除外。[内置插件库](#内置插件库)的表格注明了哪些插件不预装。
- 除 Web App 外，插件也可以通过 SDK 安装。
- 插件库之外的 Skill 或钩子包，可以在 Agent 的设置页导入，见[导入 Skill](/skills#导入-skill) 和[导入钩子包](/skills#导入钩子包)。

## 更新已安装的插件

内置插件的新版本随 PenguinHarness 更新一起发布。在你更新之前，Agent 会一直保留已安装的副本。当某个安装落后于插件库时，你会看到：

- 侧边栏**插件市场**上出现红点；
- **插件市场**页面顶部出现「检测到变更：N 个可升级」提示，带**现在升级**和**忽略**按钮；
- 当前 Agent 的安装落后时，插件卡片上出现**更新**；安装流程的 Agent 列表里，Agent 旁边出现**更新**按钮。

更新方法：

1. 选择更新范围：
   - 更新所有落后的插件：点击提示里的**现在升级**。
   - 更新某个插件在当前 Agent 上的安装：点击它卡片上的**更新**。
   - 更新某个插件在其他 Agent 上的安装：在安装流程的 Agent 列表里点击 Agent 旁的**更新**。
2. 确认更新会涉及的范围，然后点击**更新**。对话框为每个 Agent 列出已装版本与插件库不同的 Skill 和钩子包，并标出前后两个版本。插件的 MCP Server 列为「替换」：它们没有版本，只改了 MCP Server 不会出现更新提示。

> [!WARNING]
> 更新会用插件库里的副本重装每个 Agent 上已安装的 Skill 和钩子文件，并替换该插件在 Agent 上的 MCP Server，本地修改会全部丢失。需要保留的话，先导出备份，见[管理 Agent 的 Skill](/skills#管理-agent-的-skill)。

**忽略**会隐藏提示和侧边栏红点，直到插件库版本再次变化。卡片上的更新按钮仍然保留。

## 服务端插件

插件市场一次只看一台机器，默认本服务。选择器列出本服务、Project 可用的机器及插件表点名的机器；选中的机器离开候选时回到本服务。已安装包含所看机器的 `[plugins.<machineId>]` 表与共享的 `[plugins]` 表；安装与移除只写该机器自己的表。共享行带「所有机器共用」标签，在页面上不可移除，包括两张表都钉住的插件：移除机器自己的条目后它仍会运行。Agent 与 API 仍可修改共享表。可安装列出两张表都未要求该机器运行的包。

插件页不提供会移除共用表与其他机器条目的整包 Delete plugin。「安装到 Agent」仍管理 Agent 副本，模块 Remove 只写所看机器自己的表。前一次 Project 访问的响应（包括离开后再回到同一 Project）不会替换当前模块快照。

服务端插件扩展的是服务器本身，而不是 Agent：它是一个由服务端模块组成的 npm 包，例如 Agent 运行沙箱后端。它的包有代码入口，`ifaces.json` 列出这些模块；同一个包也可以在模块之外携带插件库内容（见[插件文件格式](#插件文件格式)）。它安装到整个服务端、由所有 Project 共用：每个 Project 声明自己需要的服务端插件，服务器运行任一 Project 要求的全部插件，因此插件提供的能力对所有 Project 都可用。

在**插件市场**页面上，服务端插件和其他插件一样有一张卡片。四个 Agent 运行沙箱后端在 **Agent 运行沙箱**分类下：用于 Linux 的 `sandbox-bwrap`、用于 macOS 的 `sandbox-seatbelt`、用于 Windows 的 `sandbox-wsl`，以及三者通用、只限制文件写入的 `sandbox-dsh`。没有分类的 `agent-state-git` 让原生 Git（GitHub Desktop 的构建，由 dugite 固定版本）记录工作台版本；插件已携带支持平台的 Git，无法运行时由服务端内置的引擎照常记录。服务端插件的详情显示它的包名（旁边有复制按钮）和包自带的 README。

安装服务端插件：

1. 在它的卡片或详情里点击**安装**。
2. 弹窗说明该插件将安装到整个服务端、由所有 Project 共用，下方小字注明安装会重新装载服务器插件，所有 Project 中正在进行的 Agent 运行都会被中止。确认即可。

移除插件：点击**移除**，然后确认。插件会从 Project 的列表中去掉；从 npm 安装的包在没有 Project 再要求它时卸载。移除同样会中止正在进行的运行。

随 PenguinHarness 发布、提供应用中心系统应用的插件不能移除，也不能停用。**移除**会被拒绝；在[设置 › 插件](/settings#插件)的**服务端模块请求**中，它的一行显示为**系统应用，内置**，没有**停用**。它在每个 Project 中运行；某个 Project 的配置里丢了它，服务器下次启动时会补回。

只有管理员能看到**安装**和**移除**，其他人只能查看卡片和详情。随 PenguinHarness 发布的插件安装时无需下载。改动无需重启服务器即可生效：服务器围绕新列表重建业务面，所以正在进行的运行会被中止。之后，卡片上的状态显示为**已安装**；服务器无法免重启应用改动时显示**待重启**；加载失败时显示**加载失败**，指向状态可看到原因。

列表来自 Project 配置中的 `[plugins]` 和 `[plugins.<machineId>]` 表，见[配置参考](/configuration#插件)。路由见 [Server API](/server-api#插件注册表与-project-插件)，服务器如何加载插件见 [Server 启动与子系统](/server-boot#重组)。

## 导入与导出插件

任何插件都可以导出，管理员还可以往服务端安装更多插件：插件是 npm 包，安装到整个服务端，由所有 Project 共用。

要导出插件，打开它的详情，点击**导出**。下载的是插件包的 zip，文件名为 `<name>-v<version>.zip`，另一台服务端可以原样导入。能打开**插件市场**页面的人，都可以导出包在本服务端上的插件。

要导入插件，点击页头的**导入插件**。只有管理员能看到这个按钮。弹窗的每个标签页是一种安装方式，打开时位于**Agent 安装**：

- **Agent 安装**：来源是网页、仓库、仓库中的文件夹、Codex 或 Claude Code 插件，或一段描述时，把它填进来源一栏。也可以先选一个示例。弹窗会为 Project 的默认 Agent 生成一段 Prompt。Agent 审阅插件包后用 [`penguin plugin install`](/cli#penguin-plugin) 安装；来源还不是 PenguinHarness 插件包时，Agent 先按 `skill-porting` 插件中的 `plugin-porting` Skill 把它转成插件包，再安装自己构建的文件夹。展开**完整提示词**可预览或复制，也可以点**打开新对话**新建一份草稿；在你发送之前什么都不会发生。
- **zip**：选择一个插件包目录的 zip，例如导出得到的文件。`package.json` 位于 zip 根目录或唯一的顶层目录内，包已构建（带着构建写出的 `ifaces.json`），且不含 `node_modules`。服务端已装有这个包的其他版本时，弹窗会先询问是否替换。只上传你信任的来源。
- **npm**：输入 npm 包名，可带版本、范围或标签（如 `@scope/name` 或 `name@1.2.0`），然后点击**安装**。服务端用 npm 从 npm 仓库安装它。
- **链接**：输入指向 git 仓库或 tarball 的 https 链接（如 `https://github.com/acme/penguin-notes`），然后点击**安装**。服务端用 npm 获取并安装它，会访问你给出的任意 https 地址，包括内网地址。路径、`http:` 链接和带凭据的链接会在运行任何东西之前被拒绝。指向 GitHub 仓库中某个文件夹或文件的链接（`…/tree/…`、`…/blob/…`）同样会被拒绝，因为 npm 无法安装它：输入框下方提供**改为让 Agent 安装**，点击后带着这个链接切到「Agent 安装」。

转换时保留 PenguinHarness 插件能承载的部分，其余的列出来。上游的 Skill 成为插件包的 Skill，frontmatter 精简为 `name`、`description` 和日期 `version`。显示名、短描述、分类、SVG 图标和第一条默认 Prompt 写进插件包的卡片。MCP Server 同样带入：该 Skill 的 `port-mcp.mjs` 脚本把 Codex 的 `.mcp.json` 或 Claude Code 的 `mcpServers` 映射转成插件包的 [MCP Server 条目](#插件中的-mcp-server)。它的 `write-module.mjs` 脚本把这些全部声明在插件包的 `src/index.ts` 中，Agent 先构建插件包（`npm install`，然后 `npm run build`），再安装它。`<GMAIL_PUBLIC_CLIENT_ID>` 这类占位符和上游 Server 读取的环境变量都转成指向 Vault 的 `${KEY}` 引用，并逐个列为待设置的键；上游公开的 client secret 不带入，同样改为待设置的键；随插件分发的 stdio 命令改写为以 `${PLUGIN_ROOT}` 开头。只是转向某个 Skill 的命令、子 Agent、其他工具的钩子、托管应用和图片都不带入，插件包的 README 在「未带入」一节逐项列出。托管应用（`.app.json`）是 ChatGPT 的连接器 id，只在 ChatGPT 内部有效。

无论从哪种方式安装，这个包的安装脚本都会以服务端用户的身份在服务器上运行，与从 npm 安装时相同。包里的 stdio MCP Server 是一条命令：装有它的 Agent 每次开启会话，服务器都会运行它，会话设置了[沙盒](/settings#沙盒)时在沙盒内运行；远程 MCP Server 则是服务器要连接的地址。插件详情会把两者都列出来。与 PenguinHarness 自带的服务端插件同名的包会被拒绝，安装后发现不是插件的包也会被拒绝；从链接安装时，被拒绝之前它的安装脚本已经运行过。

没有 npm 的服务端（桌面端在未安装 Node.js 时即如此）会自己安装没有依赖、没有安装脚本的包：按包名从「插件源」设置的 npm registry 及其镜像安装，从 zip 或包目录导入，卸载也同样不经 npm。解包之前先按 registry 固定的 sha512 校验下载内容，只写入普通文件；从 zip 或目录安装时只取 `npm pack` 会发布的文件，被 `.gitignore` 或 `.npmignore` 排除的文件（如 `.env`）不会装进去。在这样的服务端上，需要 npm 的包和任何链接都会被拒绝，并说明原因、提示安装自带 npm 的 Node.js；装好后重启 PenguinHarness，让它找到 npm。

之后的效果取决于插件本身。只含 Skill、钩子或 MCP Server 的插件进入插件库，标为**服务端安装**，再用**安装到 Agent** 把它装到 Agent 上。带服务端模块的插件还会为该 Project 启用并载入，与[安装服务端插件](#服务端插件)一样，正在进行的 Agent 运行会被中止。从链接或 zip 安装的插件只为本服务端启用：其他机器会按包名从 npm 仓库获取，可能拿到另一个同名的包。要在其他机器上运行，请在那台机器上导入。

要把管理员安装的插件从服务端拿掉，打开它的详情，点击**从服务端卸载**。它会先从这台服务端的所有 Agent 卸载（确认里列出这些 Agent），再从各 Project 为本服务端列出的表中移出，最后插件包离开服务端和插件库。有 Project 为所有机器列出它时，在该 Project 的配置里去掉之前会被拒绝。随构建自带的插件不能从服务端卸载；随构建自带的服务端模块用**停用服务端模块**为本 Project 停用。

## 内置插件库

内置插件按分类列出（`PLUGIN_CATEGORIES` 定义于 `packages/core/src/plugin/categories.ts`；插件会陆续增加，以插件库目录为准）：

| 分类 | 插件 | 用途 |
| --- | --- | --- |
| Agent 自进化 | `rsi-workbench` | [自进化工作台](/self-evolution-workbench)：用于创建、导入 Benchmark 并以它评估、优化 Agent 的[工作台](#workbench-插件)，包含两个 Skill：`benchmark-design`（设计和校准能力 Benchmark，或导入已发布的 Benchmark 包）和 `agent-evaluation`（隔离执行单个题目并打分）。RSI 工具包经由它测量。预装在新建的 `default_agent` 上 |
| | `default-rsi-toolkit` | Default RSI Toolkit：用一个 Skill `agent-optimization`（根据实测结果改进 Agent）构成「试跑 → 反思 → 提升」的循环，测量经由 `rsi-workbench` 插件。此前以 `agent-tuning` 之名发布，其余三个 Skill 名称不变，分别移到 `agent-development` 与 `rsi-workbench` |
| | `opro-rsi-toolkit` | OPRO，出自 [Large Language Models as Optimizers](https://arxiv.org/abs/2309.03409)（Yang 等，2023）：依据历史指令与分数提出新指令，保留得分最高的一条。自成一体：自带初始化与评测参考，另附一个演示任务 |
| | `ape-rsi-toolkit` | APE，出自 [Large Language Models are Human-Level Prompt Engineers](https://arxiv.org/abs/2211.01910)（Zhou 等，2022）：从输入 / 输出示例归纳候选指令，保留最优者。自成一体：自带初始化与评测参考，另附一个演示任务 |
| | `ace-rsi-toolkit` | ACE，出自 [Agentic Context Engineering](https://arxiv.org/abs/2510.04618)（Zhang 等，2025）：从训练轨迹进化出一本规则手册（playbook）。自成一体：自带初始化与评测参考 |
| | `awm-rsi-toolkit` | AWM，出自 [Agent Workflow Memory](https://arxiv.org/abs/2409.07429)（Wang 等，2024）：从成功轨迹归纳工作流，存入 Agent 的记忆。自成一体：自带初始化与评测参考 |
| | `skilladam-rsi-toolkit` | [SkillAdam](https://arxiv.org/abs/2609.08944) |
| | `skillopt-rsi-toolkit` | [SkillOpt](https://arxiv.org/abs/2605.23904)：限制文本编辑幅度，按评分筛选候选，并在训练轮次之间总结经验 |
| | `openskill-rsi-toolkit` | 通过检索和独立虚拟验证构建技能库，冻结后进行 baseline／final Benchmark 评测。 |
| | `trace-rsi-toolkit` | TRACE，出自 [TRACE](https://arxiv.org/abs/2608.22793)（Wu 等，2026）：按技能汇总成功与失败轨迹，修订模块化技能库并测量重复运行的一致性。通过指令选择技能，自带 Benchmark、初始化、训练、评测与源码运行包参考，并说明上下文保留等适配 |
| | `rrsi-rsi-toolkit` | RRSI，出自 [Regularized Recursive Self-Improvement of Agent Harnesses](https://arxiv.org/abs/2609.24972)（Xia 等，2026）：余弦退火的 L0 修改预算限定每个提案能捆绑多少处独立改动，停滞时转向从未被检验的组件；防基准过拟合的 Critic 在花费任何测量之前筛掉任务特化的候选；Pruner 把近期最佳增益非正的组件报为删除目标；算法 2 只在越过标定噪声下限且满足 token 成本规则时接纳候选。自成一体：自带初始化、提案、评审、训练、评测与演示任务参考 |
| 办公效率 | `a2ui` | 让回复更易读的富文本组件——选项、表单、分步操作、提示框、Mermaid 图、由数据绘制的统计图（折线、面积、柱状、饼图、散点、直方图或仪表），以及天气、时钟、倒计时、指标和系统资源小组件，以围栏代码块写在普通 Markdown 里，Web App 用自己的组件渲染（用户的选择以普通文字填入输入框），其他界面显示为可读文本——附带中英文 STE 风格写作规则、把天气查询和系统快照直接生成组件块的脚本，以及一个发送前校验、打分的检查脚本（预装） |
| | `data-analysis` | 完成数据分析任务：有限度地检查证据，明确决定是否修改答案，原生处理产出文件，并核验最终输出 |
| | `use-firecrawl` | 通过 Firecrawl API 搜索网页、抓取页面，输出干净的 markdown |
| | `browser-automation` | 用 `penguin browser` 驱动 Agent 浏览器，即桌面应用的[内置浏览器](/builtin-browser)或[你自己的 Chrome](/builtin-browser#使用你自己的-chrome)：以简化 HTML 或纯文本读取页面，用 JavaScript 以及可信的点击和输入操作页面，提取亚马逊订单这样的数据，登录用的是你自己的账号。预装；浏览器本身也由它提供——每个 Project 都列入的服务端模块、应用里的面板与设置，以及 `penguin browser` 命令 |
| | `storage` | [设置 › 存储空间](/settings#存储空间)与 [`penguin storage`](/cli#penguin-storage)：数据根按分类、Project 与 Agent 的空间占用，以及先审阅再删除的草稿区、孤立临时工作区与缓存清理。预装：每个 Project 都列入的服务端模块、页面、命令，以及让 Agent 告诉你空间被什么占用的 Skill（它自己从不删除任何东西） |
| | `use-bento-slides` | Bento 幻灯片，含 `bento-slides` Skill 与幻灯片[工作台](#workbench-插件)（AI PPT）：你在 Bento 编辑器里修改文稿的同时，Agent 修改同一份文稿，双方的修改都会保留。该 Skill 也编写单文件 `.bento.html` 文稿，支持素材到图表的映射、morph 过渡和状态幻灯片（预装） |
| | `humanizer` | 去除任何语言文字中的 AI 写作痕迹，改写成书籍、报纸和百科全书的语体（不预装：需要时从插件库安装） |
| | `goal` | [目标模式](/goal-mode)背后的 stop 钩子：让 Session 持续朝着目标推进，直到完成、受阻或 Token 预算耗尽（新初始化的 `default_agent` 预装；已有的 Agent 从插件库安装） |
| | `plan` | 计划模式：输入框 **+** 菜单里的开关。开着时，每条消息后面都附上一段提示，请 Agent 先和你讨论目标、可选做法与取舍，方向谈定后再动手；不限制任何工具（新初始化的 `default_agent` 预装；已有的 Agent 从插件库安装） |
| | `continual-learning` | Task 运行超过 30 轮才结束时，把 Task 的精简摘录交给后台子 Agent，由它把有长期价值的发现沉淀到 Agent 的 Skill 中（不预装：需要时从插件库安装） |
| | `trace-lookup` | 在会话的 Trace 文件里查回更早的内容：先搜出某个细节所在的行，再只读这几行；用于压缩摘要或模型切换指向 Agent 所接续的上一段上下文的 Trace 时（新初始化的 `default_agent` 预装；已有的 Agent 从插件库安装） |
| | `agent-company` | [公司模式](/company-mode)的完整工具包，包含七个 Skill：`company-setup`（与用户一起创建组织：一次问一个问题、给出摘要供确认，然后执行 `penguin org create`；从不招聘，也不提交工单）、`company-employee`（每个工位 Session 和工单 Session 都要遵循的协议：触发块、工单看板、阻塞、重负载或不可逆的工作先向董事会请示、频道礼仪、预算）、`company-ceo`（把使命拆解为工单、招聘、划分 Workspace、审查、向董事会汇报）、`company-hr`（日历排班、招聘与离职、评估）、`company-finance`（预算、每日审计、告警与暂停）、`company-research`（科研组织的作者与审稿人：先固定评测脚本与指标，在董事会批准的资源额度内跑实验循环、只保留能提升指标的改动，每个结论都交给一个设法推翻它的审稿人）和 `company-mirror`（数字分身公司：每位真实同事对应一个分身，绑定到这位同事的机器人，只传话、不开工单）。组织在创建 CEO、招聘员工时会安装它；需要能创建组织的 Agent 则从插件库安装 |
| | `penguin-support` | PenguinHarness 产品客服，包含 `penguin-support` Skill（依据官方文档和源码解答产品问题、排查故障）和客服[工作台](#workbench-插件)：问题列表、新建问题弹窗，以及支持追问的对话详情。默认 Project 的内置客服 Agent「PenguinHarness Support」自带该插件，其他 Agent 可从插件库安装 |
| 实用工具 | `fridge-keeper` | 按位置、数量和保质期记录食材。 |
| | `action-minutes` | 记录会议决定、跟进行动项并导出纪要。 |
| 娱乐 | `tabletop-desk` | 管理出场顺序、掷骰并记录场景笔记。 |
| | `party-charades` | 两队共用一块屏幕限时猜词。 |
| | `daily-draw` | 每天抽一支签，在手记里写下感想。 |
| 软件开发 | `software-development` | 端到端的软件开发，包含两个 Skill：`software-engineering`（在最小范围内调查、实现和验证）和 `web-design`（生成 Web UI 用的 Penguin 视觉语言） |
| | `use-claude-code` | 通过 SSH 在远程主机上运行 Claude Code：持久 expect 会话、带 stdin 修复的无头 `-p` 模式、tmux 驱动的交互式 TUI，以及多轮连续性（不预装：需要时从插件库安装） |
| AI 应用开发 | `agent-development` | PenguinHarness 上的 Agent 开发，包含六个 Skill：`agent-initialization`（根据需求搭建 Agent：它的 `AGENTS.md`、Skill 与钩子）、`penguin-sdk`（基于 SDK 构建 Agent/AI/RAG 应用，或经 Agent API 把程序接入 Agent；动手前先问用哪种方式）、`penguin-plugin`（搭建 Agent 在对话旁自己维护的 Workbench；构建、测试、分享与提交插件包——见[分享插件](#分享插件)）、`unified-llm-api`（通过 `@prismshadow/mmsp` 调用模型 API）、`penguin-config`（管理模型密钥、默认值和 Vault 机密）和 `penguin-orchestration`（在 shell 里驱动 Agent、Session、成本和定时任务） |
| | `model-development` | 在自己的硬件上做模型开发，包含三个 Skill：`llamafactory`（微调）、`ollama`（运行本地模型）和 `vllm`（在 OpenAI 兼容端点后面提供服务） |
| | `skill-porting` | 把外部来源（插件市场、skills.sh 注册表、GitHub 仓库或本地文件夹）的 Skill 经审查和规范化后移植到 Agent；也可以用其中的 `plugin-porting` Skill 把整个 Codex 或 Claude Code 插件转成 PenguinHarness 插件包，安装到服务端；或用其中的 `agent-porting` Skill 把 Claude Code、Codex、DeepSeek Harness、Qoder、Qwen Code 或 WorkBuddy 的 Agent 迁移成新的 Agent（见[导入 Agent](/agents#导入-agent)） |
| Agent 运行沙箱 | `sandbox-bwrap`、`sandbox-seatbelt`、`sandbox-wsl`、`sandbox-dsh` | 服务端插件，不属于插件库内容：封禁 Agent 执行的每条命令的后端，由管理员安装到服务端。见[服务端插件](#服务端插件)和[设置](/settings#沙盒) |
| 其他 | `agent-state-git` | 服务端插件：以原生 Git 写入与读回工作台版本，代替服务端内置的引擎。见[服务端插件](#服务端插件) |

## 插件文件格式

插件包是一个 npm 包，`package.json` 只存放 npm 的标准字段。插件携带的内容在它的入口源码（`src/index.ts`）中声明：一个空类，其 `@Component` 装饰器把插件的卡片、Skill、钩子包、MCP Server 和 Workbench 作为贡献投给服务端的 `PluginLibraryModule`；默认导出 `{ modules, replaces }` 是它添加的服务端模块。插件包的构建把这份声明写进 `package.json` 旁边的 `ifaces.json`，服务端读取的就是这张表，从不靠运行包本身来检查它。内容本身仍是文件，位于声明点名的路径：

```text
<plugin>/
├── package.json               # npm's fields, the build script and the build's devDependencies
├── tsconfig.json              # what the build compiles: src/
├── src/index.ts               # the declaration: card, Skills, hook package, MCP servers, workbenches
├── ifaces.json                # written by the build; what the server reads
├── icon.svg                   # the plugin's icon (every built-in plugin ships one)
├── README.md                  # optional: what the details show under the description
├── skills/<name>/SKILL.md     # zero or more skills, each with its own date version
└── hooks/*.mjs                # at most one hook package: plain Node scripts
```

```ts
import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

@Component({
  contributes: {
    "PluginLibraryModule.cards": [
      {
        id: "goal.card",
        title: "Goal Mode",
        titleZh: "目标模式",
        descriptionZh: "目标模式：…",
        shortDescription: "Loop the session on an objective until it is done.",
        shortDescriptionZh: "让会话循环推进一个目标直到完成。",
        category: "office-productivity",
        icon: "icon.svg",
        quickStart: { prompt: "…", promptZh: "…", goal: true },
      },
    ],
    "PluginLibraryModule.hooks": [
      {
        id: "goal.hooks",
        version: "2026.10.26.1",
        path: "hooks",
        user_prompt: [{ command: "start.mjs", timeout: 60, trigger: "host" }],
        stop: [{ command: "stop.mjs", timeout: 60 }],
      },
    ],
  },
})
export class GoalPlugin {}

export default { modules: [GoalPlugin] } satisfies Plugin;
```

构建就是插件包的 `build` 脚本 `penguin-gen-ifaces --project tsconfig.json --out ifaces.json`：生成器随 `@prismshadow/penguin-core` 发布，插件包把它与 `typescript` 一起列在 `devDependencies` 中，并把 `ifaces.json` 列进 `files`。只携带 Agent 侧内容的插件没有运行时代码：类体为空，包既不打包，也没有入口。声明中的每个值都要写成字面量，因为服务端读取这张表时不运行插件包：构建会拒绝常量引用、展开语法和计算出的值。改了声明，就要重新构建。

npm 标准字段：

| 字段 | 含义 |
| --- | --- |
| `name` | 必填。合法的 npm 包名；去掉 scope 的部分就是插件名，必须匹配 `^[A-Za-z0-9_-]+$` |
| `version` | 必填。发行版本号，如 `1.2.0`，即插件的版本 |
| `description` | 英文单行描述；没有时卡片显示「暂无描述」 |
| `keywords` | 可选；在 npm 上按 `penguin-plugin` 查找插件 |
| `author`、`license`、`homepage`、`repository` | 可选；详情中展示，包里没有的项不显示 |

贡献的每个条目都带一个以插件名开头的 `id`（`goal.card`、`agent-development.skill.penguin-config`）：

| 贡献 | 条目 | 含义 |
| --- | --- | --- |
| `PluginLibraryModule.cards` | 卡片，至多一张 | 插件在插件页上的样子；字段见下表 |
| `PluginLibraryModule.skills` | `{ name, path }` | 一个 Skill：`path` 是它在包内的目录，如 `skills/a2ui`，`name` 是该目录的名称。没有条目点名的 Skill 目录不会安装 |
| `PluginLibraryModule.hooks` | `{ version, path, stop, pre_tool_use, user_prompt }`，至多一个 | 钩子包。`version` 是它的日期版本 `YYYY.MM.DD.N`，安装时写进 `hooks.json`；`path` 是脚本所在目录，如 `hooks`；各个[钩子点](/agent-loop#stop-hook)分别列出命令，`[{ command: "stop.mjs", timeout: 60 }]`，路径以 `path` 为起点且不得走出它，timeout 单位为秒。`user_prompt` 命令可以另加 `trigger`：`"prompt"`（缺省）表示用户每次提交 Prompt 时运行，`"host"` 表示只在宿主按包名启动该包的流程时运行 |
| `PluginLibraryModule.mcpServers` | `{ name, config, setup }` | 安装插件时加到 Agent 上的一个 MCP Server，见[插件中的 MCP Server](#插件中的-mcp-server) |
| `PluginLibraryModule.workbenches` | `{ name, path }` | 一个 Workbench 应用：`path` 是它的源码目录，如 `workbenches/support`，见 [Workbench 插件](#workbench-插件) |

卡片字段，全部可选：

| 字段 | 含义 |
| --- | --- |
| `title` / `titleZh` | 显示名；没有时卡片显示插件名 |
| `descriptionZh` | 中文描述；没有时用英文描述 |
| `shortDescription` / `shortDescriptionZh` | 卡片上显示的简短文案；没有时用完整描述 |
| `category` | `rsi`、`office-productivity`、`software-development`、`ai-app-development` 之一，Agent 运行沙箱后端用 `sandbox`；缺失或未知的分类归入「其他」 |
| `icon` | 包内一个 SVG 的路径；没有时取包根目录的 `icon.svg`，再没有就显示拼图块。SVG 必须是不含脚本、事件、链接和外部引用的纯图形，且不超过 64 KiB，否则不显示 |
| `preinstall` | 设为 `false` 的插件不进入 `default_agent` 的预装集合，只能从插件库手动安装。不写时只预装插件的 Agent 内容。带服务端模块的内置插件只有显式写 `true`，其模块才列入每个 Project：新建的 Project 都会列入，服务端也会把它一次性列入已有的 Project |
| `defaultInstall` | 设为 `true` 的插件装到此后新建的每个 Agent 上：创建对话框里默认勾选，`penguin agent create --no-default-plugins` 不装；已有的 Agent 不变。管理员装进服务端的插件忽略此字段 |
| `composerMode` | 设为 `true` 时，装有该插件的 Agent 在对话输入框的 **+** 菜单里多出一个以卡片标题命名的开关：开着时，用户每发一条消息都会运行钩子包里 `"trigger": "host"` 的 `user_prompt` 命令，其 context 紧随这条消息。没装该钩子包的 Agent 也列出这个开关，置灰并带「安装」。钩子包没有这样的命令时忽略 |
| `quickStart` | 插件页「快速开始」预填进新对话草稿的演示：`{ prompt: "…", promptZh: "…", skills: ["…"], goal: true }`——一条发出后就能看到插件工作的提示词、要预选的本插件 Skill，以及草稿是否以目标模式打开。页面从不代为发送；不填时，快速开始预选第一个 Skill |
| `references` | 原始论文或上游实现的链接，官网的插件页会列出 |

包是什么由它的表决定，而不是看它有哪些目录。`ifaces.json` 贡献了 Skill、钩子包、MCP Server 或 Workbench 的包是插件库插件；只有卡片不算，所以带卡片的 Agent 运行沙箱后端只是[服务端插件](#服务端插件)。有代码入口、表中列出服务端模块的包是服务端插件，同一个包可以兼为两者。

缺失就是缺失。只有没有合法 `name` 或 `version` 的包才会被拒绝；其他字段缺失时只是显示为缺失，类型不对的字段会被丢弃，并在服务端日志中告警。名称不符合 `^[A-Za-z0-9_-]+$` 的 Skill 目录会被略过并告警，因为任何 Agent 都装不了它；Skill 目录中不是文本的文件（如 PNG）既不读取也不安装。插件的 `package.json` 不存放 PenguinHarness 的字段：早先的包带着的 `penguin` 块不会被读取，带着它却没有 `ifaces.json` 的包不进入插件库，服务端日志记一行。请用 `plugin-porting` Skill 重新转换它。

服务端模块需要的平台，至少要和它投稿的槽一样新。槽是具名的贡献点，例如路由组所在的 `HttpModule.routes`。每个槽、槽数据的每个字段，都随某个发行版本出现。较旧的平台不认识较新的槽，也不认识较新的字段（如路由组的 `origin`）。它的校验于是丢弃该模块投给这个槽的全部贡献：插件缺了这一部分照常运行，**插件**页上它那一行说明原因。内置插件随它运行的服务端一同发布。发布到 npm 的包在 README 里写明它需要的最低版本。

### 插件中的 MCP Server

每个 `PluginLibraryModule.mcpServers` 条目是安装插件时加到 Agent 上的一个 MCP Server。它的形态与 `system_config.yaml` 中 `tools.mcpServers` 的条目相同（见 [MCP Server](/tools#mcp-server)），另可带一个 `setup`：

```ts
"PluginLibraryModule.mcpServers": [
  {
    id: "cloudflare.mcp.cloudflare-api",
    name: "cloudflare-api",
    config: {
      transport: "http",
      url: "https://mcp.cloudflare.com/mcp",
      headers: { Authorization: "Bearer ${CLOUDFLARE_API_TOKEN}" },
    },
    setup: [
      {
        key: "CLOUDFLARE_API_TOKEN",
        label: "Cloudflare API token",
        labelZh: "Cloudflare API 令牌",
        help: "https://dash.cloudflare.com/profile/api-tokens",
      },
    ],
  },
  {
    id: "cloudflare.mcp.notes",
    name: "notes",
    config: { command: "node", args: ["${PLUGIN_ROOT}/server/index.mjs"] },
  },
],
```

| 字段 | 含义 |
| --- | --- |
| `name` | 必填。Server 的名称，也是它的工具名前缀 `mcp__<name>__<tool>`：以字母或数字开头，其后只能是字母、数字、`_` 和 `-`，在包内唯一 |
| `config` | 必填。Server 的配置，与 `system_config.yaml` 中的写法完全相同：传输方式及其字段，以及可选的 `connectTimeoutMs`、`timeoutMs`、`maxOutputLength`、`permission` 和 `oauth` |
| `setup` | 可选。连接之前须由用户设置的 Vault 键：`[{ key: "…", label: "…", labelZh: "…", help: "…" }]`，`help` 是一个 URL 或一句话。配置引用了、却没有 `setup` 条目的键，按键名本身提示设置 |

- `config` 中任意字符串值里的 `${KEY}`（`KEY` 为 Vault 变量名）在 Server 连接时从 Agent 的 Vault 读取，Agent 的配置里保留的始终是引用。每个机密都应这样写：包里从不携带机密。`url` 的主机部分不能使用引用。见 [Vault 引用](/tools#vault-引用)。
- `${PLUGIN_ROOT}` 不是 Vault 键。把插件安装到 Agent 时，它会替换为插件包在服务器上的目录，供命令随包分发的 stdio Server 使用。
- `config.oauth`（`{ "scopes": […], "client_id": "…", "client_secret": "${…}" }`，各字段均可选）表示该 Server 用 OAuth 登录。本版本还不能登录：这样的 Server 照常安装，只有当它的 `headers` 自带 `Authorization`（例如来自 Vault 的 token）时才会连接，否则按「需登录」跳过。
- 不是有效 Server 的条目、名称不合规或重名的条目会被略过并告警；配置中没有任何地方引用的 `setup` 键同样如此。
- 插件的 MCP Server 是配置条目，不是目录：安装时追加到 Agent 的 `system_config.yaml` 中 `tools.mcpServers` 的末尾，文件中的注释保持不变；每个条目带 `plugin: <插件名>`，`${PLUGIN_ROOT}` 已替换。重新安装先删除带这个插件名的全部条目，因此新版本不再携带的 Server 也随之移除；卸载则删除这些条目。存在不属于这个插件的同名条目时，整次安装在写入任何内容之前就被拒绝。这些 Server 从 Agent 的下一个模型上下文起连接。还原 Agent 的默认配置时，它们随 `tools` 一起被覆盖；**安装到 Agent** 可以把它们装回来。

### 插件命名与版本

- 插件名就是去掉 scope 的包名，必须匹配 `^[A-Za-z0-9_-]+$`；内置插件的目录名与之相同。
- 围绕他人产品打造的插件带 `use-` 前缀（如 `use-firecrawl`），名称只表明用途，而不冒充产品本身。
- 自进化工具包的名字以 `-rsi-toolkit` 结尾（`default-rsi-toolkit`、`ape-rsi-toolkit`），一看就知道它是什么；算法工具包唯一的 Skill 与插件同名。
- 插件的版本就是它的 npm 版本，即 `package.json` 的 `version`，随产品发布递增。`computer-use` 从插件市场安装、不随产品自带，它有自己的版本：从 0.1.0 起，只在插件本身改动时递增。每次发布把它的包附到 GitHub Release 上，并把同一个文件发布到 npm。
- 日期版本 `YYYY.MM.DD.N`（日期加当天的序号）属于 Agent 可能在本地改动的事物：每个 Skill 的 `SKILL.md` 自带 `version`，钩子包的版本是它的 hooks 贡献的 `version`。改了 Skill 就递增它的 `version`；改了钩子脚本或 hooks 贡献中的命令就递增该贡献的 `version`；只改卡片则两者都不必递增。CI 对每个 PR 校验这两点（`scripts/check-plugin-versions.mjs`）。
- 日期版本先按日期比较，再按序号比较：`2026.08.29.10` 排在 `2026.08.29.9` 之后。已安装副本只要有一个部件的版本比插件库中同名部件旧，就算落后；更新提示与更新按钮按插件计一次。
- 每个插件都是一个独立的 npm 包 `@penguinharness/<name>`，位于仓库的 `plugins/<name>/`。`@prismshadow/penguin-core` 中的加载器从宿主包（服务端、CLI 或桌面应用）的依赖列表读取插件名，并通过 Node 解析各个包；core 本身不依赖任何插件。桌面应用把同样的包声明为依赖，安装器会将它们打包。运行时，插件文件与表就是插件库内容的唯一事实来源，每次调用都直接读取。在仓库的检出中，`pnpm -r build` 构建全部插件的表，`pnpm dev` 会先构建内容插件的表；改了插件的 `src/index.ts`，就要重新构建该插件。

## Workbench 插件

插件以一个 `PluginLibraryModule.workbenches` 条目 `{ name: "<id>", path: "workbenches/<id>" }` 声明工作台，并在 Skill 之外把应用的 `package.json`、`index.ts` 和界面源文件放在该目录中。应用自己的 `package.json` 是工作台的清单，不是插件的清单：它声明 `penguin.modules` 和日期版本 `penguin.version`（`YYYY.MM.DD.N`）。npm 包的 `files` 列表需包含 `workbenches`。不要携带 `state.json`、点文件或 `node_modules`。

安装插件时，工作台复制到 Agent State 中的 `agent_state/workbenches/<id>/`，Agent 自己编写的工作台也位于这里。更新替换插件携带的源文件，保留记录状态与历史版本；如果名称已被其他插件或手工创建的工作台使用，则拒绝安装。卸载会删除工作台及其状态，此前的版本不再列出。

工作台每次成功加载且源码有变化时，都会记录一个版本，即 `agent_state.git/` 中的一次提交。这是与 Agent 的 `agent_state/` 并列的裸 git 仓库，由服务端自行写入，不需要安装 git。只有工作台的源码入库；它的 `state.json`、服务端生成的 `.build/` 与 `.harness/`、`node_modules/`、Vault 以及 Agent State 的其余内容都不入库。恢复某个版本会把源码精确换成该版本并重新加载，`state.json` 保持不变。仓库位于 Agent State 之外，Agent State 的快照、导出与导入既不携带它，也不改动它。装有 git 时可以读取历史，例如 `git --git-dir=<agent>/agent_state.git log --oneline -- workbenches/<id>`；不要向仓库提交，也不要删除它。由成员的请求（恢复、重载、导入、开关、移除）记录的版本，作者是该成员，名字取其显示名；其余字段，以及 Agent 自己编辑后记录的版本，用服务端的 Git 身份，读法与 git 相同（`GIT_AUTHOR_*` 与 `GIT_COMMITTER_*`，然后是仓库与全局配置中的 `user.*`，然后是 `EMAIL`），都没有时为 `PenguinHarness <penguin@localhost>`。这些提交由服务端自行写入；装上[服务端插件](#服务端插件) `agent-state-git` 后改由原生 Git 写入与读回，工作台越大越快。关闭、恢复、移除、导出或导入工作台，见[工作台](/agents#工作台)。

工作台有三个自己的文件夹，`host.dataPaths()` 建好后以 `{ dataDir, cacheDir, stateDir }` 返回。`dataDir` 即 `<agent>/app/data/<id>/`，与 Agent 的 `agent_state/` 并列，存放工作台与其 Agent 共同读写的文件：处理器用 Node 自带的 `node:fs` 读写（工作台的服务端代码可以直接使用带类型的 Node 模块），页面需要什么由它自己的路由提供；Agent 用自己的文件工具编辑处理器给出的路径。`cacheDir` 即 `<agent>/app/cache/<id>/`，存放可重新生成的文件。`stateDir` 存放 Unix socket、管道、锁等只在运行时有意义的文件，位于数据根目录 `run/` 下的短路径，因为 Unix socket 的路径至多 103 字节；`host.socketPath(name)` 给出要监听的路径，超长时报错并说明上限，在 Windows 上则给出命名管道（`\\.\pipe\…`）。在这些文件夹中写入不触发加载，也不记录版本。在 `workspace-write` 沙盒下，Agent 的命令可以写入这三个文件夹，因此处理器不跟随 Agent 可能留下的链接。导出 Agent 时勾选**含其数据**才带上 `dataDir`，另两个从不导出；移除工作台时三者一并删除。以上是缺省的 Agent 级。从插件安装的应用还可以用 `host.dataPaths("server")`，由本服务器上同一插件工作台的所有副本跨 Project 共用（如 TTS 模型的权重、本地语言模型），或 `host.dataPaths("machine")`，由这台电脑上本 OS 用户的所有 PenguinHarness 共用（如一个精简的本地服务）。这两级只由处理器写入，Agent 的沙盒命令可以读、不能写；它们从不导出，不随工作台删除，也不存放任何一个 Project 不应让另一个看到的内容。

工作台可以在 Agent 工作时实时跟随它发起的会话。页面引入 `../sdk/workbench.js`，这是服务端为每个工作台提供的页面 SDK；`followSession(sessionId)` 以当前登录用户的权限读取该 Session 的 [AMSP 记录](/amsp-records)，回答因此随 Agent 的生成逐字出现；`abortSession(sessionId)` 停止当前这一轮。工作台的服务端代码通过 `host.subscribe(sessionId, listener)` 收到同样的记录。发起任务与保存结果仍由工作台自己的处理器完成，用 `host.sessionResult` 读取结果、定时轮询的做法照常可用。这些都不需要 Agent API 密钥。

工作台打开的 Session 中，每一次工具调用都不经询问直接执行（`allow-all`），与定时任务相同：没有人在场回答审批。这适合让 Agent 干活的工作台。只做对话的工作台（例如角色对话、游戏主持）可以为这类 Session 选用已有的审批模式 `deny-all`：`host.createSession({ approvalMode: "deny-all" })`。该 Session 内的每一次工具调用都被拒绝，模型改用文字作答，用户输入的内容和工作台转交的内容都无法执行命令。不接受其他模式。这样的 Session 与其他工作台 Session 一样默认归档；在 Web App 中打开后，可以在那里修改它的审批模式。

工作台页面也可以用 TSX 编写，直接使用应用自己的组件。在 `ui/` 下的 `index.html` 旁边放一个 `app.tsx`，页面里按 `app.js` 加载它，从 `react`、`react-dom/client` 和 `@prismshadow/penguin-ui` 导入即可。不用安装任何东西：服务端会像检查工作台的服务端代码一样严格地检查页面类型，再编译它，React 和组件也由服务端自己提供，所以页面运行的就是检查它的那一份，离线也一样。类型出错，或者导入了这几个之外的模块，加载会失败并指出文件和行号，上一个版本继续运行。每个组件的确切属性都在 `.harness/ui/` 里，由服务端在编译页面时写入。

```tsx
// ui/app.tsx；ui/index.html 里放 <div id="root"> 和 <script type="module" src="app.js">
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Badge, Button } from "@prismshadow/penguin-ui";

function App() {
  const [done, setDone] = useState(false);
  return (
    <div className="status">
      <Badge tone={done ? "done" : "success"}>{done ? "已完成" : "运行中"}</Badge>
      <Button variant="primary" onClick={() => setDone(true)}>标记完成</Button>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
```

组件会自动跟随用户的主题、强调色、字体与明暗模式。页面上你自己写的元素，用自己的样式表设置样式，颜色和字体取自 `--ui-*` 变量；在这些元素上写 Tailwind 类不会生效。

用纯 HTML 和 JavaScript 写的页面照常可用，通过 `/workbench-ui.css` 获得与应用一致的外观：其中的 `--wb-*` 变量和 `wb-*` 类跟随用户的主题、强调色、字体与明暗模式，`wb-badge` 加上 `data-tone` 属性即可按状态着色。`--wb-*` 只会新增、不会改名；要调整页面样式，在 `:root` 上重新声明它们即可。一个工作台只要有了 TSX 页面，它的所有页面都会改用组件的样式表，所以要把这些页面一起改写。

工作台页面是透明的：页面自己不设背景时，透出应用在它下面的底色——主题的页面色或你设置的自定义背景，与对话页一致。想要不透明的页面，就写 `body { background: var(--wb-canvas); }`（TSX 页面在自己的样式表里用 `var(--ui-canvas)`）。

工作台页面可以把自己的位置记在地址里，刷新、链接与前进后退都回到原处：窗口以 `at` 记下位置（`/apps?app=<agentId>/<workbenchId>&at=…`），整页同样带它（`/app/<projectId>/<agentId>/<workbenchId>[/<标签键>]?at=…`）。页面与宿主用与[系统应用的页面](#应用窗口中的页面)相同的 `penguin:location` 与 `penguin:navigate` 消息交换位置，页面的根元素同样带 `lang` 与 `data-project-id`。两种消息都不发的页面不受影响。

内置 `penguin-support` 插件为默认 Project 的客服 Agent 安装 `penguin-support` Skill 和客服工作台：居中的问题列表、新建问题弹窗，以及支持追问的对话详情。问题运行时，对话框里会随生成显示回答和 Agent 正在做的事，并提供**停止**按钮。新版本以插件更新的形式提供，已安装的副本只在你更新时才被替换。也可以把该插件安装到其他 Agent。

内置 `rsi-workbench` 插件为新 Project 的 `default_agent` 安装 `benchmark-design` 与 `agent-evaluation` 两个 Skill 和自进化工作台，即管理 Benchmark 的应用：创建、导入和导出 Benchmark，用它评估 Agent，再根据分数优化 Agent，每个任务都作为你自己的对话立即发起。它的 Benchmark 是工作台数据，位于 Agent 目录下的 `app/data/benchmark/`，所以装了它的每个 Agent 各有一套。见[自进化工作台](/self-evolution-workbench)。

内置的 `use-bento-slides` 插件提供对话旁的**幻灯片**标签页和应用中心的 **AI PPT**。在首页打开或重命名已有文稿。你与 Agent 可同时修改工作台数据目录（Agent 目录下的 `app/data/slides/`）中的同一份 JSON 文稿，编辑器在接收 Agent 的修改时保留你的待保存内容。可从**历史版本**恢复文稿、导出可编辑的 PowerPoint 文件，或下载能重新导入的独立 Bento HTML 文件。

## 服务端模块能拿到什么

服务端模块只经 `@prismshadow/penguin-server/plugin` 接触宿主。它在 `@Use` 字段里写明要哪个接口，内核把它接到模块树里具备这些成员的节点上：按结构匹配，所以插件也可以在自己的包里声明同样的视图，只写它调用的成员。宿主里没有节点具备这些成员时，该插件不进入这一代，**插件**页说明它缺了哪项要求。较旧的服务端就是这样拒绝为较新版本构建的插件。

插件提供的系统应用所需（PRFC-0036）：

| 接口 | 成员 | 说明 |
| --- | --- | --- |
| `AppData` | `dataPaths(projectId, appId) → Promise<{ dataDir, cacheDir, stateDir }>` | 应用在一个 Project 中自己的文件夹：系统 Agent 以应用 id 为键的 agent 级文件夹（`agents/system_agent/app/{data,cache}/<appId>/`，状态文件夹在 `run/` 下），交出前即已建好。处理器用 Node 的 `fs` 读写。id 不是单个普通路径段时 `400`，服务端没有该 Project 时 `404` `project_not_found`，该 Project 的 `system_agent` 是用户自己的 Agent 时 `409` `system_agent_held`。 |
| `AgentTasks` | `start({ userId, projectId, agentId, prompt, approvalMode, skills?, model?, thinkingLevel?, title? }) → Promise<{ sessionId }>`、`status(userId, sessionId) → Promise<{ status, title, pendingApprovals } \| null>` | 以某个人的名义发起的 Agent 任务，步骤与 Web App 的「发送」相同：此人进不了该 Project 或 Agent 不存在时 `404`，系统 Agent `409` `system_agent_no_sessions`，新建临时 Workspace，Skill 以 `[use_skills]` 块放在正文之前，本轮的驱动者为此人，来源为 `user`（出现在其侧栏，带审批角标与完成通知），审批模式取给定的值。`status` 为 `running`、`completed` 或 `failed`，并给出任务在等的审批数；Session 已不在或此人读不到时为 `null`。发起任务的路由先检查 `requireHuman`。 |
| `Access` | `requireProjectAccess`、`requireProjectOwner`、`canAccess` 等 | 谁能看到、谁拥有一个 Project。 |
| `AgentSkills` | `installedSkills(projectId, agentId) → Promise<string[]>` | 一个 Agent 已装 Skill 的名称，按名称排序：即它的 `skills/<name>/` 中含 SKILL.md 的文件夹。Project 没有该 Agent 时 `404` `agent_not_found`。 |
| `ProjectModels` | `getModels(projectId)` | Project 的模型（密钥已遮蔽）与默认模型。 |
| `ProjectMachines` | `projectApis(projectId)` | Project 使用的机器，各带别名，连接时另带一个访问其 API 的客户端；同机器代理一样，只为管理员读取。 |
| `WorkspaceFiles` | `list`、`read`、`resolvePath` 等 | Workspace 的文件，沿用服务端对链接与大小的防护。 |

插件自己的路由所需的函数，以副本打包进插件：`containedFile(dir, rel)` 与 `uiFileResponse(c, file)` 从插件自己的文件夹提供页面文件，拒绝越界的路径与任何链接；`unzipBounded`、`assertSafeEntryPath`、`assertDistinctPaths`、`specialEntries` 与压缩包上限（`MAX_ARCHIVE_BYTES`、`MAX_ARCHIVE_FILES`、`MAX_FILE_BYTES`、`MAX_TOTAL_BYTES`）用于安全地读取上传的 zip。

系统应用可投稿的数据槽：

- `ProjectsModule.appSeeds` `{ app, path }`：新建 Project 时，包内 `<path>/` 下的每个文件夹以原名复制进该应用的 `dataDir`，名称已被占用的不动。宿主从 `ifaces.json` 读出这项声明并自行复制文件，只对内置包、只在创建时做一次：删掉的不再回来，已有的 Project 不会得到它们。
- `SemanticIdModule.kinds` `{ kind, access? }`，代码半为 `{ takenIds(projectId) }`：`POST …/suggest-id` 可提议的一种 id，kebab-case，避开 `takenIds` 报告的 id；`access: "owner"` 时仅限 Project 的所有者。
- `StartPageModule.metrics` `{ key, title, titleZh?, icon?, order, value, app? }`：开始页排在自带计数之后的一个计数，构建包时即已确定；`app` 为点击后打开的系统应用的页面键。`GET /api/contributions` 以 `startMetrics` 交出它们。

## 应用窗口中的页面

服务端模块经 `WebModule.pages` 为 Web App 贡献页面。以 iframe 渲染（`renderer: { iframe: { src } }`，`src` 由模块自己的路由提供）、带 `title` 与 `app: { order }` 的页面是系统 Agent 的系统应用：它的图块在应用中心，点开后与 Agent 的应用一样在应用中心的窗口中运行——最小化后继续运行，全屏以无窗口外框的整页绘制同一个文档，关闭即结束。

- **地址**：窗口为 `/apps?app=system_agent/<页面键>`。页面自己的位置记在 `at`，即应用内的路径与查询串（URL 编码）。iframe 的 `src` 以片段（`#/<路径>?<查询串>`）带上初始位置。不带 `at` 的地址（例如点图块）让运行中的窗口回到页面当前所在的位置。
- **旧地址**：页面的 `path` 及其下的每个地址都打开窗口，并替换历史记录中的当前项：`/reports/r1?tab=a` 即 `/apps?app=system_agent/reports&at=%2Fr1%3Ftab%3Da`。
- **消息**（`postMessage`，同源）：
  - `{ type: "penguin:location", at }` 双向。页面在内部每次换位置都发它，宿主替换 `at` 而不新增历史记录，所以页面应以 `history.replaceState` 而非 `pushState` 换位置；宿主一侧的地址改变时（后退、前进、粘贴地址），宿主向页面发同样的消息，页面不重载即前往该处。
  - `{ type: "penguin:navigate", to }` 请宿主前往 `to`，须是本应用不在 `/api/` 下的路径，例如 `/chat/<sessionId>`；窗口随之最小化并继续运行。
  - 宿主只接受来自自己窗口中那个 iframe 的消息；页面也应只接受来自 `window.parent` 的消息。
- **上下文**：iframe 的根元素带 `lang`（`zh-CN` 或 `en`）与 `data-project-id`，界面语言或当前 Project 改变时随即更新；它们与宿主写进每个工作台页面的主题并列。iframe 自己不绘制底色。

Agent 工作台的页面沿用同样的地址、消息与上下文，在它的窗口（`/apps?app=<agentId>/<workbenchId>&at=…`）与整页（`/app/<projectId>/<agentId>/<workbenchId>[/<标签键>]?at=…`）中都是如此，见 [Workbench 插件](#workbench-插件)。

不带 `app` 的贡献 iframe 页面在它的 `path` 上以整页打开，iframe 的规则相同。安全模式不绘制任何服务端贡献，这样的应用因此不出现。

## 校验格式

没有哪一步靠「跑一遍插件包」来判断它是什么：表说了算。两处检查读这张表和它周围的包，读到的是同一份生成的文件，所以结论一致：

- **索引仓 CI**检查提交的包：清单可解析、路径拼出它的名字、版本与内容哈希；元数据与 npm 所服务的相符；按 lock 安装得到的正是哈希指向的内容；包是可装载的 ESM 且带 `activate` 导出；许可证在允许清单。这些是提交协议的规则，[CONTRIBUTING](https://github.com/Prism-Shadow/penguin-harness-plugins/blob/main/CONTRIBUTING.md)（插件索引仓库）是它们的权威。
- **本地**，构建包（`penguin-gen-ifaces` 重新生成 `ifaces.json`，过期的表会被具名拒绝），再按服务端的方式装载一次——在部署上走 Project 的 `[plugins]` 表，或走测试所驱动的装载器。声明与表对不上、或表不是构建写出来的包，会被跳过并报告原因。

## 插件从哪里来

四个来源，四条规则——界限在于这项能力是否值得推送给每位用户，以及是否值得跟随 PenguinHarness 的发版节奏：

1. **harness 自己的模块（`library/` 与主包）**是 PenguinHarness 的组成部分，而不是需要独立收录的插件：核心平台能力位于 `library/` 和 `packages/`，能够独立出来的功能会移进 `plugins/` 下的内置插件——Agent 浏览器是第一个，即 `browser-automation`。只有所有部署都需要的基础能力才进入主包或 `library/`。今天的包布局见[架构](/architecture)。
2. **builtin plugins（`plugins/` 与主仓锁定的外部内置插件）**随 PenguinHarness 发货——一个插件一个 npm 包，按分类列在[内置插件库](#内置插件库)。安装它从 npm 或其 Release 产物取包，桌面应用把自己的一组插件直接打进安装包。只有值得推送给每位用户、值得随 PenguinHarness 一同发版维护的能力才适合进入这里。围绕他人产品打造的插件带 `use-` 前缀（`use-firecrawl`），自进化工具包的名字以 `-rsi-toolkit` 结尾。
3. **third-party plugins** 收录进[插件索引](https://github.com/Prism-Shadow/penguin-harness-plugins)——一条 PR 一个条目，走那个仓库自己的收录协议。这是面向特定领域、实验性或独立发版插件的默认路径。服务端在**插件**页把索引与内置清单合并；索引只管发现，包仍从条目指名的渠道安装。
4. **自己的或未收录的插件**不需要索引：用 `penguin plugin link` 把本机目录链接进服务端的插件前缀——目录留在原地、原位引用，与安装的插件走同一条装载路径；已发布的包也可按 npm 名直接装，或经 zip、仓库链接导入。

## 分享插件

插件索引仓库的 [CONTRIBUTING](https://github.com/Prism-Shadow/penguin-harness-plugins/blob/main/CONTRIBUTING.md) 是收录协议的权威；本页与 `penguin-plugin` 技能指向它、不复述它的规则——两者与它不一致时，以它为准。简述：先发布包（npm 就是渠道的全貌——条目至少要有一个 harness 能取到压缩包的来源，字节由条目的哈希钉住），让工具写条目（`pnpm new-entry <name>@<version>`），填 `categories` 与 `owners`，跑本地检查，然后开一条恰好带一个条目的 PR。CI 决定机械问题；评审是人。

`penguin-plugin` 技能把同样的步骤带进 harness 会话，并连同另外两条路——按 npm 名安装、或链接本机目录——以及分享前测试一个包的方法（用 `PENGUIN_HOME` 起独立实例、`penguin plugin link` 链进插件前缀）：它驱动协议而不复制协议，两者在同一次改动里一起更新，步骤版永不偏离它驱动的规则。

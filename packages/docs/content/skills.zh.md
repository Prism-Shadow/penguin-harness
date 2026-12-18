---
title: 技能与插件
description: 浏览插件，为 Agent 安装 Skill 和钩子包，为 Project 添加服务端插件，在对话中使用 Skill，编写自己的 Skill。
---

**Skill** 是一组可复用的指令，Agent 在任务用得上时才去读取。**钩子包**是一组脚本，由 harness 在 Agent 循环的固定节点运行。**插件**可以包含 Skill、钩子包、MCP Server，或其中几样。全部内置插件组成插件库，列在 Web App 的**插件市场**页面上；同一页面还列出[服务端插件](#服务端插件)，这类插件扩展的是服务器，而不是 Agent。

- **想给 Agent 添加新能力？** 见[浏览插件](#浏览插件)和[在 Agent 上安装插件](#在-agent-上安装插件)。
- **有更新可装？** 见[更新已安装的插件](#更新已安装的插件)。
- **想让 Agent 用上指定的 Skill？** 见[在对话中使用 Skill](#在对话中使用-skill)。
- **想把 Skill 放在代码仓库里？** 见[项目 Skill](#项目-skill)。
- **要管理某个 Agent 的 Skill 和钩子？** 见[管理 Agent 的 Skill](#管理-agent-的-skill) 和[钩子包](#钩子包)。
- **要添加沙箱后端或其他服务端插件？** 见[服务端插件](#服务端插件)。
- **想自己写 Skill？** 见[编写 Skill](#编写-skill)。
- **想了解文件格式和内部机制？** 见[工作原理](#工作原理)。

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

安装的是整个插件：包括全部 Skill、钩子包和 MCP Server。新对话立即生效。已经打开的对话里，钩子包和 MCP Server 从下一轮起生效，Skill 在下一次压缩后生效。

带 stdio MCP Server 的插件，装到还没有它的 Agent 上之前会先询问：对话框给出该 Server 在这个 Agent 每次开启会话时于本服务器上运行的命令。更新的确认同样给出该命令，选了这类插件创建 Agent 或招聘员工时也是如此。

MCP Server 可能要先有一些值才能连接，例如 API token。插件会列出这些键，值存放在 Agent 的 [Vault](/agents#密钥保险柜标签页) 里，从不写进插件或 Agent 的配置。缺键时，Agent 那一行显示钥匙图标，指向它可以看到缺少哪些键。Project owner 点击该行的**设置**，为每个键填一个值；Vault 中已有的键显示为已设置，不再要值。其他成员能看到缺少哪些键，以及由 owner 填写。也可以在 Agent 的**密钥保险柜**标签页添加这些键。用 OAuth 登录的 Server 改为显示登录图标：本版本还不能登录，这个 Server 保持未连接。两种情况下插件都算已安装，对话连接时跳过这个 Server。

Agent 上已有同名、但不是这个插件装的 MCP Server 时，安装会被拒绝并给出该 Server 的名称，什么都不写入。请先在 Agent 的**工具**标签页把那个 Server 改名或移除。

卸载插件：把鼠标移到 Agent 旁的**已安装**上，点击**卸载**并确认。卸载会删除已安装的 Skill 和钩子文件，包括本地做过的修改，从 Agent 上移除这个插件的 MCP Server，并删除它的工作台及历史版本。工作台的数据保留在 Agent 目录中：确认时会列出每个数据文件夹的路径和大小，重新安装该插件即可找回。要一并删除数据，请在确认前勾选**同时删除其数据**。服务端一次删除全部部件；有部件没能删除时，提示会写明是哪一个，其余部件照常删除。Agent [插件标签页](/agents#插件标签页)的**插件**子页面上也有同样的**卸载**，确认前会逐项列出部件；那里也能在这一个 Agent 上安装和更新插件。

任何 Project 成员都可以安装和更新插件，卸载插件只有 Project owner 可以操作。

其他安装方式：

- 创建 Agent 时，在**创建 Agent** 对话框的**插件**字段里选择插件，见[智能体](/agents)。
- 内置 Agent `default_agent` 初始化时会装上整个插件库，标记了 `preinstall: false` 的插件除外。[内置插件库](#内置插件库)的表格注明了哪些插件不预装。
- 插件库之外的 Skill 或钩子包，可以在 Agent 的设置页导入，见[导入 Skill](#导入-skill) 和[导入钩子包](#导入钩子包)。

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
> 更新会用插件库里的副本重装每个 Agent 上已安装的 Skill 和钩子文件，并替换该插件在 Agent 上的 MCP Server，本地修改会全部丢失。需要保留的话，先导出备份，见[管理 Agent 的 Skill](#管理-agent-的-skill)。

**忽略**会隐藏提示和侧边栏红点，直到插件库版本再次变化。卡片上的更新按钮仍然保留。

## 在对话中使用 Skill

Agent 能看到每个已发现 Skill（Workspace 里的项目 Skill、SDK 显式指定的用户目录 Skill 与已安装 Skill）的名称和描述，标记了 `disable-model-invocation: true` 的手动触发 Skill 除外，任务需要时才读取完整指令。要确保 Agent 使用某个指定 Skill：

1. 在消息输入框点击**技能**，然后选择一个或多个 Skill。也可以输入 `/` 加 Skill 名称来选择。
2. 输入任务内容，发送消息。

选中的 Skill 以标签形式显示在文本上方，发出的消息会显示「使用技能：*name*」。如果只发送 Skill 不带任何文字，消息会变成「使用 *name* 技能」。消息提到某个 Skill 却没有给出任务时，Agent 会先询问你需要什么，再开始执行。

**技能**菜单与 `/` 选择器会一并列出当前 Agent 已安装的 Skill，以及当前 Workspace 发现的项目 Skill（包含 `disable-model-invocation: true` 的手动触发 Skill），Task 运行期间不可用。

插件卡片上的**快捷调用**一步就能做到同样的事：打开一个新对话草稿，选好 Skill 并填入「使用 *name* 技能」，但不会发送。

### 项目 Skill

放在代码仓库里的 Skill，会在 Session 运行于持久化 Workspace 时自动发现，无需安装或复制到 `agent_state/skills/`。在 Git 仓库中（含 worktree 与 submodule），发现从当前 Workspace 目录出发，逐级向上扫描祖先目录直至最近的 Git 根目录；不在 Git 仓库中时，只扫描当前 Workspace 目录本身。临时 Workspace 会跳过项目发现。

优先级从高到低排列，同名时高优先级生效，符号链接目录按规范路径去重：

1. 当前 Workspace 目录内的 `.agents/skills`，然后是 `.claude/skills`。
2. 逐级向上的每个父目录直至 Git 根目录，每级先 `.agents/skills` 再 `.claude/skills`。
3. 用户级 `~/.agents/skills`，仅当调用 SDK 时通过 `createAgent({ userHomeDir })` 显式传入 `userHomeDir` 才会扫描。服务端从不读取进程默认主目录。
4. Agent 上已安装的 Skill（`agent_state/skills/`）。

发现的外部 Skill 留在原位，从不复制到 `agent_state/skills/`。它们在 `{{SKILL_METADATA}}` 中带有绝对 `SKILL.md` 路径，Agent 直接按该路径读取正文。在 `SKILL.md` 的 frontmatter 中写入 `disable-model-invocation: true` 会将该 Skill 排除在自动注入的 `{{SKILL_METADATA}}` 之外，但 Web 输入框的**技能**与 `/` 菜单及显式 `[use_skills]` 仍能选用它，Harness 会附上它的绝对 `SKILL.md` 路径，并提示模型以该路径为基准解析相对资源。

在 HTTP API 中，`GET /api/projects/:projectId/agents/:agentId/skills?workspace=<绝对路径>` 会针对该已存在的绝对目录执行发现（同样不读取环境主目录），供输入框选择器使用；不带 `?workspace=` 查询参数时，接口只返回已安装 Skill，专用于 Agent 管理。

例如，一个仓库同时包含根目录 Skill 与子包内的手动触发 Skill：

```text
my-repo/
├── .git/
├── .agents/skills/repo-conventions/SKILL.md
├── .claude/skills/legacy-lint/SKILL.md
└── apps/web/
    └── .agents/skills/deploy-preview/SKILL.md
```

```md
---
name: deploy-preview
description: Deploy the current branch to a staging preview URL.
disable-model-invocation: true
---

# Deploy Preview

Run `pnpm build` and publish the staging preview...
```

在 `/path/to/my-repo/apps/web` 打开 Session 时，`repo-conventions` 和 `legacy-lint` 会带着各自的绝对 `SKILL.md` 路径注入 `{{SKILL_METADATA}}`（若 `apps/web/.agents/skills/` 里也有同名 `repo-conventions`，就近目录优先）。`deploy-preview` 不会进入自动提示词元数据，但会出现在 Web 输入框中，通过 `/deploy-preview` 或 `[use_skills]` 调用时，Agent 会就地读取 `/path/to/my-repo/apps/web/.agents/skills/deploy-preview/SKILL.md`。

## 管理 Agent 的 Skill

要查看某个 Agent 上安装的 Skill，打开**智能体**，选中这个 Agent，然后打开**插件**标签页的**技能**子页面。全部已安装的 Skill 都列在那里（项目 Skill 留在各自的 Workspace 中，作为仓库文件管理），点击一行即可只读查看它的文件。来自插件的 Skill 在名称后带拼图图标，指向它可以看到是哪个插件，点击在**插件**子页面中高亮该插件所在的行。

- 每行显示一个 Skill 的名称、简短描述和版本，附两个操作：**打包导出**把 Skill 下载为 zip 文件，**卸载**删除 Skill 目录。
- **启用技能**控制系统提示词中是否列出已发现的 Skill。关闭后，Agent 不知道存在哪些 Skill，但你在对话中选中的 Skill 仍然生效。这个开关和**技能提示词**只有 Project owner 能改。
- **技能提示词**是系统提示词里介绍 Skill 列表的一段文字。其中的 `{{SKILL_METADATA}}` 占位符会展开为每个允许模型自动调用的已发现 Skill 一行，外部 Skill 会附带其绝对 `SKILL.md` 路径。

要更新插件带来的 Skill，在**插件**子页面上该插件的那一行点击**更新**，或者到**插件市场**页面更新。两处都能从插件库安装插件。

### 导入 Skill

导入插件库之外的 Skill 有两种方式。推荐第一种：Agent 会先读取并审查 Skill，然后再安装。

通过对话导入：

1. 在**插件**标签页的**技能**子页面点击**导入技能**。
2. 在**技能来源**中填入网页、GitHub 仓库或目录、本地路径，或者其他生态的安装命令，例如 `npx skills add <name>`。
3. 点击**打开新对话**。新对话打开后，Prompt 已经填好。也可以点击**复制 Prompt**，拿到别处使用。
4. 发送消息。Agent 会完整读取来源，检查是否安全，然后安装 Skill。如果安装了 `skill-porting` Skill，Agent 会按它的流程操作。

通过上传 zip 文件导入：

1. 在**插件**标签页的**技能**子页面点击**导入技能**。
2. 在**上传技能 zip 包**下点击**选择 zip 文件**。zip 包的根目录下必须有 `SKILL.md`，或者有且仅有一个包含 `SKILL.md` 的顶层目录。
3. 如果已安装同名 Skill，点击**覆盖安装**确认。覆盖安装会替换全部文件。

zip 文件最大 14 MB，最多 200 个文件；解压后单个文件不超过 5 MB，总量不超过 20 MB。

## 钩子包

钩子包在 Agent 循环的[钩子点](/agent-loop#钩子)运行脚本：你每次发送消息时、工具调用之前，以及 Task 结束时。比如[目标模式](/goal-mode)就由 `goal` 插件的钩子包驱动。

钩子包通常随插件库里的插件一起安装，但 Agent 的 `agent_state/hooks/<name>/` 下任何带 `hooks.json` 的目录都是钩子包：从插件库安装的、从 zip 导入的，或者由你或 Agent 自己手写的。目录名就是包名，手写的清单会被宽容地读取，见[钩子包清单](#钩子包清单)。

对话在每次开启模型上下文时读取已安装的钩子包：开始时、每次压缩之后，以及恢复时。因此写进目录的钩子包在新对话里立即生效，在已经打开的对话里从下一次压缩起生效。经 Web App 或 API 安装、导入 zip 或卸载时，已经打开的对话生效得更早，从下一轮开始，因为服务端会在 Agent 的运行时空闲时重建它们。

要管理某个 Agent 的钩子包，打开**智能体**，选中这个 Agent，然后打开**插件**标签页的**钩子**子页面。全部钩子包都列在那里；来自插件的在名称后带拼图图标。

- **启用钩子**是整个 Agent 的钩子总开关，不能按包单独开关。开启时，这个 Agent 启动的每个 Session 都会运行全部已安装的钩子包；关闭时，任何 Session 都不运行钩子，已安装的包仍然保留。改动从下一轮开始生效，已经打开的对话也是如此；已经在运行的 Task 沿用它的钩子，除非 Task 结束之前压缩开启了新的上下文。只有 Project owner 能改这个开关。
- 每行显示包的名称、运行的钩子点、描述和版本，附**打包导出**和**卸载**两个操作。

### 导入钩子包

通过对话导入：

1. 在**插件**标签页的**钩子**子页面点击**导入钩子**。
2. 在**钩子来源**中填入 URL、GitHub 仓库、本地路径、描述你想要的钩子的一段文字，或者其他工具的钩子配置，例如 Claude Code `settings.json` 里的 `hooks` 块。
3. 点击**打开新对话**或**复制 Prompt**。
4. 发送消息。Agent 会读取来源，审查每个脚本，然后把包安装到这个 Agent 上。

通过上传 zip 文件导入：

1. 在**插件**标签页的**钩子**子页面点击**导入钩子**。
2. 在 **上传钩子包 zip** 下方点击**选择 zip 文件**。zip 包的根目录下，或唯一一个顶层目录里，必须有 `hooks.json` 和脚本文件。`hooks.json` 里的每个命令都必须指向 zip 包内的文件。
3. 如果已安装同名包，点击**覆盖安装**确认。

> [!WARNING]
> 导入的钩子包立即生效。只要 Agent 开着钩子，这些脚本就会在本机的每个钩子点运行，请只导入你信任的包。它们在对话的[沙盒](/settings#沙盒)下运行，与 Agent 的命令遵守同一份策略；沙盒关闭时，它们拥有 harness 自身的权限。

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

要导入插件，点击页头的**导入插件**。只有管理员能看到这个按钮。插件装进页面所显示机器的插件库：本服务端，或页头选中的那台机器，弹窗标题会写明。由那台机器获取链接、解包文件并保存插件包，**Agent 安装**也会用那台机器的默认 Agent 打开对话。弹窗的每个标签页是一种安装方式，打开时位于**Agent 安装**：

- **Agent 安装**：来源是网页、仓库、仓库中的文件夹、Codex 或 Claude Code 插件，或一段描述时，把它填进来源一栏。也可以先选一个示例。弹窗会为 Project 的默认 Agent 生成一段 Prompt。Agent 审阅插件包后用 [`penguin plugin install`](/cli#penguin-plugin) 安装；来源还不是 PenguinHarness 插件包时，Agent 先按 `skill-porting` 插件中的 `plugin-porting` Skill 把它转成插件包，再安装自己构建的文件夹。展开**完整提示词**可预览或复制，也可以点**打开新对话**新建一份草稿；在你发送之前什么都不会发生。
- **文件**：选择一个插件包目录的 zip（例如导出得到的文件），或 `npm pack` 生成的 `.tgz`（例如发布页的 tarball）。`package.json` 位于根目录或唯一的顶层目录内，包已构建（带着构建写出的 `ifaces.json`），且不含 `node_modules`。服务端已装有这个包的其他版本时，弹窗会先询问是否替换。只上传你信任的来源。
- **npm**：输入 npm 包名，可带版本、范围或标签（如 `@scope/name` 或 `name@1.2.0`），然后点击**安装**。服务端用 npm 从 npm 仓库安装它。
- **链接**：输入指向 git 仓库或 tarball 的 https 链接（如 `https://github.com/acme/penguin-notes`），然后点击**安装**。服务端用 npm 获取并安装它，会访问你给出的任意 https 地址，包括内网地址。路径、`http:` 链接和带凭据的链接会在运行任何东西之前被拒绝。指向 GitHub 仓库中某个文件夹或文件的链接（`…/tree/…`、`…/blob/…`）同样会被拒绝，因为 npm 无法安装它：输入框下方提供**改为让 Agent 安装**，点击后带着这个链接切到「Agent 安装」。

转换时保留 PenguinHarness 插件能承载的部分，其余的列出来。上游的 Skill 成为插件包的 Skill，frontmatter 精简为 `name`、`description` 和日期 `version`。显示名、短描述、分类、SVG 图标和第一条默认 Prompt 写进插件包的卡片。MCP Server 同样带入：该 Skill 的 `port-mcp.mjs` 脚本把 Codex 的 `.mcp.json` 或 Claude Code 的 `mcpServers` 映射转成插件包的 [MCP Server 条目](#插件中的-mcp-server)。它的 `write-module.mjs` 脚本把这些全部声明在插件包的 `src/index.ts` 中，Agent 先构建插件包（`npm install`，然后 `npm run build`），再安装它。`<GMAIL_PUBLIC_CLIENT_ID>` 这类占位符和上游 Server 读取的环境变量都转成指向 Vault 的 `${KEY}` 引用，并逐个列为待设置的键；上游公开的 client secret 不带入，同样改为待设置的键；随插件分发的 stdio 命令改写为以 `${PLUGIN_ROOT}` 开头。只是转向某个 Skill 的命令、子 Agent、其他工具的钩子、托管应用和图片都不带入，插件包的 README 在「未带入」一节逐项列出。托管应用（`.app.json`）是 ChatGPT 的连接器 id，只在 ChatGPT 内部有效。

无论从哪种方式安装，这个包的安装脚本都会以服务端用户的身份在服务器上运行，与从 npm 安装时相同。包里的 stdio MCP Server 是一条命令：装有它的 Agent 每次开启会话，服务器都会运行它，会话设置了[沙盒](/settings#沙盒)时在沙盒内运行；远程 MCP Server 则是服务器要连接的地址。插件详情会把两者都列出来。与 PenguinHarness 自带的服务端插件同名的包会被拒绝，安装后发现不是插件的包也会被拒绝；从链接安装时，被拒绝之前它的安装脚本已经运行过。

没有 npm 的服务端（桌面端在未安装 Node.js 时即如此）会自己安装没有依赖、没有安装脚本的包：按包名从「插件源」设置的 npm registry 及其镜像安装，从 zip 或包目录导入，卸载也同样不经 npm。解包之前先按 registry 固定的 sha512 校验下载内容，只写入普通文件；从 zip 或目录安装时只取 `npm pack` 会发布的文件，被 `.gitignore` 或 `.npmignore` 排除的文件（如 `.env`）不会装进去。在这样的服务端上，需要 npm 的包和任何链接都会被拒绝，并说明原因、提示安装自带 npm 的 Node.js；装好后重启 PenguinHarness，让它找到 npm。

之后的效果取决于插件本身。只含 Skill、钩子或 MCP Server 的插件进入插件库，标为**服务端安装**，再用**安装到 Agent** 把它装到 Agent 上。带服务端模块的插件还会为该 Project 启用并载入，与[安装服务端插件](#服务端插件)一样，正在进行的 Agent 运行会被中止。从链接或文件安装的插件只为导入它的那台机器启用：其他机器会按包名从 npm 仓库获取，可能拿到另一个同名的包。要在其他机器上运行，请在页头选中那台机器再导入一次。

要把管理员安装的插件从服务端拿掉，打开它的详情，点击**从服务端卸载**。它会先从这台服务端的所有 Agent 卸载（确认里列出这些 Agent），再从各 Project 为本服务端列出的表中移出，最后插件包离开服务端和插件库。各 Agent 的工作台数据默认保留，确认里写明总大小；勾选**同时删除工作台的数据**则一并删除。有 Project 为所有机器列出它时，在该 Project 的配置里去掉之前会被拒绝。随构建自带的插件不能从服务端卸载；随构建自带的服务端模块用**停用服务端模块**为本 Project 停用。

## 编写 Skill

一个 Skill 就是一个包含 `SKILL.md` 文件及其引用文件的目录，既可以安装在 Agent 的 `agent_state/skills/` 下，也可以放在 Workspace 的 `.agents/skills/` 或 `.claude/skills/` 下作为[项目 Skill](#项目-skill)自动发现。

1. 已安装 Skill 需创建目录 `agent_state/skills/<name>/`（目录名须匹配 `^[A-Za-z0-9_-]+$`）；项目 Skill 则在仓库中创建 `.agents/skills/<name>/` 或 `.claude/skills/<name>/`。
2. 在目录里创建 `SKILL.md`：先写一个包含 `name` 和 `description` 的 frontmatter 块（仅手动触发时可加上 `disable-model-invocation: true`），后面写正文指令。示例如下。
3. 添加 `SKILL.md` 引用的其他文件，比如它链接到的 `reference/` 目录。

```md
---
name: my-skill
description: One-line English description injected into the system prompt.
---

# My Skill

Concrete steps, boundaries and acceptance criteria...
```

下次组装系统提示词时，Agent 就会加载这个 Skill。没有 `SKILL.md` 的目录不算 Skill。由于每次读取都直接访问文件，你也可以就地修改任何 Skill。

Skill 自身没有图标。已安装的 Skill 或钩子包显示来源插件的图标。没有插件图标时（比如你自己写的 Skill），Skill 显示书本图标，钩子包显示钩子图标。

### 持续改进 Skill

Agent 可以在 Task 中重写自己的 `SKILL.md`。结合 Benchmark 评估和优化，这就形成了完整的改进闭环；参见[自我进化](/self-improvement)。修改 Skill 时，把 `version` 设为当天的日期加下一个序号。

长 Task 也能把经验沉淀回来。装上 `continual-learning` 插件后，一个 Task 运行超过 30 轮才结束时，插件的 stop 钩子会把这个 Task 的精简摘录交给一个后台子 Agent，由它把有长期价值的发现写进相关的 `SKILL.md` 文件，见 [Agent 循环](/agent-loop#stop-hook)。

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
| | `use-keenable` | 通过 Keenable 搜索网页、以 markdown 读取页面：无需 key 的 MCP 服务器加一个 curl Skill，可选在 Vault 中放 key 以提高限额（不预装：由 [PenguinHarness Apps](https://github.com/Prism-Shadow/penguin-harness-apps) 仓库发布，需要时从插件市场安装） |
| | `multimodal-tools` | 把项目的模型当作工具使用，包含两个 Skill：`multimodal-tools`（用 `penguin tools` 生成文字、理解图片、搜索网页、读取网页、生成图像、视频或语音，以及转写录音）和 `deep-research`（深入调研一个问题：子问题交给子 Agent，按来源本身的语言搜索，用 `penguin tools fetch` 阅读一手来源，记录来源日志，并在工作区保存附编号来源的 Markdown 报告）。只要答案取决于网上的信息，Agent 就先用它搜索、读取网页，而不是凭记忆回答。预装：它的服务端模块为每个 Project 提供 `penguin tools`，每个工具使用项目设置 › 多模态模型中为它绑定的模型 |
| | `browser-automation` | 用 `penguin browser` 驱动 Agent 浏览器，即桌面应用的[内置浏览器](/builtin-browser)或[你自己的 Chrome](/builtin-browser#使用你自己的-chrome)：以简化 HTML 或纯文本读取页面，用 JavaScript 以及可信的点击和输入操作页面，提取亚马逊订单这样的数据，登录用的是你自己的账号。你要求 Agent 在浏览器或某个网站上操作，或者任务离不开你的登录状态时，Agent 才使用它；查资料走网页搜索。预装；浏览器本身也由它提供——每个 Project 都列入的服务端模块、应用里的面板与设置，以及 `penguin browser` 命令 |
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
| 软件开发 | `software-development` | 端到端的软件开发，包含两个 Skill：`software-engineering`（在最小范围内调查、实现和验证）和 `web-design`（以一流产品为标杆设计网页与应用界面：先研究参考，动手前就形式与视觉方向向用户问一轮，设计每一种状态，再渲染并自查；PenguinHarness 自己的视觉语言保留为可选方向之一） |
| | `use-claude-code` | 通过 SSH 在远程主机上运行 Claude Code：持久 expect 会话、带 stdin 修复的无头 `-p` 模式、tmux 驱动的交互式 TUI，以及多轮连续性（不预装：需要时从插件库安装） |
| AI 应用开发 | `agent-development` | PenguinHarness 上的 Agent 开发，包含六个 Skill：`agent-initialization`（根据需求搭建 Agent：它的 `AGENTS.md`、Skill 与钩子）、`penguin-sdk`（基于 SDK 构建 Agent/AI/RAG 应用，或经 Agent API 把程序接入 Agent；动手前先问用哪种方式）、`penguin-plugin`（把应用做成带工作台（Workbench）的插件包，安装到 Agent 并放进应用中心，或只在一个 Agent 上搭建工作台；构建、测试、分享与提交插件包——见[插件](/plugins#分享插件)）、`unified-llm-api`（通过 `@prismshadow/mmsp` 调用模型 API）、`penguin-config`（管理模型密钥、默认值和 Vault 机密）和 `penguin-orchestration`（在 shell 里驱动 Agent、Session、成本和定时任务） |
| | `model-development` | 在自己的硬件上做模型开发，包含三个 Skill：`llamafactory`（微调）、`ollama`（运行本地模型）和 `vllm`（在 OpenAI 兼容端点后面提供服务） |
| | `skill-porting` | 把外部来源（插件市场、skills.sh 注册表、GitHub 仓库或本地文件夹）的 Skill 经审查和规范化后移植到 Agent；也可以用其中的 `plugin-porting` Skill 把整个 Codex 或 Claude Code 插件转成 PenguinHarness 插件包，安装到服务端；或用其中的 `agent-porting` Skill 把 Claude Code、Codex、DeepSeek Harness、Qoder、Qwen Code 或 WorkBuddy 的 Agent 迁移成新的 Agent（见[导入 Agent](/agents#导入-agent)） |
| Agent 运行沙箱 | `sandbox-bwrap`、`sandbox-seatbelt`、`sandbox-wsl`、`sandbox-dsh` | 服务端插件，不属于插件库内容：封禁 Agent 执行的每条命令的后端，由管理员安装到服务端。见[服务端插件](#服务端插件)和[设置](/settings#沙盒) |
| 其他 | `agent-state-git` | 服务端插件：以原生 Git 写入与读回工作台版本，代替服务端内置的引擎。见[服务端插件](#服务端插件) |

## 工作原理

本节介绍上文各项操作背后的文件格式、命名和版本规则，以及加载与安装机制。

### 插件文件格式

插件是一个 npm 包。它的 `package.json` 只存放 npm 的标准字段。插件为 Agent 携带的内容在 `src/index.ts` 中声明：一个空类，它的 `@Component` 装饰器把插件的卡片、Skill、钩子包、MCP Server 和 Workbench 作为贡献投给服务端的 `PluginLibraryModule`。插件包的构建把这份声明写进 `ifaces.json`，服务端读取的就是它，从不运行插件包。内容本身仍是文件，位于声明点名的路径：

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

构建就是插件包的 `build` 脚本 `penguin-kit build --project tsconfig.json --out ifaces.json`：生成器随 `@prismshadow/penguin-core` 发布，插件包把它与 `typescript` 一起列在 `devDependencies` 中，并把 `ifaces.json` 列进 `files`。只携带内容的插件没有代码：类体为空，包既不打包，也没有入口。声明中的每个值都要写成字面量，因为服务端读取这张表时不运行插件包：构建会拒绝常量引用、展开语法和计算出的值。改了声明，就要重新构建。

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
| `defaultInstall` | 设为 `true` 的插件标记为插件库默认推荐：创建对话框里默认勾选，`penguin agent create --default-plugins` 显式选择安装（省略该参数或传入 `--no-default-plugins` 均不装）；已有的 Agent 不变。管理员装进服务端的插件忽略此字段 |
| `composerMode` | 设为 `true` 时，装有该插件的 Agent 在对话输入框的 **+** 菜单里多出一个以卡片标题命名的开关：开着时，用户每发一条消息都会运行钩子包里 `"trigger": "host"` 的 `user_prompt` 命令，其 context 紧随这条消息。没装该钩子包的 Agent 也列出这个开关，置灰并带「安装」。钩子包没有这样的命令时忽略 |
| `quickStart` | 插件页「快速开始」预填进新对话草稿的演示：`{ prompt: "…", promptZh: "…", skills: ["…"], goal: true }`——一条发出后就能看到插件工作的提示词、要预选的本插件 Skill，以及草稿是否以目标模式打开。页面从不代为发送；不填时，快速开始预选第一个 Skill |
| `references` | 原始论文或上游实现的链接，官网的插件页会列出 |

包是什么由它的表决定，而不是看它有哪些目录。`ifaces.json` 贡献了 Skill、钩子包、MCP Server 或 Workbench 的包是插件库插件；只有卡片不算，所以带卡片的 Agent 运行沙箱后端只是[服务端插件](#服务端插件)。有代码入口、表中列出服务端模块的包是服务端插件，同一个包可以兼为两者。

缺失就是缺失。只有没有合法 `name` 或 `version` 的包才会被拒绝；其他字段缺失时只是显示为缺失，类型不对的字段会被丢弃，并在服务端日志中告警。名称不符合 `^[A-Za-z0-9_-]+$` 的 Skill 目录会被略过并告警，因为任何 Agent 都装不了它；Skill 目录中不是文本的文件（如 PNG）既不读取也不安装。插件的 `package.json` 不存放 PenguinHarness 的字段：早先的包带着的 `penguin` 块不会被读取，带着它却没有 `ifaces.json` 的包不进入插件库，服务端日志记一行。请用 `plugin-porting` Skill 重新转换它。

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

### 插件命名与版本

- 插件名就是去掉 scope 的包名，必须匹配 `^[A-Za-z0-9_-]+$`；内置插件的目录名与之相同。
- 围绕他人产品打造的插件带 `use-` 前缀（如 `use-firecrawl`），名称只表明用途，而不冒充产品本身。
- 自进化工具包的名字以 `-rsi-toolkit` 结尾（`default-rsi-toolkit`、`ape-rsi-toolkit`），一看就知道它是什么；算法工具包唯一的 Skill 与插件同名。
- 插件的版本就是它的 npm 版本，即 `package.json` 的 `version`，随产品发布递增。`computer-use` 从插件市场安装、不随产品自带，它有自己的版本：从 0.1.0 起，只在插件本身改动时递增。每次发布把它的包附到 GitHub Release 上，并把同一个文件发布到 npm。
- 日期版本 `YYYY.MM.DD.N`（日期加当天的序号）属于 Agent 可能在本地改动的事物：每个 Skill 的 `SKILL.md` 自带 `version`，钩子包的版本是它的 hooks 贡献的 `version`。改了 Skill 就递增它的 `version`；改了钩子脚本或 hooks 贡献中的命令就递增该贡献的 `version`；只改卡片则两者都不必递增。CI 对每个 PR 校验这两点（`scripts/check-plugin-versions.mjs`）。
- 日期版本先按日期比较，再按序号比较：`2026.08.29.10` 排在 `2026.08.29.9` 之后。已安装副本只要有一个部件的版本比插件库中同名部件旧，就算落后；更新提示与更新按钮按插件计一次。
- 每个插件都是一个独立的 npm 包 `@penguinharness/<name>`，位于仓库的 `plugins/<name>/`。`@prismshadow/penguin-core` 中的加载器从宿主包（服务端、CLI 或桌面应用）的依赖列表读取插件名，并通过 Node 解析各个包；core 本身不依赖任何插件。桌面应用把同样的包声明为依赖，安装器会将它们打包。运行时，插件文件与表就是插件库内容的唯一事实来源，每次调用都直接读取。在仓库的检出中，`pnpm -r build` 构建全部插件的表，`pnpm dev` 会先构建内容插件的表；改了插件的 `src/index.ts`，就要重新构建该插件。

### Skill 文件格式

Skill 的目录名是权威名称，必须匹配 `^[A-Za-z0-9_-]+$`，并覆盖 frontmatter 中的任何 `name`。

插件库中的 `SKILL.md` 有三个 frontmatter 字段，简短描述在插件的卡片上。

| 字段 | 含义 |
| --- | --- |
| `name` | Skill 名称，与目录名一致 |
| `description` | 注入系统提示词的英文单行描述 |
| `version` | 该 Skill 自己的日期版本 `YYYY.MM.DD.N` |

任何 `SKILL.md` 都可以设置 `disable-model-invocation: true`，将该 Skill 排除在自动 `{{SKILL_METADATA}}` 提示词注入之外，同时保留在 Web 输入框与 `[use_skills]` 中的显式选择。

已安装的副本自带描述。加载时，插件库会重新生成每个 Skill 的 frontmatter，加上卡片的 `shortDescription` 与 `shortDescriptionZh`（写作 `short_description` 与 `short_description_zh`），保留 Skill 自己的 `version`，并以 `plugin_version` 写上插件的 npm 版本，然后写入 `agent_state/skills/`，做法与已安装钩子包的 `hooks.json` 由 hooks 贡献生成时一致。更新检查读取安装副本 frontmatter 里的 `version`，Web App 则读取其中的简短描述，并从 `plugin_version` 读出副本装自插件的哪个版本。

解析很宽容：只有第一个 `---` 块里的 `key: value` 标量行才算数。`version` 既不是 `YYYY.MM.DD.N`、也不是旧版安装副本使用的 `YYYY-MM-DD.N` 时，就按空值处理。空版本比任何插件库版本都旧，所以插件库里的副本算作可用的更新。管理员安装的插件中的 Skill 可以完全不带 `version`：它按无版本处理，其已安装副本永远不会被提示更新。

### 钩子包清单

安装后的钩子包就是插件的 `hooks/` 目录，安装为 `agent_state/hooks/<plugin>/`，脚本旁边附带一份生成的 `hooks.json`。清单保存插件的标识字段（`name`；`description`，取自 npm 的 `description`；`description_zh`，取自卡片的 `descriptionZh`）、钩子包自己的 `version`（即插件 hooks 贡献的 `version`）、以 `plugin_version` 记下的插件 npm 版本（仅作展示），以及每个钩子点各自的命令列表：

```json
{
  "name": "goal",
  "description": "Goal mode: …",
  "description_zh": "目标模式：…",
  "version": "2026.09.29.1",
  "plugin_version": "0.3.0",
  "stop": [{ "command": "stop.mjs", "timeout": 60 }],
  "pre_tool_use": [],
  "user_prompt": [{ "command": "start.mjs", "timeout": 60, "trigger": "host" }]
}
```

脚本是只用内置模块的纯 Node 代码，harness 能运行的地方它们就能运行。每个脚本以子进程方式运行：从 stdin 读取 JSON，向 stdout 写回 JSON 应答；[Agent 循环](/agent-loop#stop-hook)描述了这套约定。Agent 的每个顶层 Session 都会在循环的各个钩子点查询已安装的钩子包。**启用钩子**开关保存在 Agent 的 `system_config.yaml` 的 `hooks.enabled` 键里；这个键不存在时，钩子处于开启状态。

`user_prompt` 命令在用户每次提交 Prompt 时运行，除非它带 `"trigger": "host"`。宿主触发的命令只在宿主按包名启动该包自己的流程时，经 `Session.runUserPromptHook` 运行。`goal` 插件的 `start.mjs` 就是这样的命令：用户发起目标时由服务端运行它。参见 [User-prompt hook](/agent-loop#user-prompt-hook) 与[目标模式](/goal-mode)。

钩子包不只来自安装器，因此清单的读取是宽容的：

- 清单没有列出的钩子点没有命令，等同于 `[]`。
- 没有字符串 `command` 的条目、或命令解析到包目录之外的条目会被丢弃。不是正数的 `timeout` 取缺省值，`"prompt"`、`"host"` 之外的 `trigger` 同样取缺省值。
- 不是字符串的展示字段读作空值；无论 `name` 写的是什么，目录名都是包名。
- `hooks.json` 缺失或不是 JSON 对象的目录不算钩子包。

> [!NOTE]
> 清单的 `version` 若是早于 `2026.09.29.1` 的插件版本，说明它写于 `user_prompt` 命令在每条 Prompt 上运行之前，因此其中没有写 `trigger` 的 `user_prompt` 命令一律按 `"host"` 读取。这样，在那之前安装的 `goal` 包不会在每条消息上都启动一次目标；[更新插件](#更新已安装的插件)即可替换它。手工修改这样的包时，给每条 `user_prompt` 命令写上明确的 `trigger`；要让这些命令在每条 Prompt 上运行，则提高 `version`。这一读法保留到 0.3.0。

### 渐进加载

Skill 分两步加载：先加载索引，正文按需读取。

- 系统提示词里的 `{{SKILLS}}` 占位符展开为**技能提示词**，其中的 `{{SKILL_METADATA}}` 占位符列出每个允许模型自动调用的已发现 Skill（项目、SDK 显式指定的用户目录与已安装 Skill，排除 `disable-model-invocation: true`），外部 Skill 会在括号内附带绝对 `SKILL.md` 路径。**启用技能**关闭、或模板中没有 `{{SKILLS}}` 占位符时，什么都不注入。
- 提示词要求模型先完整读取对应的 `SKILL.md`，再遵循 Skill；外部 Skill 直接按其绝对路径读取，不复制到 `agent_state/skills/`。这里没有专门的 Skill 工具：读正文就是一次 `read_file` 或 shell 调用；参见[工具与审批](/tools)。
- 在对话中选中 Skill 后，消息会以 `[use_skills]` 块开头，列出这些 Skill 的名称。所选 Skill 中包含 `agent_state/skills/` 之外的外部 Skill 或 `disable-model-invocation: true` Skill 时，Harness 会追加解析说明，给出每个所选 Skill 的精确绝对 `SKILL.md` 路径，并提示模型以该路径为基准解析相对资源。显示旧 Trace 时，仍然识别早期的 `<use_skills>` 写法。

### 安装与存储

已安装的 Skill 存放在 `agent_state/skills/<name>/` 下，钩子包存放在 `agent_state/hooks/<name>/` 下。发现的项目 Skill 与 SDK 用户目录 Skill 保留在原目录，从不复制到 `agent_state/skills/`。文件就是唯一事实来源：每次读取都直接访问磁盘，没有缓存。

- 安装 Skill 时，会写入可安装版的 `SKILL.md`（含重新生成的 frontmatter）、插件的 `icon.svg`，以及 Skill 目录里的其他文件，子目录结构保持不变。自己编写或导入的 Skill 可以自带 `icon.svg`，这时复制的是 Skill 自带的图标。
- 安装钩子包时，会写入 `hooks.json`、插件的 `icon.svg`，以及插件 `hooks/` 目录下的所有文件。
- 每次安装都会整体替换目录，所以重新安装会清掉新版本不再包含的文件。已安装的副本就是靠重新安装来更新的。
- 卸载会删除整个 `skills/<name>/` 或 `hooks/<name>/` 目录。
- 插件的 MCP Server 是配置条目，不是目录：安装时追加到 Agent 的 `system_config.yaml` 中 `tools.mcpServers` 的末尾，文件中的注释保持不变；每个条目带 `plugin: <插件名>`，`${PLUGIN_ROOT}` 已替换。重新安装先删除带这个插件名的全部条目，因此新版本不再携带的 Server 也随之移除；卸载则删除这些条目。存在不属于这个插件的同名条目时，整次安装在写入任何内容之前就被拒绝。这些 Server 从 Agent 的下一个模型上下文起连接。还原 Agent 的默认配置时，它们随 `tools` 一起被覆盖；**安装到 Agent** 可以把它们装回来。
- 插件的每个 Skill、钩子包和每个 MCP Server 都在某个 Agent 上时，插件才算装在这个 Agent 上。还在等待 Vault 键或登录的 Server 不影响这一点。
- 运行中的 Session 沿用当前模型上下文开启时读到的钩子包；下一个上下文（压缩之后或恢复时）会重新读取。经 Web App 或 API 安装、导入或卸载钩子包，或者**启用钩子**开关变动之后，服务端会在 Agent 缓存的运行时下次空闲时重建它们，因此已经打开的对话从下一轮起生效。
- 除 Web App 外，插件也可以通过 SDK 安装。

## Workbench 插件

插件以一个 `PluginLibraryModule.workbenches` 条目 `{ name: "<id>", path: "workbenches/<id>" }` 声明工作台，并在 Skill 之外把应用的 `package.json`、`index.ts` 和界面源文件放在该目录中。应用自己的 `package.json` 是工作台的清单，不是插件的清单：它声明 `penguin.modules` 和日期版本 `penguin.version`（`YYYY.MM.DD.N`）。npm 包的 `files` 列表需包含 `workbenches`。不要携带 `state.json`、点文件或 `node_modules`。

安装插件时，工作台复制到 Agent State 中的 `agent_state/workbenches/<id>/`，Agent 自己编写的工作台也位于这里。更新替换插件携带的源文件，保留记录状态与历史版本；如果名称已被其他插件或手工创建的工作台使用，则拒绝安装。卸载会删除工作台及其历史版本，此前的版本不再列出；数据文件夹默认保留，重新安装该插件即可找回。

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

工作台页面可以把自己的位置记在地址里，刷新、链接与前进后退都回到原处：窗口以 `at` 记下位置（`/apps?app=<agentId>/<workbenchId>&at=…`），整页同样带它（`/app/<projectId>/<agentId>/<workbenchId>[/<标签键>]?at=…`）。页面与宿主用与[系统应用的页面](/plugins#应用窗口中的页面)相同的 `penguin:location` 与 `penguin:navigate` 消息交换位置，页面的根元素同样带 `lang` 与 `data-project-id`。两种消息都不发的页面不受影响。

内置 `penguin-support` 插件为默认 Project 的客服 Agent 安装 `penguin-support` Skill 和客服工作台：居中的问题列表、新建问题弹窗，以及支持追问的对话详情。问题运行时，对话框里会随生成显示回答和 Agent 正在做的事，并提供**停止**按钮。新版本以插件更新的形式提供，已安装的副本只在你更新时才被替换。也可以把该插件安装到其他 Agent。

内置 `rsi-workbench` 插件为新 Project 的 `default_agent` 安装 `benchmark-design` 与 `agent-evaluation` 两个 Skill 和自进化工作台，即管理 Benchmark 的应用：创建、导入和导出 Benchmark，用它评估 Agent，再根据分数优化 Agent，每个任务都作为你自己的对话立即发起。它的 Benchmark 是工作台数据，位于 Agent 目录下的 `app/data/benchmark/`，所以装了它的每个 Agent 各有一套。见[自进化工作台](/self-evolution-workbench)。

内置的 `use-bento-slides` 插件提供对话旁的**幻灯片**标签页和应用中心的 **AI PPT**。在首页打开或重命名已有文稿。你与 Agent 可同时修改工作台数据目录（Agent 目录下的 `app/data/slides/`）中的同一份 JSON 文稿，编辑器在接收 Agent 的修改时保留你的待保存内容。可从**历史版本**恢复文稿、导出可编辑的 PowerPoint 文件，或下载能重新导入的独立 Bento HTML 文件。

---
title: 技能与钩子
description: 在对话中使用 Skill，管理与导入 Agent 的 Skill 和钩子包，编写并持续改进自己的 Skill，以及了解它们的文件格式与加载机制。
---

**Skill** 是一组可复用的指令，Agent 在任务用得上时才去读取。**钩子包**是一组脚本，由 harness 在 Agent 循环的固定节点运行。两者都存放在 Agent 的 Agent State 中（`agent_state/skills/` 与 `agent_state/hooks/`），通常通过[插件](/plugins)打包安装——要浏览、安装、更新、导入、导出或编写插件（包括 MCP Server、Workbench 和服务端插件），见[插件](/plugins)。

- **想让 Agent 用上指定的 Skill？** 见[在对话中使用 Skill](#在对话中使用-skill)。
- **要管理或导入某个 Agent 的 Skill？** 见[管理 Agent 的 Skill](#管理-agent-的-skill) 和[导入 Skill](#导入-skill)。
- **要管理或导入钩子包？** 见[钩子包](#钩子包)和[导入钩子包](#导入钩子包)。
- **想自己编写或改进 Skill？** 见[编写 Skill](#编写-skill) 和[持续改进 Skill](#持续改进-skill)。
- **想了解文件格式与加载机制？** 见[工作原理](#工作原理)。
- **想了解插件、内置插件库、Workbench 或服务端插件？** 见[插件](/plugins)。

## 在对话中使用 Skill

Agent 能看到每个已安装 Skill 的名称和描述，任务需要时才读取 Skill 的完整指令。要确保 Agent 使用某个指定 Skill：

1. 在消息输入框点击**技能**，然后选择一个或多个 Skill。也可以输入 `/` 加 Skill 名称来选择。
2. 输入任务内容，发送消息。

选中的 Skill 以标签形式显示在文本上方，发出的消息会显示「使用技能：*name*」。如果只发送 Skill 不带任何文字，消息会变成「使用 *name* 技能」。消息提到某个 Skill 却没有给出任务时，Agent 会先询问你需要什么，再开始执行。

**技能**菜单只列出当前 Agent 上已安装的 Skill，Task 运行期间不可用。

**插件市场**页面中插件卡片上的**快捷调用**一步就能做到同样的事：打开一个新对话草稿，选好 Skill 并填入「使用 *name* 技能」，但不会发送。见[浏览插件](/plugins#浏览插件)。

## 管理 Agent 的 Skill

要查看某个 Agent 上安装的 Skill，打开**智能体**，选中这个 Agent，然后打开**插件**标签页的**技能**子页面。全部 Skill 都列在那里，点击一行即可只读查看它的文件。来自插件的 Skill 在名称后带拼图图标，指向它可以看到是哪个插件，点击在**插件**子页面中高亮该插件所在的行。

- 每行显示一个 Skill 的名称、简短描述和版本，附两个操作：**打包导出**把 Skill 下载为 zip 文件，**卸载**删除 Skill 目录。
- **启用技能**控制系统提示词中是否列出已安装的 Skill。关闭后，Agent 不知道存在哪些 Skill，但你在对话中选中的 Skill 仍然生效。这个开关和**技能提示词**只有 Project owner 能改。
- **技能提示词**是系统提示词里介绍 Skill 列表的一段文字。其中的 `{{SKILL_METADATA}}` 占位符会展开为每个已安装 Skill 一行。

要更新插件带来的 Skill，在**插件**子页面上该插件的那一行点击**更新**，或者到**插件市场**页面更新（见[更新已安装的插件](/plugins#更新已安装的插件)）。两处都能从插件库安装插件。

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

## 编写 Skill

一个 Skill 就是一个目录，位于 Agent 的 `agent_state/skills/` 下，里面有 `SKILL.md` 文件，以及 `SKILL.md` 引用的其他文件。

1. 创建目录 `agent_state/skills/<name>/`。目录名就是 Skill 名称，必须匹配 `^[A-Za-z0-9_-]+$`。
2. 在目录里创建 `SKILL.md`：先写一个包含 `name` 和 `description` 的 frontmatter 块，后面写正文指令。示例如下。
3. 添加 `SKILL.md` 引用的其他文件，比如它链接到的 `reference/` 目录。

```md
---
name: my-skill
description: One-line English description injected into the system prompt.
---

# My Skill

Concrete steps, boundaries and acceptance criteria...
```

下次组装系统提示词时，Agent 就会加载这个 Skill。没有 `SKILL.md` 的目录不算 Skill。由于每次读取都直接访问文件，你也可以就地修改已安装的 Skill。

Skill 自身没有图标。已安装的 Skill 或钩子包显示来源插件的图标。没有插件图标时（比如你自己写的 Skill），Skill 显示书本图标，钩子包显示钩子图标。

### 持续改进 Skill

Agent 可以在 Task 中重写自己的 `SKILL.md`。结合 Benchmark 评估和优化，这就形成了完整的改进闭环；参见[自我进化](/self-improvement)。修改 Skill 时，把 `version` 设为当天的日期加下一个序号。

长 Task 也能把经验沉淀回来。装上 `continual-learning` 插件后，一个 Task 运行超过 30 轮才结束时，插件的 stop 钩子会把这个 Task 的精简摘录交给一个后台子 Agent，由它把有长期价值的发现写进相关的 `SKILL.md` 文件，见 [Agent 循环](/agent-loop#stop-hook)。

## 工作原理

本节介绍 Skill 与钩子包背后的文件格式、渐进加载与存储机制。插件包格式、MCP Server、Workbench 与服务端模块见[插件](/plugins#插件文件格式)。

### Skill 文件格式

Skill 的目录名是权威名称，必须匹配 `^[A-Za-z0-9_-]+$`，并覆盖 frontmatter 中的任何 `name`。

插件库中的 `SKILL.md` 有三个 frontmatter 字段，简短描述在插件的卡片上。

| 字段 | 含义 |
| --- | --- |
| `name` | Skill 名称，与目录名一致 |
| `description` | 注入系统提示词的英文单行描述 |
| `version` | 该 Skill 自己的日期版本 `YYYY.MM.DD.N` |

已安装的副本自带描述。加载时，插件库会重新生成每个 Skill 的 frontmatter，加上卡片的 `shortDescription` 与 `shortDescriptionZh`（写作 `short_description` 与 `short_description_zh`），保留 Skill 自己的 `version`，然后写入 `agent_state/skills/`，做法与已安装钩子包的 `hooks.json` 由 hooks 贡献生成时一致。更新检查读取安装副本 frontmatter 里的 `version`，Web App 则读取其中的简短描述。

解析很宽容：只有第一个 `---` 块里的 `key: value` 标量行才算数。`version` 既不是 `YYYY.MM.DD.N`、也不是旧版安装副本使用的 `YYYY-MM-DD.N` 时，就按空值处理。空版本比任何插件库版本都旧，所以插件库里的副本算作可用的更新。管理员安装的插件中的 Skill 可以完全不带 `version`：它按无版本处理，其已安装副本永远不会被提示更新。

### 钩子包清单

安装后的钩子包就是插件的 `hooks/` 目录，安装为 `agent_state/hooks/<plugin>/`，脚本旁边附带一份生成的 `hooks.json`。清单保存插件的标识字段（`name`；`description`，取自 npm 的 `description`；`description_zh`，取自卡片的 `descriptionZh`）、钩子包自己的 `version`（即插件 hooks 贡献的 `version`），以及每个钩子点各自的命令列表：

```json
{
  "name": "goal",
  "description": "Goal mode: …",
  "description_zh": "目标模式：…",
  "version": "2026.09.29.1",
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
> 清单的 `version` 若是早于 `2026.09.29.1` 的插件版本，说明它写于 `user_prompt` 命令在每条 Prompt 上运行之前，因此其中没有写 `trigger` 的 `user_prompt` 命令一律按 `"host"` 读取。这样，在那之前安装的 `goal` 包不会在每条消息上都启动一次目标；[更新插件](/plugins#更新已安装的插件)即可替换它。手工修改这样的包时，给每条 `user_prompt` 命令写上明确的 `trigger`；要让这些命令在每条 Prompt 上运行，则提高 `version`。这一读法保留到 0.3.0。

### 渐进加载

Skill 分两步加载：先加载索引，正文按需读取。

- 系统提示词里的 `{{SKILLS}}` 占位符展开为**技能提示词**，其中的 `{{SKILL_METADATA}}` 占位符列出每个已安装 Skill 的名称和描述。**启用技能**关闭、或模板中没有 `{{SKILLS}}` 占位符时，什么都不注入。
- 提示词要求模型先完整读取对应的 `SKILL.md`，再遵循 Skill。这里没有专门的 Skill 工具：读正文就是一次 `read_file` 或 shell 调用；参见[工具与审批](/tools)。
- 在对话中选中 Skill 后，消息会以 `[use_skills]` 块开头，列出这些 Skill 的名称。显示旧 Trace 时，仍然识别早期的 `<use_skills>` 写法。

### 安装与存储

已安装的 Skill 存放在 `agent_state/skills/<name>/` 下，钩子包存放在 `agent_state/hooks/<name>/` 下。文件就是唯一事实来源：每次读取都直接访问磁盘，没有缓存。

- 安装 Skill 时，会写入可安装版的 `SKILL.md`（含重新生成的 frontmatter）、插件的 `icon.svg`，以及 Skill 目录里的其他文件，子目录结构保持不变。自己编写或导入的 Skill 可以自带 `icon.svg`，这时复制的是 Skill 自带的图标。
- 安装钩子包时，会写入 `hooks.json`、插件的 `icon.svg`，以及插件 `hooks/` 目录下的所有文件。
- 每次安装都会整体替换目录，所以重新安装会清掉新版本不再包含的文件。已安装的副本就是靠重新安装来更新的。
- 卸载会删除整个 `skills/<name>/` 或 `hooks/<name>/` 目录。
- 运行中的 Session 沿用当前模型上下文开启时读到的钩子包；下一个上下文（压缩之后或恢复时）会重新读取。经 Web App 或 API 安装、导入或卸载钩子包，或者**启用钩子**开关变动之后，服务端会在 Agent 缓存的运行时下次空闲时重建它们，因此已经打开的对话从下一轮起生效。
- 插件如何把 MCP Server 写入 `system_config.yaml` 以及把 Workbench 安装到 `agent_state/workbenches/`，见[插件中的 MCP Server](/plugins#插件中的-mcp-server) 与 [Workbench 插件](/plugins#workbench-插件)。

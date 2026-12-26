# 向后兼容

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `core`, `server`, `library/project`
- **PR:** [#2207](https://github.com/Prism-Shadow/penguin-harness/pull/2207), [#2202](https://github.com/Prism-Shadow/penguin-harness/pull/2202), [#2205](https://github.com/Prism-Shadow/penguin-harness/pull/2205), [#2187](https://github.com/Prism-Shadow/penguin-harness/pull/2187)
- **Issue:** [#2199](https://github.com/Prism-Shadow/penguin-harness/issues/2199), [#2192](https://github.com/Prism-Shadow/penguin-harness/issues/2192), [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[English](2026-12-14-backward-compatibility.md)

## 不支持逐 Session 用量读取的机器

对话头部的成本改从 `usage/sessions/:sessionId` 读取（见[打开对话](2026-12-14-conversation-open-usage.zh.md)），请求发往运行该 Session 的服务端。已连接的机器若运行的是早于该路由的服务端，会返回 404；此时 Web App 照旧从该 Agent 的逐 Session 用量表中取出这一行，头部仍显示该机器计算的成本。本服务端自己返回的 404 不走这条退路。

无需操作。机器的服务端更新后，这次额外请求随之消失。

#### 保留期限

保留到 1.0。准备 1.0 的人删除 `library/session/src/web/chat/session/session-usage-read.ts` 中的 404 分支及其后的 `getUsage` 调用，以及 `library/session/src/web/test/session-usage-read.test.ts` 中「predates the Session's own read」一例。

接下来两节均由产品负责人于 2026-12-14 选定（[#2192](https://github.com/Prism-Shadow/penguin-harness/issues/2192)）。

## 旧版本打开新版本建出的 Project

[Project 在原位置留链接](2026-12-14-fix-layout-conflict-default-project.zh.md)。仍支持的旧形态是 0.2.18 及更早的版本，它在 `<root>/<id>` 打开 Project。现在它经链接到达该 Project 在 `projects/` 下的目录，与它打开 [2026-11-20 迁移](../0.2.19/2026-11-20-backward-compatibility.zh.md)移入的 Project 时相同。

### 生效范围

- 本版本起新建的 Project，以及全新数据根上供给的 `default_project`。
- 每次启动时，`projects/` 下所有还没有链接的 Project，包括 0.2.19 至 0.2.22 新建的。
- 只在该名字下没有任何条目、且 id 含下划线时创建链接。其余 Project 由下一节处理。

### 用户需要做什么

不需要。

### 何时移除

保留到 1.0，由 core 的 `state/layout-migration/` 所有者随布局迁移一并删除。迁移的清理步骤会连同它自己留下的链接一起删除这些链接。

## 已为同一 Project 存有两个目录的数据根

仍支持的旧形态是同时有 `<root>/<id>` 与 `<root>/projects/<id>` 的数据根，此前服务端会因此拒绝启动。现在每次启动在移动任何东西之前先检查：

- 顶层目录未被使用时，把它移到 `<root>/.layout-conflicts/<id>-<UTC 时间>/`。两个都未被使用时同样如此。
- 否则，若 `projects/` 下的目录未被使用，就移走它，顶层目录则像迁移移入任何旧 Project 那样移入 `projects/`。
- 两个都有内容时停止启动，不移动任何东西。

未被使用指只有内置 Agent，没有对话、Workspace、草稿、非空的记忆文件或组织。不比较 `.project_config.toml`：改过的名称或保存的密钥留在被移走的那个目录里。

### 生效范围

本版本服务端启动的每个数据根。不删除任何内容。

### 用户需要做什么

通常不需要；两个都有内容时才需要。此时启动提示会写明各目录有什么。退出 PenguinHarness，把不保留的那个目录移入 `<root>/.layout-conflicts/`，再启动。如需取回被移走目录里的内容，手动复制回去。

### 何时移除

保留到 1.0，由 core 的 `state/layout-migration/` 所有者随布局迁移一并删除。`.layout-conflicts/` 下的目录是用户数据，任何版本都不会删除它们。

下面一节由产品负责人于 2026-12-14 选定（[#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)）。

## 未存分时段规则的 Penguin Go 连接

连接 Penguin Go 与「同步模型」现在会存下平台随 DeepSeek 模型下发的分时段规则（见 [Penguin Go 分时段计价](2026-12-14-penguin-go-off-peak-sync.zh.md)）。此前连接的 Project 只存了平台的牌价、没有规则，空闲时段的 DeepSeek 用量会一直按高峰价计价，直到下一次同步。App 启动时，对每个 Project 执行一次：Penguin Go 分组存有 key 的 Project，其 `penguin-go` 条目中内置条目声明了分时段规则、且尚未存规则的，写入内置的 DeepSeek 规则，即平台下发的那一条。已存的规则与其他条目保持不变。服务端的 `project_data_migrations` 记录该 Project 已完成（`2026-12-14-penguin-go-off-peak`），此后被清除的规则（例如经「恢复默认」）在下一次同步前保持清除。本版本新建的 Project 在创建时即记为已完成。已记录的用量在读取时计价，因此这些条目过去的空闲时段用量现在显示为半价，与 Penguin Go 实际扣费一致。

无需操作。

#### 保留期限

保留到 1.0。准备 1.0 的人（可观测性与模型计价负责人）删除 `library/project/src/penguin-go-off-peak-migration.ts` 及其子路径导出、`ProjectConfigService.migrateStoredConfigs` 中对它的调用、服务端 `ProjectServiceProvider` 中 `PENGUIN_GO_OFF_PEAK_MIGRATION` 一行，以及 `library/project/test/penguin-go-off-peak-migration.test.ts`。

## 未设置的思考等级

现在每一处保存的思考设置都是一个明确的等级（见[逐模型思考等级](2026-12-13-per-model-thinking-levels.zh.md)）。此版本之前，思考设置可以不设，请求随后落到内置的 `medium`。App 启动时，每个 Project 执行一次，把每处未设置的等级写成它此前实际运行的等级：

- 没有 `model.thinking_level` 的 Agent（包括员工）：写入 Project 已保存的新对话等级，没有则写 `medium`。
- 没有等级的对话，以及 Agent 的 API 设置：写入其 Agent 的等级在所用模型上实际生效的那一档。
- 没有新对话思考等级的 Project：写入 `medium`。

模型不列出该等级时，写入它在该模型上实际生效的那一档，例如 DeepSeek V4 Pro 上的 `high`。无法确定模型时，按原等级写入。已保存的等级一律不变。服务端的 `project_data_migrations` 记录表会把该 Project 记为已完成（`2026-12-14-thinking-levels`），此后不再对它执行，你之后改动的等级也保持你的设置。写入失败时，下次启动会重试。此版本创建的 Project 在创建时即记为已完成。

界面显示与实际发送的内容都与之前相同，选择器现在显示的就是一直在生效的等级。

无需操作。

#### 保留期限

保留到 1.0。准备 1.0 的人负责删除 `packages/server/src/services/thinking-level-migration.ts`、它在服务端 `Startup`（`platform.ts`）中的调用、`ProjectServiceProvider` 中 `THINKING_LEVEL_MIGRATION` 那一行，以及 `packages/server/test/thinking-level-migration.test.ts`。

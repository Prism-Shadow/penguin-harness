# 向后兼容

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `library/project`, `server`
- **PR:** [#2207](https://github.com/Prism-Shadow/penguin-harness/pull/2207), [#2205](https://github.com/Prism-Shadow/penguin-harness/pull/2205)
- **Issue:** [#2199](https://github.com/Prism-Shadow/penguin-harness/issues/2199), [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[English](2026-12-14-backward-compatibility.md)

## 不支持逐 Session 用量读取的机器

对话头部的成本改从 `usage/sessions/:sessionId` 读取（见[打开对话](2026-12-14-conversation-open-usage.zh.md)），请求发往运行该 Session 的服务端。已连接的机器若运行的是早于该路由的服务端，会返回 404；此时 Web App 照旧从该 Agent 的逐 Session 用量表中取出这一行，头部仍显示该机器计算的成本。本服务端自己返回的 404 不走这条退路。

无需操作。机器的服务端更新后，这次额外请求随之消失。

#### 保留期限

保留到 1.0。准备 1.0 的人删除 `library/session/src/web/chat/session/session-usage-read.ts` 中的 404 分支及其后的 `getUsage` 调用，以及 `library/session/src/web/test/session-usage-read.test.ts` 中「predates the Session's own read」一例。

## 未存分时段规则的 Penguin Go 连接

连接 Penguin Go 与「同步模型」现在会存下平台随 DeepSeek 模型下发的分时段规则（见 [Penguin Go 分时段计价](2026-12-14-penguin-go-off-peak-sync.zh.md)）。此前连接的 Project 只存了平台的牌价、没有规则，空闲时段的 DeepSeek 用量会一直按高峰价计价，直到下一次同步。App 启动时，对每个 Project 执行一次：Penguin Go 分组存有 key 的 Project，其 `penguin-go` 条目中内置条目声明了分时段规则、且尚未存规则的，写入内置的 DeepSeek 规则，即平台下发的那一条。已存的规则与其他条目保持不变。服务端的 `project_data_migrations` 记录该 Project 已完成（`2026-12-14-penguin-go-off-peak`），此后被清除的规则（例如经「恢复默认」）在下一次同步前保持清除。本版本新建的 Project 在创建时即记为已完成。已记录的用量在读取时计价，因此这些条目过去的空闲时段用量现在显示为半价，与 Penguin Go 实际扣费一致。

无需操作。

#### 保留期限

保留到 1.0。准备 1.0 的人（可观测性与模型计价负责人）删除 `library/project/src/penguin-go-off-peak-migration.ts` 及其子路径导出、`ProjectConfigService.migrateStoredConfigs` 中对它的调用、服务端 `ProjectServiceProvider` 中 `PENGUIN_GO_OFF_PEAK_MIGRATION` 一行，以及 `library/project/test/penguin-go-off-peak-migration.test.ts`。

# 向后兼容

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `server`, `library/project`
- **PR:** [#2413](https://github.com/Prism-Shadow/penguin-harness/pull/2413)

[English](2026-12-22-backward-compatibility.md)

## 存在单个模型上的 API key

早期版本把在某个模型上填写的 key 只存在该模型上。[新填写的 key 存在分组上](2026-12-22-provider-api-keys.zh.md)，已有的 key 一次性移过去。产品负责人于 2026-12-23 决定。

### 范围

- 每个由早期版本写入 `.project_config.toml` 的 Project，在服务器首次以本版本启动时执行一次，由 `web.db` 的 `project_data_migrations` 记为 `2026-12-23-provider-keys`。新建的 Project 创建时即记为完成。
- 组内带 key 的模型都用同一把 key，且分组没有 key 时，key 移到 `[providers.<id>]`，并从这些模型上删除。组内没有 key 的模型此后可以使用它。
- 组内各模型的 key 不相同时，什么都不移动，各自保留自己的 key。
- 已有 key 的分组、base URL 指向其他主机的模型，以及 **Custom** 的所有模型保持原样。
- 组内没有 key 的模型正在使用服务器环境变量里的另一把 key、不带 key 也能调用（如未设 key 的 vLLM 服务器），或其请求发往与带 key 模型不同的主机时，该分组同样保持原样。
- 0.2.15 之前的文件没有 `[providers]` 表，遵循同样的规则。加载这样的文件时，仍会移动组内模型共用的 base URL 与协议，但不再移动 key：key 等到服务器启动时再处理。
- 文件里的注释、未知字段和顺序不变。写入是原子的；中断的启动会在下次完成移动，重复执行不再改变任何内容。服务器启动期间保存的改动会保留。无法这样编辑的文件保持原样。

### 你需要做什么

无需任何操作。要让某个模型重新使用自己的 key，在模型配置里填写它并选择**仅此模型**。

服务器首次以本版本启动之前，用 `penguin config model add --api-key-scope model` 存下的 key，若符合上述规则，会在那次启动时移到分组。之后再存一次即可留在该模型上。

### 退回早期版本

0.2.15 及以后的版本会读取分组的 key，每个模型照旧运行。早于 0.2.15 的版本不认识 `[providers]`：模型显示没有 key，需要重新填写。

### 保留期限

保留到 1.0。准备 1.0 的人删除 `library/project/src/provider-key-migration.ts` 及其子路径导出与测试、`ProjectConfigService.migrateStoredConfigs` 中的对应一项，以及 server `services/project-service.ts` 中的 `PROVIDER_KEYS_MIGRATION` 一行。`library/project/src/provider-keys.ts` 保留：**恢复默认**使用它。

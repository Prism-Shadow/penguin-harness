# 为一个模型填写的 API key 供整个供应商使用

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `web`, `cli`, `core`, `server`, `library/project`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-22-provider-api-keys.md)

新填写的 API key 只存一次，存在模型所在的分组上（`.project_config.toml` 的 `[providers.<id>]`），切换到同一供应商的其他模型时不必再填。

## 模型库页面

- 模型配置的 API key 输入框下方，**用于**写明填写的 key 存到哪里：**{分组} 的所有模型**（缺省）或**仅此模型**。已有自己 key 的模型缺省为**仅此模型**。
- 分组已有 key 时，这一行写明新 key 将替换哪一把，以及有几个其他模型保留自己的 key。
- base URL 与分组不在同一主机的模型，以及自带端点的 **Custom** 模型没有选择：key **仅用于此模型**。

## CLI

- `penguin config model add --model-id <id> --api-key <key>` 把 key 存在分组上，并打印存到了哪里。模型已有自己的 key、分组已有另一把 key，或分组密钥借不到该模型时，key 存在该模型上。
- `--api-key-scope provider|model` 指定存放位置。

## 已有的 key

- 单个模型上的 key 全部相同时，一次性移到分组。见[向后兼容](2026-12-22-backward-compatibility.zh.md)。
- **恢复默认**遵循同一规则：指向其他主机的模型保留自己的 key，不再妨碍其他模型的 key 移到分组。
- 向机器复制模型时，会清除旧版本留在机器模型上的那份分组密钥副本。
- 用备份替换 Project 时，本机填写的分组密钥会保留，备份里没有该分组的连接信息时也一样。

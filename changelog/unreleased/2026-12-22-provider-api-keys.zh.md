# 为一个模型填写的 API key 供整个供应商使用

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `web`, `cli`, `core`, `server`, `library/project`, `library/machine`
- **PR:** [#2413](https://github.com/Prism-Shadow/penguin-harness/pull/2413)

[English](2026-12-22-provider-api-keys.md)

新填写的 API key 只存一次，存在模型所在的分组上（`.project_config.toml` 的 `[providers.<id>]`），切换到同一供应商的其他模型时不必再填。

## 模型库页面

- 模型配置的 API key 输入框下方，**用于**写明填写的 key 存到哪里：**{分组} 的所有模型**（缺省）或**仅此模型**。已有自己 key 的模型缺省为**仅此模型**。
- 分组已有 key 时，这一行写明新 key 将替换哪一把，以及有几个其他模型保留自己的 key。
- 组内其他模型现在使用服务器环境变量里的 key，或不带 key 也能调用时，这一行还写明有几个模型会改用新 key。
- base URL 与分组不在同一主机的模型，以及自带端点的 **Custom** 模型没有选择：key **仅用于此模型**。

## CLI

- `penguin config model add --model-id <id> --api-key <key>` 把 key 存在分组上，并打印存到了哪里。模型已有自己的 key、分组已有另一把 key，或分组密钥借不到该模型时，key 存在该模型上。
- `--api-key-scope provider|model` 指定存放位置。
- 分组新增 key 时，命令打印有几个模型此前使用环境变量或不带 key。不带 `--model-id` 时同样打印。

## 机器

- 在这里为整个分组替换 key 时，此前由配置同步写到机器模型上的那份副本也随之替换。分组当前这把 key 的副本同样清除。
- 模型在机器上自己的其他 key 都保留。机器详情会列出这些模型，同步日志也会写明：它们继续使用那把 key，而不是这里设置的。
- 同步按 key 的前四位和后四位比较，机器也只报告这些字符。在机器上录入的 key 若这两处都与分组的相同，也会被清除且不会列出；在同步正要替换旧副本的瞬间录入的 key 同样如此。
- 本服务器重启后，不再知道哪些副本是自己写的。在下一次同步之前替换的 key 会留在机器上，并列出对应的模型。

## 已有的 key

- 单个模型上的 key 全部相同时，一次性移到分组。见[向后兼容](2026-12-22-backward-compatibility.zh.md)。
- **恢复默认**遵循同一规则：指向其他主机的模型保留自己的 key，不再妨碍其他模型的 key 移到分组；使用环境变量里的 key 或不带 key 的模型不会被换成另一把。被删除模型的 key 也一样：只在符合这条规则时移到分组，否则随模型一起删除，确认弹窗会写明。
- 用备份替换 Project 时，本机填写的分组密钥会保留，备份里没有该分组的连接信息时也一样。

## SDK

- 模型的 key 存在分组上时，`createSession({ baseUrl })` 传入其他主机的 base URL 将不发送 API key，因为分组的 key 不会发往其他主机。请同时传入 `apiKey`，或把 key 存在该模型上。

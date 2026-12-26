# 向后兼容

- **Date:** 2026-12-16
- **Type:** process
- **Scope:** `library/model`
- **PR:** [#2271](https://github.com/Prism-Shadow/penguin-harness/pull/2271)

[English](2026-12-16-backward-compatibility.md)

[OpenRouter 目录更新](2026-12-16-openrouter-retire-context.zh.md)停止提供五个已有 Project 可能仍在使用的条目：OpenRouter 分组的 `qwen/qwen3.8-max`、`stepfun/step-5-preview`、`tencent/hy4-preview`、`tencent/hy3` 与 `xiaomi/mimo-v2.5`。OpenRouter 的 models API 已不再列出它们。

## 直接删除会破坏什么

预置条目的展示名不写入 Project 文件，而是从目录读取。直接删除这五个条目，Project 中原本显示名称的地方会改为显示原始 model id，例如 `qwen/qwen3.8-max`。此外没有依赖：它们的价格、上下文窗口与客户端都保存在 Project 文件里，且都没有空闲时段折扣。

## 做了什么

五个条目留在目录中并标为 `retired`。停用的条目不是预置：新 Project 不会带上它，**同步新增模型**不会添加它，**恢复默认**会删除它。查找仍能找到它，因此已有该条目的 Project 保留其名称与视觉标记。磁盘上的内容没有变化。

## 用户需要做什么

无需操作。只要 OpenRouter 仍接受这些 id，Project 可以继续使用这些条目；也可以删除它们，改用当前模型。`stepfun/step-5` 是 `stepfun/step-5-preview` 的后继。

## 何时可以移除

按 `ModelCatalogEntry.retired` 的约定，哪次目录刷新发现 OpenRouter 拒绝某个 id，就在那次刷新中移除对应条目，并由那次刷新决定；其发布说明需写明仍保留该条目的 Project 将显示 id 而非名称。

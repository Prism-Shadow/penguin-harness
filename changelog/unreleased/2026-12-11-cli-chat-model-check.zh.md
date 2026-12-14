# `penguin chat` 一打开就说明模型为什么用不了，并给出修复命令

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `cli`
- **PR:** [#2164](https://github.com/Prism-Shadow/penguin-harness/pull/2164)

[English](2026-12-11-cli-chat-model-check.md)

- 新对话打开时读取 Project 的模型表，检查 Session 将使用的模型：`--model-id` 指定的模型，否则为 Project 的默认模型。Project 没有默认模型、模型不在 Project 的模型里，或者没有任何 API key 能用于这个模型时，在输入任何消息之前，横幅下就有一行说明，并给出修复它的 `penguin config model` 命令。没有 key 时，命令设置分组的 key（`penguin config model add --provider <分组> --api-key <key>`）；模型自己存有 base URL 时改为设置这个模型自己的 key；服务器可以从环境变量读取 key 时，这行说明会一并写出变量名。端点免 key 调用的模型（例如开放的 vLLM 或 MMSP 服务器）不需要 key。非默认 Project 的命令带 `--project-id`；连接远端 `--server` 时，说明会提示到那台机器上执行。
- 第一条消息之前用 `/switch-model` 选的模型也会同样检查。
- `run`、`chat` 等命令遇到服务端的 `model_credential_missing` 拒绝时，改为给出 `penguin config model add … --api-key` 命令（与已有的 `no_default_model` 处理一致），不再显示「Configure it on the Models page first」。Web App 的文案不变。
- 没有默认模型时，横幅里的模型显示为「未设置（Project 没有默认模型）」，修复命令见下一行说明。

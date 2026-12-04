# RSI 实验工作台

[English](README.md)

可选的 App Center 工作台插件（`@penguinharness/rsi-experiment-workbench`，工作台 ID `rsi-experiment`），基于 [penguin-harness-apps#48](https://github.com/Prism-Shadow/penguin-harness-apps/pull/48) 融入并适配到 L3 `@prismshadow/rsi-server` 的 `/console/v1/*` 企业控制台接口。

## 安全边界与配置

- 通过作用域 `console` 令牌（`{ l3_url, console_token }`）连接独立的 L3 `rsi-server`（默认 `http://127.0.0.1:7373`）。
- 解析优先级：当前 Agent 工作台 `stateDir` 中的 `l3-config.json`（权限 `0600`）→ 环境变量 `PENGUIN_RSI_L3_URL` 与 `PENGUIN_RSI_CONSOLE_TOKEN` → 由 `penguin rsi up --driver codex` 写出的仅限本机回环交接文件（`~/.penguin/rsi-server/workbench-handoff.json` 或 `PENGUIN_RSI_HANDOFF_FILE`）。点击「断开」后会持久化断开偏好，不会自动回落到本机交接文件，可随时手动重新连接。
- 凭据绝不向浏览器 iframe 回传；未配置时 fail closed（返回 `503`）；非 loopback 地址强制要求 `https://`。
- 支持 `pull` 与 `push`-only 来源、已安装 Skill 下拉选择、同步会话查看与一键提取 `pr48_legacy` Benchmark 题库、可复制的 Codex 验证与测试提示词、`target_harness`（黑盒）与 `platform_mirror`（灰盒）评测环境、四阶段实验执行与 SSE 实时进度、Ed25519 `VerificationProof` 展示与门禁部署 / 强制覆盖 / 回滚 / `proof-bundle` 导出。

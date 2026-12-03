# RSI 实验工作台

[English](README.md)

可选的 App Center 工作台插件（`@penguinharness/rsi-experiment-workbench`，工作台 ID `rsi-experiment`），基于 [penguin-harness-apps#48](https://github.com/Prism-Shadow/penguin-harness-apps/pull/48) 融入并适配到 L3 `@prismshadow/rsi-server` 的 `/console/v1/*` 企业控制台接口。

## 安全边界与配置

- 通过作用域 `console` 令牌（`{ l3_url, console_token }`）连接独立的 L3 `rsi-server`（默认 `http://127.0.0.1:7373`）。
- 凭据保存在当前 Agent 工作台的 `stateDir`（`l3-config.json`，权限 `0600`）或读取环境变量 `PENGUIN_RSI_L3_URL` 与 `PENGUIN_RSI_CONSOLE_TOKEN`，绝不向浏览器页面回传明文令牌。
- 未配置时 fail closed（返回 `503`）；非 loopback 地址强制要求 `https://`。
- 支持 `pull` 与 `push`-only 来源、`target_harness`（黑盒）与 `platform_mirror`（灰盒）评测环境、四阶段实验执行与 SSE 实时进度、Ed25519 `VerificationProof` 展示与门禁部署 / 强制覆盖 / 回滚 / `proof-bundle` 导出。

# RSI 控制台会话返回服务端特性开关

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`

[English](2026-12-03-rsi-console-features.md)

`GET /console/v1/session` 新增 `features` 对象，在 token 身份、project/agent 绑定、scopes 与 proof 公钥之外返回当前 L3 进程可执行的实验阶段（由注入的实验驱动推导），工作台可据此隐藏服务端无法提供的入口。

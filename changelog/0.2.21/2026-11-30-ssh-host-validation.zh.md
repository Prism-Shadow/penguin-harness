# 校验 SSH 主机名并保留十进制端口输入

- **Date:** 2026-11-30
- **Type:** fix
- **Scope:** `library/machine`, `server`
- **PR:** [#1993](https://github.com/Prism-Shadow/penguin-harness/pull/1993)

[English](2026-11-30-ssh-host-validation.md)

Machines API 拒绝了 `HostName` 中的 `%`，避免 OpenSSH 展开百分号标记，同时继续接受不带区域标识的 IPv6 地址和 `build+lab` 这类 SSH 别名。

## 端口输入

API 接受了 1 到 65535 之间的整数和十进制字符串。端口留空或省略时仍不设置端口。其他值返回 400 错误，并注明有效范围。

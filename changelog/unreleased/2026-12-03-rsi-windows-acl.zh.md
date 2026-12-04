# Windows 下密钥文件使用当前用户 ACL

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[English](2026-12-03-rsi-windows-acl.md)

签名私钥、`master.key` 与 `admin-token` 在 Windows 上写入时使用显式的当前用户 ACL（`icacls /inheritance:r`）；POSIX 保持 `0600`。加载既有密钥文件时，Windows ACL 仍带继承或 POSIX 权限允许组/其他用户读取都会 fail closed。

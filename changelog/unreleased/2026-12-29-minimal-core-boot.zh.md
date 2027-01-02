# 完整 Harness 安装前即可登录

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `server`, `library/auth`, `library/project`, `library/plugin`
- **PR:** [#2496](https://github.com/Prism-Shadow/penguin-harness/pull/2496)

[English](2026-12-29-minimal-core-boot.md)

新 Home 只安装 Db 库就能启动并登录。其余库安装完成后，用户无需再次登录即可打开默认 Project。如果首次初始化中断，下次完整启动会继续初始化，保留已有模型配置和用户编辑过的 App 文件。

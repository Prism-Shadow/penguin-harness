# 安全文档写明：同一台服务器上的用户彼此信任

- **Date:** 2026-12-14
- **Type:** process
- **Scope:** `docs`
- **PR:** [#2226](https://github.com/Prism-Shadow/penguin-harness/pull/2226)

[English](2026-12-14-server-users-trust-model.md)

「安全模型」页新增第二条原则：owner、member 与 admin 是一台服务器上的分工与管理角色，不是其用户之间的安全边界。任何登录用户都能打开以服务端系统账户运行的终端，成员的 Session 带有该 Agent 的 vault 值与本机 API token。需要互相隔离的人，各用各的服务器或数据根目录。行为不变。

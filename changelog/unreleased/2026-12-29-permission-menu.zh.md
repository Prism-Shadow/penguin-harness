# 权限菜单直接写明每一级会拦截什么

- **Date:** 2026-12-29
- **Type:** refactor
- **Scope:** `library/session`, `web`

[English](2026-12-29-permission-menu.md)

输入框下方的权限按钮现在在盾牌旁写出当前级别的名称。菜单的每一行用一句话说明这一级会拦截什么，或者为什么这台服务器用不了它；此前这些只在悬停提示里。

英文界面的审批模式改用更短的名称：Allow all、Allow reads、Always ask 和 Deny all。

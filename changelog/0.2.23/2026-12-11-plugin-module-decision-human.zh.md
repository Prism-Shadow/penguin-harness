# 批准服务端模块请求须由人登录操作

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `plugins`
- **PR:** [#2222](https://github.com/Prism-Shadow/penguin-harness/pull/2222)

[English](2026-12-11-plugin-module-decision-human.md)

`POST /api/admin/plugin-modules/decide` 现在以 `403 human_required` 拒绝本机 API token，与其余管理员插件写操作（全服卸载、插件设置及其动作）一致。该 token 仍可列出请求，但启用或停用服务端模块须由管理员本人登录操作。设置页走登录会话，不受影响。

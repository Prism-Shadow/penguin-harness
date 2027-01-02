# 用 OAuth 登录 MCP Server

- **Date:** 2026-12-28
- **Type:** feature
- **Scope:** `library/mcp`, `library/agent`, `library/db`, `packages/core`, `packages/server`, `packages/web`
- **PR:** [#2572](https://github.com/Prism-Shadow/penguin-harness/pull/2572)

[English](2026-12-28-mcp-oauth-sign-in.md)

Agent 可以登录需要 OAuth 的 `http` 与 `sse` MCP Server。Project owner 在保存 Server 时登录，或在 Agent **工具**标签页中该 Server 的行上选择**登录**。此前这类 Server 会被跳过。

## 细节

- 保存 MCP Server 后，现在会检查连接。Server 返回工具后对话框关闭；Server 需要登录时在这里登录；连不上时说明原因，或指出密钥保险柜缺少哪些键。无论结果如何，条目都已保存。
- 登录属于 Agent：所有使用它的人都以该账户访问这个 Server。对话框在打开授权页之前，先写明要求授权的主机。授权后登录即完成，即使这个对话框已经关掉。
- 浏览器跳不回 PenguinHarness 时，owner 粘贴它最后停留的地址。服务器本身没有浏览器时也是如此。
- 访问权限会自动续期。需要重新登录或更多权限时，行上会给出按钮。
- 按需使用的 Server 从下一次调用起就使用新的登录。退出登录后，不再能搜到原账户的工具。
- 条目写有 `oauth.client_secret` 时，还需要写 `oauth.issuer`；密钥只发往这个登录服务。登录服务在内网时，同样需要写明。
- 地址为 `http://` 的 Server 只有当它是内网或本机的 IP 地址时才能登录。它的登录服务必须使用 `https`，除非两者都在本机。
- 行上的**已登录**显示登录的账户，也可以在那里退出。修改 Server 的 URL 或 `oauth.issuer`，或移除 Server，也会退出登录。
- token 保存在服务器的数据库 `web.db` 中，不出现在导出文件、API 响应、Trace 或工具结果里。这个文件现在只有服务器自己的账户可读（权限 0600）。Agent 的 shell 仍能读到它，使用沙盒预设时也一样。要防止这一点，请把网络设为**无**，并把数据根目录填入**屏蔽路径**。

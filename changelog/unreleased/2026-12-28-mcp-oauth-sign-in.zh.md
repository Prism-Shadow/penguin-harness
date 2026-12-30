# 用 OAuth 登录 MCP Server

- **Date:** 2026-12-28
- **Type:** feature
- **Scope:** `library/mcp`, `library/agent`, `library/db`, `packages/core`, `packages/server`, `packages/web`
- **PR:** [#2572](https://github.com/Prism-Shadow/penguin-harness/pull/2572)

[English](2026-12-28-mcp-oauth-sign-in.md)

Agent 可以登录需要 OAuth 的 `http` 与 `sse` MCP Server。Project owner 在 Agent **工具**标签页中该 Server 的行上选择**登录**，或运行 `penguin agent mcp login <server>`。此前这类 Server 会被跳过。

## 细节

- 登录属于 Agent：所有使用它的人都以该账户访问这个 Server。
- 对话框在打开授权页之前，先写明要求授权的主机。
- 浏览器跳不回 PenguinHarness 时，owner 粘贴它最后停留的地址。
- 条目自带客户端密钥（`oauth.client_secret`）时，还需要写 `oauth.issuer`；密钥只发往这个登录服务。
- 访问权限会自动续期。需要重新登录或更多权限时，行上会给出按钮。
- 按需使用的 Server 从下一次调用起就使用新的登录。退出登录后，原账户能看到的工具不再能搜到。
- 地址为 `http://` 的 Server 只有当它是内网或本机的 IP 地址时才能登录，其他情况会提示改用 `https://` 地址。它的登录服务必须使用 `https`，除非两者都在本机。
- 登录服务在内网时，需要在条目中写明它（`oauth.issuer`）。
- `penguin agent mcp ls` 与 `logout` 列出登录状态和退出登录。
- 修改 Server 的 URL 或 `oauth.issuer`，或移除 Server，会让 Agent 退出登录。
- token 保存在服务器的数据库中，不出现在导出文件、API 响应、Trace 或工具结果里。
- 服务器的数据库文件现在只有它自己的账户可读（权限 0600）。
- `read_file` 拒绝读取服务器的数据库 `web.db`。Agent 的 shell 仍能读到它，使用沙盒预设时也一样。要防止这一点，请把网络设为**无**，并把数据根目录填入**屏蔽路径**。

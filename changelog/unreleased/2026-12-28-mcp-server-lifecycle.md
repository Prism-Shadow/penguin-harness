# Reconnect MCP servers that went away and show every result

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `packages/core`, `packages/docs`
- **PR:** [#2570](https://github.com/Prism-Shadow/penguin-harness/pull/2570)

[中文版](2026-12-28-mcp-server-lifecycle.zh.md)

An MCP server that ends or forgets the session is connected again at its next tool call or at the next model context. Before, its tools failed until the Session was closed. The call it went away in is not sent again.

## Details

- Editing an entry's `permission`, timeout, output limit or description no longer restarts the server.
- Vault values are replaced with their references in every tool result and in the definitions of a server's tools. Before, only error messages were covered. Outside of errors, a value that is a plain lower-case word or a short number stays as it is.
- Servers that speak only protocol revision 2026-07-28 connect.
- A result that breaks the output schema of its tool is shown with a short warning. Before, it was lost.
- A call whose answer ends before the result fails at once.
- A changed tool list is taken over at the next model context.
- A tool that asks for input during a call fails with a message that says so.
- A server that answers 401 is reported as waiting for a sign-in, unless its entry sends an `Authorization` header.
- One server message is limited to 16 MiB, and an entry's headers go only to the server's own origin, or to the https address of the same host.
